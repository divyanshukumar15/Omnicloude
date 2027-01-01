/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import { getGoogleIndexingClient } from '../wordpress/google-indexing-client.ts';
import type { IPipelineStageHandler, PipelineContext, StageExecutionResult } from './contracts.ts';
import type { PipelineStageName } from '../database/types.ts';
import { getDatabase, getRepositories } from '../database/index.ts';
import type { PublishingRecordEntity } from '../database/types.ts';
import { PublishingGate } from '../publishing-gate/publishing-gate.ts';
import type { PublishingEvaluationTarget } from '../publishing-gate/types.ts';
import type { StructuredRecruitmentData } from '../extraction/types.ts';
import { createDefaultStructuredFields } from '../extraction/index.ts';
import { sourceRegistry } from '../ingestion/adapters/registry.ts';
import {
  WordPressClientError,
  WordPressRestClient,
  applyCorrigendumOverrides,
  buildWordPressJobContent,
  computeDeterministicExternalIdentity,
  computePublishingDocumentIdentity,
  findFallbackChangesRequiringReview,
  snapshotFieldValues,
  type PublishingDocumentIdentity,
  type ReviewRequiredChange,
  type VerifiedWordPressPost,
  type WordPressCorrigendumEntry,
  type WordPressClientConfig,
  type WordPressMediaUploadInput,
  type WordPressPublishStatus,
} from '../wordpress/index.ts';

export interface WordPressPublishStageInput {
  recruitmentId?: string;
  jobId?: string;
  target?: PublishingEvaluationTarget;
  status?: WordPressPublishStatus;
  categories?: string[];
  noticeCategory?: string;
  canonicalSourceUrl?: string;
  officialNotificationUrl?: string;
  featuredMediaId?: number;
  featuredMedia?: WordPressMediaUploadInput;
  forceUpdate?: boolean;
  clientConfig?: WordPressClientConfig;
}

/**
 * Per-external-identity async mutex queue ensuring concurrent workers in the same process
 * cannot race between findPostByExternalIdentity() and createPost() for the same recruitment.
 * Different identities execute concurrently without blocking one another.
 */
const activePublishLocks = new Map<string, Promise<void>>();

async function withExternalIdentityLock<T>(lockKey: string, fn: () => Promise<T>): Promise<T> {
  const previous = activePublishLocks.get(lockKey) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  activePublishLocks.set(lockKey, chained);

  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (activePublishLocks.get(lockKey) === chained) {
      activePublishLocks.delete(lockKey);
    }
  }
}

/** Advertisement number read from the listing, the PDF text layer, or the primary pass (not OCR/AI). */
function isTrustedAdvertisementNumber(identity: PublishingDocumentIdentity): boolean {
  return (
    Boolean(identity.advertisementNumberNorm) &&
    ['LISTING_METADATA', 'TEXT_LAYER', 'PRIMARY_PASS'].includes(identity.advertisementNumberProvenance)
  );
}

/**
 * DB claim keys guarding a create: always the document identity; the secondary org/title/last-date key
 * only when the advt no. is untrusted (otherwise a different notice could be bound to this post).
 */
function createClaimKeys(identity: PublishingDocumentIdentity): Array<string | null> {
  return [
    identity.documentIdentityKey,
    isTrustedAdvertisementNumber(identity) ? null : identity.secondaryMatchKey,
  ];
}

