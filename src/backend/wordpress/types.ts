/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { StructuredRecruitmentData } from '../extraction/types.ts';
import type { PublicSiteConfig } from './site-config.ts';

export type WordPressPublishStatus = 'draft' | 'publish';

export type WordPressReadinessState = 'NOT_CONFIGURED' | 'UNAVAILABLE' | 'READY';

export type WordPressVerificationTier =
  | 'CODE_IMPLEMENTED'
  | 'TEST_VERIFIED'
  | 'REAL_WORDPRESS_RUNTIME_VERIFIED'
  | 'REAL_WORDPRESS_PRODUCTION_VERIFIED';

export type WordPressErrorCode =
  | 'WP_NOT_CONFIGURED'
  | 'WP_INVALID_URL'
  | 'WP_INSECURE_URL'
  | 'WP_AUTH_FAILED'
  | 'WP_TIMEOUT'
  | 'WP_RATE_LIMITED'
  | 'WP_SERVER_ERROR'
  | 'WP_NETWORK_ERROR'
  | 'WP_CATEGORY_MAPPING_FAILED'
  | 'WP_MEDIA_UPLOAD_FAILED'
  | 'WP_INVALID_RESPONSE'
  | 'WP_PERMALINK_MISSING'
  | 'WP_STATUS_MISMATCH'
  | 'WP_IDENTITY_MISMATCH'
  | 'WP_POST_VERIFICATION_FAILED'
  | 'WP_PUBLISH_FAILED'
  | 'WP_PUBLISH_IN_PROGRESS';

export interface WordPressClientConfig {
  baseUrl?: string;
  username?: string;
  appPassword?: string;
  defaultStatus?: WordPressPublishStatus;
  timeoutMs?: number;
  maxRetries?: number;
  retryBackoffMs?: number;
  nodeEnv?: 'development' | 'production' | 'test';
  allowInsecureLocalHttp?: boolean;
}

export interface WordPressCategory {
  id: number;
  name: string;
  slug: string;
}

export interface WordPressMediaUploadInput {
  filename: string;
  mimeType: string;
  buffer: Buffer;
  altText?: string;
  title?: string;
}

export interface WordPressMediaItem {
  id: number;
  source_url: string;
  title?: { rendered?: string };
  alt_text?: string;
}

export interface WordPressPostWriteInput {
  title: string;
  content: string;
  excerpt?: string;
  status: WordPressPublishStatus;
  slug: string;
  categories?: number[];
  featuredMediaId?: number;
  externalIdentityKey: string;
  canonicalSourceUrl: string;
  officialNotificationUrl: string;
  sourceId: string;
  recruitmentId: string;
  jobId?: string;
  payloadHash: string;
  /** v6 stable identity meta (registered by the OmniHub WordPress mu-plugin, queryable over REST). */
  identityMeta?: WordPressIdentityMeta;
}

export interface WordPressIdentityMeta {
  documentIdentityKey: string;
  advertisementNumber: string | null;
  advertisementNumberNorm: string;
  sourcePdfUrl: string;
  sourceUrlNorm: string;
  secondaryMatchKey: string | null;
  contentHash: string | null;
  evidenceHash: string;
}

/** One corrigendum/addendum amendment rendered in the original post's "Corrigendum / Updates" section. */
export interface WordPressCorrigendumEntry {
  field: string;
  oldValue: string | null;
  newValue: string;
  amendmentType: string;
  effectiveDate?: string | null;
  evidence?: string | null;
  recordedAt: string;
}

export interface WordPressRawPostResponse {
  id?: unknown;
  status?: unknown;
  link?: unknown;
  slug?: unknown;
  title?: { raw?: string; rendered?: string } | string;
  content?: { raw?: string; rendered?: string } | string;
  excerpt?: { raw?: string; rendered?: string } | string;
  categories?: unknown;
  featured_media?: unknown;
  date_gmt?: unknown;
  modified_gmt?: unknown;
  meta?: Record<string, unknown>;
}

export interface VerifiedWordPressPost {
  postId: number;
  status: WordPressPublishStatus;
  permalink: string;
  slug: string;
  externalIdentityKey: string;
  categories: number[];
  featuredMediaId: number | null;
  modifiedAt: string;
  verifiedViaReadback?: boolean;
  verifiedAt?: string;
}

export interface WordPressIdentityInput {
  sourceId: string;
  recruitmentId: string;
  jobId?: string | null;
  canonicalSourceUrl: string;
  officialNotificationUrl?: string | null;
}

export interface FormattedWordPressJobPost {
  externalIdentityKey: string;
  slug: string;
  title: string;
  excerpt: string;
  htmlContent: string;
  categoryNames: string[];
  canonicalSourceUrl: string;
  officialNotificationUrl: string;
  payloadHash: string;
  /** true when the post carries Google JobPosting JSON-LD (single open recruitment only). */
  hasJobPosting?: boolean;
  jobPostingStatus?: 'ELIGIBLE' | 'NOT_RECRUITMENT' | 'MULTI_POST' | 'MISSING_FIELDS' | 'EXPIRED';
}

export interface WordPressBuildContentInput {
  sourceId: string;
  recruitmentId: string;
  jobId?: string | null;
  canonicalSourceUrl?: string | null;
  officialNotificationUrl?: string | null;
  fields: StructuredRecruitmentData;
  categoryNames?: string[];
  noticeCategory?: string | null;
  /** Reuse an existing post's identity (e.g. matched by document identity after an OCR misread). */
  externalIdentityKeyOverride?: string | null;
  /** Corrigenda/addenda of this advertisement, rendered as an updates section on the ORIGINAL post. */
  corrigenda?: WordPressCorrigendumEntry[];
  /** Clock override (tests); decides whether the last date has passed. */
  now?: Date;
  /** Registered official source body name (sources.name / adapter name), e.g. "Bihar Public Service Commission (BPSC)". */
  sourceBodyName?: string | null;
  /** When the official document was fetched from the official source (documents.downloaded_at, ISO). */
  verifiedAt?: string | null;
  /** Public-site settings override (tests); defaults to getPublicSiteConfig(). */
  siteConfig?: Partial<PublicSiteConfig>;
  /** Text of the official document (all pages), used for notice facts (objection window, next stage). */
  documentText?: string | null;
}

export interface WordPressReadinessReport {
  status: WordPressReadinessState;
  verificationTier: WordPressVerificationTier;
  configured: boolean;
  endpointUrl: string | null;
  httpsEnforced: boolean;
  defaultPostStatus: WordPressPublishStatus;
  reachable: boolean;
  authenticated: boolean;
  latencyMs: number | null;
  errorCode?: WordPressErrorCode | null;
  errorMessage?: string | null;
  checkedAt: string;
}