export class WordPressPublishStageHandler
  implements IPipelineStageHandler<WordPressPublishStageInput>
{
  public readonly stageName: PipelineStageName = 'WORDPRESS_PUBLISH';
  private defaultClientConfig?: WordPressClientConfig;

  constructor(defaultClientConfig?: WordPressClientConfig) {
    this.defaultClientConfig = defaultClientConfig;
  }

  public async execute(
    input: WordPressPublishStageInput,
    context: PipelineContext
  ): Promise<StageExecutionResult> {
    const repos = getRepositories();

    // 1. Resolve evaluation target (either explicit input.target or loaded from DB)
    const resolved = this.resolveEvaluationTarget(input, context);
    if (!resolved.ok) {
      return {
        success: false,
        errorCode: resolved.errorCode,
        errorMessage: resolved.errorMessage,
      };
    }

    const {
      evalTarget,
      sourceId,
      resolvedFields,
      entityJobId,
      canonicalSourceUrl,
      officialNotificationUrl,
    } = resolved;

    context.logger.info('Starting WordPress publishing stage', {
      recruitmentId: evalTarget.recruitmentId,
      jobId: entityJobId,
      sourceId,
    });

    // 2. Enforce PUBLISHING_GATE pass before any WordPress API call
    const gateEvaluation = await PublishingGate.evaluate(evalTarget);
    if (!gateEvaluation.allowed) {
      const gateFailureText = `Publishing gate rejected recruitment "${evalTarget.recruitmentId}": [${gateEvaluation.critical_failures.join(', ')}]`;
      const { externalIdentityKey } = computeDeterministicExternalIdentity({
        sourceId,
        recruitmentId: evalTarget.recruitmentId,
        jobId: entityJobId,
        canonicalSourceUrl:
          canonicalSourceUrl ||
          String(resolvedFields.official_application_url?.value || ''),
        officialNotificationUrl:
          officialNotificationUrl ||
          String(resolvedFields.official_notification_url?.value || ''),
      });

      this.persistPublishingRecord({
        jobId: entityJobId,
        recruitmentId: evalTarget.recruitmentId,
        externalIdentityKey,
        externalPostId: null,
        permalink: null,
        postStatus: null,
        categoriesJson: null,
        canonicalSourceUrl,
        officialPdfUrl: officialNotificationUrl,
        publishStatus: 'GATE_REJECTED',
        validationCheckPassed: 0,
        payloadHash: null,
        errorMessage: gateFailureText,
      });

      context.auditService.record({
        correlationId: context.correlationId,
        actor: 'WORDPRESS_PUBLISH_HANDLER',
        action: 'WORDPRESS_PUBLISH_BLOCKED_BY_GATE',
        entityType: 'RECRUITMENT',
        entityId: evalTarget.recruitmentId,
        stage: this.stageName,
        status: 'FAILURE',
        details: {
          criticalFailures: gateEvaluation.critical_failures,
          reasons: gateEvaluation.reasons,
        },
      });

      return {
        success: false,
        errorCode: 'PUBLISHING_GATE_BLOCKED',
        errorMessage: gateFailureText,
        output: {
          gateEvaluation,
        },
        auditDetails: {
          decision: 'BLOCKED',
          critical_failures: gateEvaluation.critical_failures,
        },
      };
    }

    // 3. Stable document identity (source + advt no. + source URL; PDF hash only for versioning),
    //    corrigenda of this advertisement, and deterministic external identity & HTML content.
    const identityContext = this.resolveIdentityContext(evalTarget, resolvedFields, officialNotificationUrl);
    const identity = computePublishingDocumentIdentity({
      sourceId,
      fields: resolvedFields,
      sourceUrl: identityContext.sourceUrl,
      listingAdvertisementNumber: identityContext.listingAdvertisementNumber,
      storedAdvertisementNumber: identityContext.storedAdvertisementNumber,
      contentHash: identityContext.contentHash,
    });
    const corrigenda = this.loadCorrigenda(evalTarget.recruitmentId);
    const sourceBodyName = this.resolveSourceBodyName(sourceId);
    const contentFields = applyCorrigendumOverrides(resolvedFields, corrigenda);

    const buildContent = (externalIdentityKeyOverride?: string | null) =>
      buildWordPressJobContent({
        sourceId,
        recruitmentId: evalTarget.recruitmentId,
        jobId: entityJobId,
        canonicalSourceUrl,
        officialNotificationUrl,
        fields: contentFields,
        categoryNames: input.categories,
        noticeCategory: input.noticeCategory,
        externalIdentityKeyOverride,
        corrigenda,
        sourceBodyName,
        // "Last verified" = when the official document was fetched from the official source (stored;
        // deterministic across retries so the payload hash only changes when the document does).
        verifiedAt: identityContext.fetchedAt,
        documentText: this.loadDocumentText(evalTarget.documentId),
      });
    let formatted = buildContent();
    const ownExternalIdentityKey = formatted.externalIdentityKey;

    const resolvedClientConfig =
      input?.clientConfig ??
      (context.metadata.clientConfig as WordPressClientConfig | undefined) ??
      this.defaultClientConfig;
    const client = new WordPressRestClient(resolvedClientConfig);
    const rawDesiredStatus = input?.status ?? context.metadata.wpStatus;
    const desiredStatus: WordPressPublishStatus =
      rawDesiredStatus === 'draft' || rawDesiredStatus === 'publish'
        ? rawDesiredStatus
        : client.getDefaultStatus();

    // Serialise on the DOCUMENT identity (not the recruitment-derived key) so an OCR-misread advt no.
    // that produced a different recruitment id still queues behind the original in this process.
    const lockKey = `WORDPRESS:${identity.documentIdentityKey}`;
    const claimOwner = `${context.jobId || entityJobId}:${crypto.randomUUID()}`;

    return withExternalIdentityLock(lockKey, async () => {
      const acquiredClaims: string[] = [];
      try {
        // Validate URL & credentials before any network request
        client.validateConfiguration();

        // 4. Resolve WordPress categories
        const resolvedCategories = await client.ensureCategories(formatted.categoryNames);
        const categoryIds = resolvedCategories.map((c) => c.id);

        // 5. Optional featured media upload/attachment
        let featuredMediaId: number | undefined = input.featuredMediaId;
        if (input.featuredMedia) {
          const uploadedMedia = await client.uploadMedia(input.featuredMedia);
          featuredMediaId = uploadedMedia.id;
        }

        // 6. Re-check local DB and remote WordPress INSIDE the critical section so concurrent workers,
        // retries after a lost response, OCR fallback re-runs and corrigenda converge onto ONE post.
        const localMatch = this.findExistingLocalRecord(formatted.externalIdentityKey, identity);
        let existingLocalRecord: PublishingRecordEntity | null = localMatch?.record ?? null;
        let matchedVia: string | null = localMatch?.via ?? null;
        if (
          existingLocalRecord?.external_identity_key &&
          existingLocalRecord.external_identity_key !== formatted.externalIdentityKey
        ) {
          formatted = buildContent(existingLocalRecord.external_identity_key);
        }

        let existingRemotePost = await client.findPostByExternalIdentity(
          formatted.externalIdentityKey
        );

        // Fallback: if local DB already recorded an external_post_id (e.g. remote search index lag),
        // verify that post ID directly before ever calling createPost().
        if (!existingRemotePost && existingLocalRecord?.external_post_id) {
          const parsedLocalPostId = Number(existingLocalRecord.external_post_id);
          if (Number.isInteger(parsedLocalPostId) && parsedLocalPostId > 0) {
            try {
              existingRemotePost = await client.verifyPublishedPost({
                postId: parsedLocalPostId,
                expectedStatus: desiredStatus,
                expectedExternalIdentity: formatted.externalIdentityKey,
              });
            } catch {
              // If the recorded remote post was deleted or no longer matches identity, fall back to search/create
              existingRemotePost = null;
            }
          }
        }

        // Remote identity-meta lookup (advt no. + source URL, document identity, org/title/last date).
        if (!existingRemotePost) {
          const metaMatch = await client.findPostByIdentityMeta({
            documentIdentityKey: identity.documentIdentityKey,
            advertisementNumberNorm: identity.advertisementNumberNorm || null,
            sourceUrlNorm: identity.sourceUrlNorm || null,
            secondaryMatchKey: isTrustedAdvertisementNumber(identity) ? null : identity.secondaryMatchKey,
          });
          if (metaMatch) {
            existingRemotePost = metaMatch.post;
            matchedVia = `REMOTE_${metaMatch.matchedBy}`;
            if (metaMatch.externalIdentityKey !== formatted.externalIdentityKey) {
              formatted = buildContent(metaMatch.externalIdentityKey);
            }
            existingLocalRecord =
              repos.publishing.findByExternalIdentity('WORDPRESS', formatted.externalIdentityKey) ??
              existingLocalRecord;
          }
        }

        // A local match whose remote post no longer exists is stale: detach its identity columns so the
        // fresh post can own this document identity, and fall back to our own external identity.
        if (!existingRemotePost && existingLocalRecord && localMatch?.via !== 'EXTERNAL_IDENTITY') {
          this.detachStaleIdentity(existingLocalRecord);
          existingLocalRecord = repos.publishing.findByExternalIdentity('WORDPRESS', ownExternalIdentityKey);
          formatted = buildContent();
          matchedVia = null;
        }

        // 6b. DB-level create claim: two workers (even in different processes) can never both create.
        if (!existingRemotePost) {
          const claimKeys = createClaimKeys(identity).filter(
            (k): k is string => Boolean(k)
          );
          for (const claimKey of claimKeys) {
            const claimed = await this.claimOrResolve(client, claimKey, claimOwner);
            if (claimed.outcome === 'ACQUIRED') {
              acquiredClaims.push(claimKey);
              continue;
            }
            if (claimed.outcome === 'BOUND') {
              existingRemotePost = claimed.post;
              matchedVia = `CLAIM_${claimKey === identity.documentIdentityKey ? 'DOCUMENT_IDENTITY' : 'SECONDARY'}`;
              if (claimed.externalIdentityKey !== formatted.externalIdentityKey) {
                formatted = buildContent(claimed.externalIdentityKey);
              }
              existingLocalRecord =
                repos.publishing.findByExternalIdentity('WORDPRESS', formatted.externalIdentityKey) ??
                existingLocalRecord;
              break;
            }
            throw new WordPressClientError(
              'WP_PUBLISH_IN_PROGRESS',
              `Another worker is currently creating the WordPress post for document identity ${claimKey}; retry later`,
              { retryable: true }
            );
          }
        }

        const effectiveSlug = existingRemotePost?.slug?.trim() || formatted.slug;
        const writeInput = {
          title: formatted.title,
          content: formatted.htmlContent,
          excerpt: formatted.excerpt,
          status: desiredStatus,
          slug: effectiveSlug,
          categories: categoryIds,
          featuredMediaId,
          externalIdentityKey: formatted.externalIdentityKey,
          canonicalSourceUrl: formatted.canonicalSourceUrl,
          officialNotificationUrl: formatted.officialNotificationUrl,
          sourceId,
          recruitmentId: evalTarget.recruitmentId,
          jobId: entityJobId,
          payloadHash: formatted.payloadHash,
          identityMeta: {
            documentIdentityKey: identity.documentIdentityKey,
            advertisementNumber: identity.advertisementNumber,
            advertisementNumberNorm: identity.advertisementNumberNorm,
            sourcePdfUrl: identity.sourceUrl,
            sourceUrlNorm: identity.sourceUrlNorm,
            secondaryMatchKey: identity.secondaryMatchKey,
            contentHash: identity.contentHash,
            evidenceHash: identity.evidenceHash,
          },
        };

        let writtenPost: VerifiedWordPressPost;
        let operation: 'CREATED' | 'UPDATED' | 'NOOP_IDEMPOTENT';

        if (
          existingRemotePost &&
          existingLocalRecord &&
          existingLocalRecord.publish_status === 'PUBLISHED' &&
          existingLocalRecord.payload_hash === formatted.payloadHash &&
          existingRemotePost.status === desiredStatus &&
          !input.forceUpdate
        ) {
          // Idempotent retry / concurrent duplicate of already-published identical payload:
          // verify via readback without duplicate creation
          writtenPost = existingRemotePost;
          operation = 'NOOP_IDEMPOTENT';
        } else if (existingRemotePost) {
          // 6c. Never let OCR-fallback-derived values silently overwrite a LIVE post's non-empty fields.
          const previousSnapshot = this.parseSnapshot(existingLocalRecord?.published_fields_json);
          const reviewChanges =
            existingRemotePost.status === 'publish' && !input.forceUpdate
              ? findFallbackChangesRequiringReview(previousSnapshot, resolvedFields)
              : [];
          if (reviewChanges.length > 0 && existingLocalRecord) {
            return this.holdForReview({
              context,
              record: existingLocalRecord,
              post: existingRemotePost,
              recruitmentId: evalTarget.recruitmentId,
              changes: reviewChanges,
              payloadHash: formatted.payloadHash,
              externalIdentityKey: formatted.externalIdentityKey,
              documentIdentityKey: identity.documentIdentityKey,
            });
          }

          // Post exists on WordPress for this identity -> update existing post (never create)
          writtenPost = await client.updatePost(existingRemotePost.postId, writeInput);
          operation = 'UPDATED';
        } else {
          // Create new post and strictly verify response
          writtenPost = await client.createPost(writeInput);
          operation = 'CREATED';
        }

        // 6d. Explicit POST VERIFICATION step (GET /wp-json/wp/v2/posts/:id)
        // Never mark PUBLISHED until the persisted post is verified for ID, status, slug, permalink, categories, and identity.
        const verifiedPost = await client.verifyPublishedPost({
          postId: writtenPost.postId,
          expectedStatus: desiredStatus,
          expectedExternalIdentity: formatted.externalIdentityKey,
          expectedSlug: effectiveSlug,
          expectedCategoryIds: categoryIds,
        });

        // 7. Atomically upsert verified publishing record (DB unique index on (platform, external_identity_key)
        //    and on (platform, document_identity_key))
        const persistedRecord = this.persistPublishingRecord({
          existingRecordId: existingLocalRecord?.id,
          jobId: entityJobId,
          recruitmentId: evalTarget.recruitmentId,
          externalIdentityKey: verifiedPost.externalIdentityKey,
          externalPostId: String(verifiedPost.postId),
          permalink: verifiedPost.permalink,
          postStatus: verifiedPost.status,
          categoriesJson: JSON.stringify(resolvedCategories),
          canonicalSourceUrl: formatted.canonicalSourceUrl,
          officialPdfUrl: formatted.officialNotificationUrl,
          publishStatus: 'PUBLISHED',
          validationCheckPassed: 1,
          payloadHash: formatted.payloadHash,
          errorMessage: null,
          identity,
          publishedFieldsJson:
            operation === 'NOOP_IDEMPOTENT' && existingLocalRecord?.published_fields_json
              ? existingLocalRecord.published_fields_json
              : JSON.stringify(snapshotFieldValues(resolvedFields)),
        });
        if (operation !== 'NOOP_IDEMPOTENT' && persistedRecord.review_status === 'PENDING_REVIEW') {
          repos.publishing.setReviewState(persistedRecord.id, null, null);
        }
        for (const claimKey of createClaimKeys(identity)) {
          if (claimKey) {
            repos.publishing.bindClaim('WORDPRESS', claimKey, String(verifiedPost.postId), persistedRecord.id);
          }
        }
        acquiredClaims.length = 0;

        // Transition recruitment status to PUBLISH_READY if it existed in DB
        const existingRecruitment = repos.recruitments.findById(evalTarget.recruitmentId);
        if (existingRecruitment) {
          repos.recruitments.updateStatus(evalTarget.recruitmentId, 'PUBLISH_READY');
        }

        // 8. Google Indexing API: ONLY for live posts that carry (or just dropped) JobPosting schema.
        //    Never for admit card / result / answer key / syllabus pages, and never on a no-op retry.
        let googleIndexing: { status: string; httpStatus?: number; error?: string } | null = null;
        if (
          operation !== 'NOOP_IDEMPOTENT' &&
          verifiedPost.status === 'publish' &&
          verifiedPost.permalink &&
          (formatted.hasJobPosting || formatted.jobPostingStatus === 'EXPIRED')
        ) {
          googleIndexing = await getGoogleIndexingClient().notify(verifiedPost.permalink, 'URL_UPDATED');
          if (googleIndexing.status !== 'DISABLED') {
            context.auditService.record({
              correlationId: context.correlationId,
              actor: 'WORDPRESS_PUBLISH_HANDLER',
              action: 'GOOGLE_INDEXING_NOTIFY',
              entityType: 'RECRUITMENT',
              entityId: evalTarget.recruitmentId,
              stage: this.stageName,
              status: googleIndexing.status === 'FAILED' ? 'FAILURE' : 'SUCCESS',
              details: { permalink: verifiedPost.permalink, jobPostingStatus: formatted.jobPostingStatus, ...googleIndexing },
            });
          }
        }

        context.auditService.record({
          correlationId: context.correlationId,
          actor: 'WORDPRESS_PUBLISH_HANDLER',
          action: `WORDPRESS_POST_${operation}`,
          entityType: 'RECRUITMENT',
          entityId: evalTarget.recruitmentId,
          stage: this.stageName,
          status: 'SUCCESS',
          details: {
            publishingRecordId: persistedRecord.id,
            wpPostId: verifiedPost.postId,
            wpStatus: verifiedPost.status,
            slug: verifiedPost.slug,
            permalink: verifiedPost.permalink,
            externalIdentityKey: verifiedPost.externalIdentityKey,
            documentIdentityKey: identity.documentIdentityKey,
            advertisementNumberProvenance: identity.advertisementNumberProvenance,
            matchedExistingVia: matchedVia,
            corrigendaCount: corrigenda.length,
            categories: resolvedCategories,
            postVerified: Boolean(verifiedPost.verifiedViaReadback),
            verifiedAt: verifiedPost.verifiedAt ?? null,
            operation,
          },
        });

        return {
          success: true,
          output: {
            publishingRecordId: persistedRecord.id,
            wpPostId: verifiedPost.postId,
            wpStatus: verifiedPost.status,
            slug: verifiedPost.slug,
            permalink: verifiedPost.permalink,
            externalIdentityKey: verifiedPost.externalIdentityKey,
            documentIdentityKey: identity.documentIdentityKey,
            matchedExistingVia: matchedVia,
            categories: resolvedCategories,
            featuredMediaId: verifiedPost.featuredMediaId,
            canonicalSourceUrl: formatted.canonicalSourceUrl,
            officialNotificationUrl: formatted.officialNotificationUrl,
            payloadHash: formatted.payloadHash,
            postVerified: Boolean(verifiedPost.verifiedViaReadback),
            verifiedAt: verifiedPost.verifiedAt ?? null,
            operation,
            jobPostingStatus: formatted.jobPostingStatus ?? null,
            googleIndexing: googleIndexing?.status ?? null,
          },
          auditDetails: {
            wpPostId: verifiedPost.postId,
            wpStatus: verifiedPost.status,
            slug: verifiedPost.slug,
            postVerified: Boolean(verifiedPost.verifiedViaReadback),
            operation,
          },
        };
      } catch (err) {
        const errorCode =
          err instanceof WordPressClientError ? err.code : 'WP_PUBLISH_FAILED';
        const errorMessage =
          err instanceof Error ? err.message : `Unexpected WordPress publish failure: ${String(err)}`;

        const existingLocalRecord = repos.publishing.findByExternalIdentity(
          'WORDPRESS',
          formatted.externalIdentityKey
        );

        // A concurrent creator owns the claim: leave its record untouched, just report retryable failure.
        if (errorCode !== 'WP_PUBLISH_IN_PROGRESS' || !existingLocalRecord) {
          this.persistPublishingRecord({
            existingRecordId: existingLocalRecord?.id,
            jobId: entityJobId,
            recruitmentId: evalTarget.recruitmentId,
            externalIdentityKey: formatted.externalIdentityKey,
            externalPostId: existingLocalRecord?.external_post_id ?? null,
            permalink: existingLocalRecord?.permalink ?? null,
            postStatus: desiredStatus,
            categoriesJson: existingLocalRecord?.categories_json ?? null,
            canonicalSourceUrl: formatted.canonicalSourceUrl,
            officialPdfUrl: formatted.officialNotificationUrl,
            publishStatus: existingLocalRecord?.publish_status === 'PUBLISHED' && errorCode === 'WP_PUBLISH_IN_PROGRESS'
              ? 'PUBLISHED'
              : 'FAILED',
            validationCheckPassed: 1,
            payloadHash: formatted.payloadHash,
            errorMessage: `[${errorCode}] ${errorMessage}`,
          });
        }

        context.auditService.record({
          correlationId: context.correlationId,
          actor: 'WORDPRESS_PUBLISH_HANDLER',
          action: 'WORDPRESS_PUBLISH_FAILED',
          entityType: 'RECRUITMENT',
          entityId: evalTarget.recruitmentId,
          stage: this.stageName,
          status: 'FAILURE',
          details: {
            errorCode,
            errorMessage,
            externalIdentityKey: formatted.externalIdentityKey,
            documentIdentityKey: identity.documentIdentityKey,
          },
        });

        return {
          success: false,
          errorCode,
          errorMessage,
          auditDetails: {
            errorCode,
            externalIdentityKey: formatted.externalIdentityKey,
          },
        };
      } finally {
        for (const claimKey of acquiredClaims) {
          repos.publishing.releaseClaim('WORDPRESS', claimKey, claimOwner);
        }
      }
    });
  }

  /**
   * Local lookup order: external identity -> document identity -> advt no. + source URL ->
   * secondary (org + title + last date). Only rows that already point at a WordPress post are adopted
   * through the non-primary keys.
   */
  private findExistingLocalRecord(
    externalIdentityKey: string,
    identity: PublishingDocumentIdentity
  ): { record: PublishingRecordEntity; via: string } | null {
    const repos = getRepositories();
    const byExternal = repos.publishing.findByExternalIdentity('WORDPRESS', externalIdentityKey);
    if (byExternal?.external_post_id) return { record: byExternal, via: 'EXTERNAL_IDENTITY' };

    const byDocument = repos.publishing.findByDocumentIdentity('WORDPRESS', identity.documentIdentityKey);
    if (byDocument?.external_post_id) return { record: byDocument, via: 'DOCUMENT_IDENTITY' };

    if (identity.sourceUrlNorm) {
      const byAdvtUrl = repos.publishing.findByAdvertisementAndSourceUrl(
        'WORDPRESS',
        identity.advertisementNumberNorm,
        identity.sourceUrlNorm
      );
      if (byAdvtUrl.length > 0) return { record: byAdvtUrl[0], via: 'ADVT_AND_SOURCE_URL' };
    }

    // Secondary (org + title + last date) only when our advt no. is untrusted (OCR/AI/missing) or the
    // stored row had none: two notices with trusted, different advt numbers are never merged.
    if (identity.secondaryMatchKey) {
      const bySecondary = repos.publishing
        .findBySecondaryMatchKey('WORDPRESS', identity.secondaryMatchKey)
        .filter((r) => !isTrustedAdvertisementNumber(identity) || !r.advertisement_number_norm);
      if (bySecondary.length === 1) return { record: bySecondary[0], via: 'SECONDARY_ORG_TITLE_LAST_DATE' };
    }

    return byExternal ? { record: byExternal, via: 'EXTERNAL_IDENTITY' } : null;
  }

  private detachStaleIdentity(record: PublishingRecordEntity): void {
    const repos = getRepositories();
    repos.publishing.update(record.id, {
      document_identity_key: null,
      secondary_match_key: null,
      advertisement_number_norm: null,
      source_url_norm: null,
    });
  }

  /**
   * Takes the DB create-claim for one identity key. A claim already bound to a post id is resolved by
   * reading that post; if the post was deleted the stale binding is dropped and the claim retried once.
   */
  private async claimOrResolve(
    client: WordPressRestClient,
    claimKey: string,
    owner: string
  ): Promise<
    | { outcome: 'ACQUIRED' }
    | { outcome: 'HELD' }
    | { outcome: 'BOUND'; post: VerifiedWordPressPost; externalIdentityKey: string }
  > {
    const repos = getRepositories();
    const ttlMs = Number(process.env.WP_PUBLISH_CLAIM_TTL_MS || 120000);
    for (let attempt = 0; attempt < 2; attempt++) {
      const claimed = repos.publishing.claimIdentity({ platform: 'WORDPRESS', identityKey: claimKey, owner, ttlMs });
      if (claimed.outcome !== 'BOUND') return { outcome: claimed.outcome };
      const postId = Number(claimed.claim.external_post_id);
      const resolved = Number.isInteger(postId) && postId > 0 ? await client.readPostIdentity(postId) : null;
      if (resolved) {
        return { outcome: 'BOUND', post: resolved.post, externalIdentityKey: resolved.externalIdentityKey };
      }
      // Bound post no longer exists remotely: drop the stale binding and claim afresh.
      getDatabase()
        .prepare('DELETE FROM publishing_claims WHERE platform = ? AND identity_key = ? AND external_post_id = ?')
        .run('WORDPRESS', claimKey, claimed.claim.external_post_id);
    }
    return { outcome: 'HELD' };
  }

  private holdForReview(params: {
    context: PipelineContext;
    record: PublishingRecordEntity;
    post: VerifiedWordPressPost;
    recruitmentId: string;
    changes: ReviewRequiredChange[];
    payloadHash: string;
    externalIdentityKey: string;
    documentIdentityKey: string;
  }): StageExecutionResult {
    const repos = getRepositories();
    repos.publishing.setReviewState(
      params.record.id,
      'PENDING_REVIEW',
      JSON.stringify({
        reason: 'OCR_FALLBACK_CHANGES_ON_PUBLISHED_POST',
        changes: params.changes,
        proposedPayloadHash: params.payloadHash,
        heldAt: new Date().toISOString(),
      })
    );
    params.context.auditService.record({
      correlationId: params.context.correlationId,
      actor: 'WORDPRESS_PUBLISH_HANDLER',
      action: 'WORDPRESS_UPDATE_HELD_FOR_REVIEW',
      entityType: 'RECRUITMENT',
      entityId: params.recruitmentId,
      stage: this.stageName,
      status: 'INFO',
      details: {
        publishingRecordId: params.record.id,
        wpPostId: params.post.postId,
        externalIdentityKey: params.externalIdentityKey,
        documentIdentityKey: params.documentIdentityKey,
        fields: params.changes.map((c) => c.field),
      },
    });
    return {
      success: true,
      output: {
        publishingRecordId: params.record.id,
        wpPostId: params.post.postId,
        wpStatus: params.post.status,
        permalink: params.post.permalink,
        externalIdentityKey: params.externalIdentityKey,
        documentIdentityKey: params.documentIdentityKey,
        operation: 'HELD_FOR_REVIEW',
        reviewRequiredFields: params.changes.map((c) => c.field),
      },
      auditDetails: {
        wpPostId: params.post.postId,
        operation: 'HELD_FOR_REVIEW',
      },
    };
  }

  private parseSnapshot(json: string | null | undefined): Record<string, unknown> | null {
    if (!json) return null;
    try {
      const parsed = JSON.parse(json);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  private loadCorrigenda(recruitmentId: string): WordPressCorrigendumEntry[] {
    const repos = getRepositories();
    return repos.corrigendumAssociations.listByOriginalRecruitment(recruitmentId).map((c) => ({
      field: c.updated_field,
      oldValue: c.old_value,
      newValue: c.new_value,
      amendmentType: c.amendment_type,
      effectiveDate: c.effective_date,
      evidence: c.evidence_snippet,
      recordedAt: c.created_at,
    }));
  }

  /**
   * Identity inputs come from the stored document / adapter listing, never from AI- or OCR-extracted
   * URLs: source URL = document canonical URL, listing advt no. = source_documents.metadata_json.
   */
  private loadDocumentText(documentId: string | null | undefined): string {
    if (!documentId) return '';
    try {
      return getRepositories()
        .documents.getPages(documentId)
        .map((p) => p.extracted_text || '')
        .join('\n')
        .slice(0, 60000);
    } catch {
      return '';
    }
  }

  private resolveIdentityContext(
    target: PublishingEvaluationTarget,
    fields: StructuredRecruitmentData,
    officialNotificationUrl: string
  ): {
    sourceUrl: string;
    listingAdvertisementNumber: string | null;
    storedAdvertisementNumber: string | null;
    contentHash: string | null;
    fetchedAt: string | null;
  } {
    const repos = getRepositories();
    const doc = target.documentId ? repos.documents.findById(target.documentId) : null;
    let listingAdvertisementNumber: string | null = null;
    if (doc?.source_document_id) {
      const srcDoc = repos.sourceDocuments.findById(doc.source_document_id);
      if (srcDoc?.metadata_json) {
        try {
          const meta = JSON.parse(srcDoc.metadata_json) as { advertisementNumber?: unknown };
          if (typeof meta.advertisementNumber === 'string' && meta.advertisementNumber.trim()) {
            listingAdvertisementNumber = meta.advertisementNumber.trim();
          }
        } catch {
          // Malformed listing metadata is ignored; text-layer identity is used instead.
        }
      }
    }
    const recruitment = repos.recruitments.findById(target.recruitmentId);
    return {
      sourceUrl:
        doc?.canonical_url ||
        doc?.source_url ||
        officialNotificationUrl ||
        String(fields.official_notification_url?.value || ''),
      listingAdvertisementNumber,
      storedAdvertisementNumber: recruitment?.notification_number ?? target.notificationNumber ?? null,
      contentHash: doc?.sha256_hash ?? null,
      fetchedAt: doc?.downloaded_at ?? null,
    };
  }

  /** Official source body name: registered adapter name, else the stored source name (if not just its id). */
  private resolveSourceBodyName(sourceId: string): string | null {
    const adapterName = sourceRegistry.get(sourceId)?.name?.trim();
    if (adapterName) return adapterName;
    try {
      const stored = getRepositories().sources.findById(sourceId)?.name?.trim();
      return stored && stored !== sourceId ? stored : null;
    } catch {
      return null;
    }
  }

  private resolveEvaluationTarget(
    input: WordPressPublishStageInput,
    context: PipelineContext
  ):
    | {
        ok: true;
        evalTarget: PublishingEvaluationTarget;
        sourceId: string;
        resolvedFields: StructuredRecruitmentData;
        entityJobId: string;
        canonicalSourceUrl: string;
        officialNotificationUrl: string;
      }
    | { ok: false; errorCode: string; errorMessage: string } {
    const repos = getRepositories();

    if (input?.target) {
      const t = input.target;
      const sourceId = (t.sourceId || 'UNKNOWN_SOURCE').trim();
      const resolvedFields =
        t.fields ??
        createDefaultStructuredFields(sourceId, t.documentId || t.recruitmentId || 'DOC');
      const entityJobId = input.jobId || t.recruitmentId || context.jobId;
      const officialNotificationUrl = String(
        input.officialNotificationUrl || resolvedFields.official_notification_url?.value || ''
      ).trim();
      const canonicalSourceUrl = String(
        input.canonicalSourceUrl ||
          resolvedFields.official_application_url?.value ||
          officialNotificationUrl ||
          ''
      ).trim();

      return {
        ok: true,
        evalTarget: { ...t, sourceId, fields: resolvedFields },
        sourceId,
        resolvedFields,
        entityJobId,
        canonicalSourceUrl,
        officialNotificationUrl,
      };
    }

    const metadataRecruitmentId =
      typeof context.metadata.recruitmentId === 'string' && context.metadata.recruitmentId.trim().length > 0
        ? context.metadata.recruitmentId.trim()
        : undefined;
    const candidateId =
      input?.recruitmentId ||
      metadataRecruitmentId ||
      input?.jobId ||
      context.targetEntityId;
    if (!candidateId) {
      return {
        ok: false,
        errorCode: 'MISSING_RECRUITMENT_ID',
        errorMessage: 'WORDPRESS_PUBLISH stage requires recruitmentId, jobId, or target payload',
      };
    }

    let recruitment = repos.recruitments.findById(candidateId);
    let resolvedJobId = input?.jobId || candidateId;

    if (!recruitment) {
      const jobEntity = repos.jobs.findById(candidateId);
      if (jobEntity) {
        resolvedJobId = jobEntity.id;
        recruitment = repos.recruitments.findById(jobEntity.recruitment_id);
      }
    }

    if (!recruitment) {
      return {
        ok: false,
        errorCode: 'RECRUITMENT_NOT_FOUND',
        errorMessage: `Recruitment "${candidateId}" not found for WordPress publishing`,
      };
    }

    let parsedPayload: {
      fields?: StructuredRecruitmentData;
    } = {};

    if (recruitment.raw_payload_json) {
      try {
        parsedPayload = JSON.parse(recruitment.raw_payload_json);
      } catch {
        return {
          ok: false,
          errorCode: 'CORRUPTED_RECRUITMENT_PAYLOAD',
          errorMessage: `Recruitment "${recruitment.id}" has corrupted raw_payload_json`,
        };
      }
    }

    if (!parsedPayload.fields) {
      return {
        ok: false,
        errorCode: 'MISSING_STRUCTURED_FIELDS',
        errorMessage: `Recruitment "${recruitment.id}" has no structured extraction fields`,
      };
    }

    let pages: Array<{ pageNumber: number; extractedText: string }> | undefined;
    let docSourceUrl = '';
    let docCanonicalUrl = '';

    if (recruitment.document_id) {
      const doc = repos.documents.findById(recruitment.document_id);
      if (doc) {
        docSourceUrl = doc.source_url || '';
        docCanonicalUrl = doc.canonical_url || '';
        const dbPages = repos.documents.getPages(doc.id);
        if (dbPages.length > 0) {
          pages = dbPages.map((p) => ({
            pageNumber: p.page_number,
            extractedText: p.extracted_text,
          }));
        }
      }
    }

    const source = repos.sources.findById(recruitment.source_id);
    const officialNotificationUrl = String(
      input?.officialNotificationUrl ||
        parsedPayload.fields.official_notification_url?.value ||
        docCanonicalUrl ||
        docSourceUrl ||
        source?.base_url ||
        ''
    ).trim();

    const canonicalSourceUrl = String(
      input?.canonicalSourceUrl ||
        parsedPayload.fields.official_application_url?.value ||
        source?.base_url ||
        officialNotificationUrl ||
        ''
    ).trim();

    return {
      ok: true,
      evalTarget: {
        recruitmentId: recruitment.id,
        sourceId: recruitment.source_id,
        documentId: recruitment.document_id ?? undefined,
        title: recruitment.title,
        department: recruitment.department,
        notificationNumber: recruitment.notification_number,
        totalVacancies: recruitment.total_vacancies,
        applicationStartDate: recruitment.application_start_date,
        applicationEndDate: recruitment.application_end_date,
        rawPayloadJson: recruitment.raw_payload_json,
        status: recruitment.status,
        fields: parsedPayload.fields,
        pages,
      },
      sourceId: recruitment.source_id,
      resolvedFields: parsedPayload.fields,
      entityJobId: resolvedJobId,
      canonicalSourceUrl,
      officialNotificationUrl,
    };
  }

  private persistPublishingRecord(params: {
    existingRecordId?: string;
    jobId: string;
    recruitmentId: string;
    externalIdentityKey: string;
    externalPostId: string | null;
    permalink: string | null;
    postStatus: string | null;
    categoriesJson: string | null;
    canonicalSourceUrl: string;
    officialPdfUrl: string;
    publishStatus: 'PENDING' | 'GATE_PASSED' | 'GATE_REJECTED' | 'PUBLISHED' | 'FAILED';
    validationCheckPassed: number;
    payloadHash: string | null;
    errorMessage: string | null;
    identity?: PublishingDocumentIdentity;
    publishedFieldsJson?: string | null;
  }) {
    const repos = getRepositories();
    const now = new Date().toISOString();

    // Defensive: if some OTHER row still claims this document identity (legacy/stale), detach it so the
    // unique (platform, document_identity_key) index keeps exactly one owner: the row being written.
    if (params.identity) {
      const holder = repos.publishing.findByDocumentIdentity('WORDPRESS', params.identity.documentIdentityKey);
      if (holder && holder.external_identity_key !== params.externalIdentityKey) {
        this.detachStaleIdentity(holder);
      }
    }

    return repos.publishing.upsertByExternalIdentity({
      id: params.existingRecordId || `pub-${crypto.randomUUID()}`,
      job_id: params.jobId,
      recruitment_id: params.recruitmentId,
      platform: 'WORDPRESS',
      external_post_id: params.externalPostId,
      external_identity_key: params.externalIdentityKey,
      permalink: params.permalink,
      post_status: params.postStatus,
      categories_json: params.categoriesJson,
      canonical_source_url: params.canonicalSourceUrl || null,
      official_pdf_url: params.officialPdfUrl || null,
      publish_status: params.publishStatus,
      validation_check_passed: params.validationCheckPassed,
      published_at: params.publishStatus === 'PUBLISHED' ? now : null,
      updated_at: now,
      payload_hash: params.payloadHash,
      error_message: params.errorMessage,
      document_identity_key: params.identity?.documentIdentityKey ?? null,
      advertisement_number_norm: params.identity ? params.identity.advertisementNumberNorm : null,
      source_url_norm: params.identity ? params.identity.sourceUrlNorm : null,
      secondary_match_key: params.identity?.secondaryMatchKey ?? null,
      content_hash: params.identity?.contentHash ?? null,
      evidence_hash: params.identity?.evidenceHash ?? null,
      published_fields_json: params.publishedFieldsJson ?? null,
    });
  }
}
