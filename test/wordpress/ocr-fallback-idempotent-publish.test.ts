/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initDatabase, closeDatabase, getRepositories, getDatabase } from '../../src/backend/database/index.ts';
import { getAuditService } from '../../src/backend/audit/index.ts';
import { logger } from '../../src/backend/config/logger.ts';
import { createDefaultStructuredFields } from '../../src/backend/extraction/index.ts';
import type { ExtractedField, StructuredRecruitmentData } from '../../src/backend/extraction/types.ts';
import { mergeOcrFallbackFields } from '../../src/backend/extraction/ocr-fallback-merge.ts';
import { OCR_FALLBACK_PAGE_MARKER, stripOcrFallbackText } from '../../src/backend/extraction/ocr-fallback-text.ts';
import type { PublishingEvaluationTarget } from '../../src/backend/publishing-gate/types.ts';
import { PublishingGate } from '../../src/backend/publishing-gate/publishing-gate.ts';
import type { PipelineContext } from '../../src/backend/pipeline/contracts.ts';
import { WordPressPublishStageHandler } from '../../src/backend/pipeline/wordpress-publish-handler.ts';
import { OcrFallbackReextractionService } from '../../src/backend/pipeline/ocr-fallback-reextraction.ts';
import {
  StructuredExtractionStageHandler,
  reconstructNormalizedDocumentFromDb,
} from '../../src/backend/pipeline/ingestion-handlers.ts';
import { TestMockOCRProvider } from '../../src/backend/ingestion/ocr/providers/test-mock-ocr-provider.ts';
import {
  computePublishingDocumentIdentity,
  normalizeAdvertisementNumber,
  normalizeSourceUrl,
} from '../../src/backend/wordpress/index.ts';
import { CURRENT_SCHEMA_VERSION } from '../../src/backend/database/connection.ts';

const SOURCE_ID = 'IN-CENTRAL-SSC';
const DOC_ID = 'doc-ocrfb-cgl-2026';
const PDF_URL = 'https://ssc.gov.in/notices/cgl-2026-official.pdf';
const PDF_SHA = 'a'.repeat(64);

const PAGE_TEXT = `
STAFF SELECTION COMMISSION
Notice No. 04/2026-CGL
COMBINED GRADUATE LEVEL EXAMINATION 2026
Online applications start: 01/06/2026
Last date for online application: 01/07/2026
Tentative Vacancies: 14582
Revised Vacancies: 16000
Essential Qualification: Bachelor's Degree from a recognized University or equivalent
Minimum Age: 18 years
Scheme of Examination: Tier-I and Tier-II
Apply Online: https://ssc.gov.in/portal/apply-cgl-2026
`;

// What the OCR engine "sees" on the same page (the text layer above lost the maximum-age line).
const OCR_PAGE_TEXT = `${PAGE_TEXT}\nMaximum Age: 32 years\n`;

function ev(field: string, text: string, method: 'DIRECT_TEXT' | 'OCR' = 'DIRECT_TEXT') {
  return {
    document_id: DOC_ID,
    page_number: 1,
    field_name: field,
    evidence_text: text,
    extraction_method: method,
    verified_in_document: true,
  } as const;
}

function setField<T>(f: StructuredRecruitmentData, key: keyof StructuredRecruitmentData, value: T, text: string) {
  (f as unknown as Record<string, ExtractedField<unknown>>)[key] = {
    value,
    state: 'VERIFIED',
    confidence: 0.9,
    evidence: { ...ev(String(key), text) },
  };
}

/** Publish-ready fields WITHOUT age_max (a non-critical gap the OCR fallback can fill). */
function baseFields(): StructuredRecruitmentData {
  const f = createDefaultStructuredFields(SOURCE_ID, DOC_ID);
  setField(f, 'organization', 'Staff Selection Commission', 'STAFF SELECTION COMMISSION');
  setField(f, 'recruitment_title', 'Combined Graduate Level Examination 2026', 'COMBINED GRADUATE LEVEL EXAMINATION 2026');
  setField(f, 'advertisement_number', '04/2026-CGL', 'Notice No. 04/2026-CGL');
  setField(f, 'total_vacancies', 14582, 'Tentative Vacancies: 14582');
  setField(f, 'application_start_date', '2026-06-01', 'Online applications start: 01/06/2026');
  setField(f, 'application_last_date', '2026-07-01', 'Last date for online application: 01/07/2026');
  setField(
    f,
    'educational_qualification',
    "Bachelor's Degree from a recognized University or equivalent",
    "Essential Qualification: Bachelor's Degree from a recognized University"
  );
  setField(f, 'age_min', 18, 'Minimum Age: 18 years');
  setField(f, 'selection_process', ['Tier-I', 'Tier-II'], 'Scheme of Examination: Tier-I and Tier-II');
  f.official_notification_url = {
    value: PDF_URL,
    state: 'VERIFIED',
    confidence: 1,
    evidence: {
      document_id: DOC_ID,
      page_number: 0,
      field_name: 'official_notification_url',
      evidence_text: PDF_URL,
      extraction_method: 'DOCUMENT_METADATA',
      provenance_type: 'DOCUMENT_METADATA',
      verified_in_document: false,
      metadata_verified: true,
    },
  };
  return f;
}

function seedDocument(): void {
  const repos = getRepositories();
  repos.sources.create({
    id: SOURCE_ID,
    name: 'Staff Selection Commission',
    type: 'PORTAL',
    base_url: 'https://ssc.gov.in',
    is_active: 1,
    check_interval_minutes: 60,
    config_json: '{}',
  });
  repos.sourceDocuments.create({
    id: 'sdoc-ocrfb-cgl-2026',
    source_id: SOURCE_ID,
    url: PDF_URL,
    title: 'Combined Graduate Level Examination 2026',
    document_type: 'NOTIFICATION_PDF',
    raw_hash: PDF_SHA,
    status: 'DOWNLOADED',
    metadata_json: null,
  });
  repos.documents.create({
    id: DOC_ID,
    source_document_id: 'sdoc-ocrfb-cgl-2026',
    source_url: PDF_URL,
    canonical_url: PDF_URL,
    source_domain: 'ssc.gov.in',
    file_path: null,
    file_size: 1024,
    page_count: 1,
    mime_type: 'application/pdf',
    sha256_hash: PDF_SHA,
    storage_uri: null,
    validation_status: 'VALID',
    validation_notes: null,
    extraction_status: 'EXTRACTED',
    extraction_method: 'DIRECT_TEXT',
    is_scanned: 0,
  });
  repos.documents.savePages([
    {
      id: 'page-ocrfb-01',
      document_id: DOC_ID,
      page_number: 1,
      char_count: PAGE_TEXT.length,
      extracted_text: PAGE_TEXT,
      extraction_method: 'DIRECT_TEXT',
      is_scanned: 0,
      quality_score: 0.9,
    },
  ]);
}

function seedRecruitment(recruitmentId: string, fields: StructuredRecruitmentData): void {
  const repos = getRepositories();
  repos.recruitments.create({
    id: recruitmentId,
    source_id: SOURCE_ID,
    document_id: DOC_ID,
    title: String(fields.recruitment_title.value),
    department: String(fields.organization.value),
    notification_number: fields.advertisement_number.value ? String(fields.advertisement_number.value) : null,
    total_vacancies: typeof fields.total_vacancies.value === 'number' ? fields.total_vacancies.value : null,
    application_start_date: fields.application_start_date.value || null,
    application_end_date: fields.application_last_date.value || null,
    canonical_identity_key: `recruitment::${SOURCE_ID}::advt::${recruitmentId}`,
    raw_payload_json: JSON.stringify({
      id: recruitmentId,
      canonicalIdentityKey: `recruitment::${SOURCE_ID}::advt::${recruitmentId}`,
      persisted: true,
      sourceId: SOURCE_ID,
      documentId: DOC_ID,
      overallStatus: 'VERIFIED',
      isCorrigendum: false,
      languageDetected: 'ENGLISH',
      fields,
      extractionTimestamp: new Date().toISOString(),
      auditTrail: [],
    }),
  });
}

function makeContext(jobId: string): PipelineContext {
  return {
    jobId,
    correlationId: `corr-${jobId}`,
    targetEntityType: 'RECRUITMENT',
    targetEntityId: jobId,
    metadata: {},
    logger,
    auditService: getAuditService(),
  };
}

function target(recruitmentId: string, fields: StructuredRecruitmentData, pageText = PAGE_TEXT): PublishingEvaluationTarget {
  return {
    recruitmentId,
    sourceId: SOURCE_ID,
    documentId: DOC_ID,
    title: String(fields.recruitment_title.value),
    fields,
    pages: [{ pageNumber: 1, extractedText: pageText }],
  };
}

interface MockPost {
  id: number;
  status: string;
  slug: string;
  link: string;
  title: { raw: string; rendered: string };
  content: { raw: string; rendered: string };
  excerpt: { raw: string; rendered: string };
  categories: number[];
  featured_media: number;
  meta: Record<string, unknown>;
  modified_gmt: string;
}

describe('OCR fallback re-extraction + idempotent WordPress publishing (v6 document identity)', () => {
  let server: http.Server;
  let baseUrl = '';
  const posts = new Map<number, MockPost>();
  const counts = { create: 0, update: 0 };
  let nextId = 801;
  let createDelayMs = 0;

  const clientConfig = () => ({
    baseUrl,
    username: 'omnihub_publisher',
    appPassword: 'abcd efgh ijkl mnop qrst uvwx',
    allowInsecureLocalHttp: true,
    maxRetries: 0,
  });

  before(async () => {
    server = http.createServer((req, res) => {
      void (async () => {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
        const body = chunks.length ? (JSON.parse(Buffer.concat(chunks).toString('utf-8')) as Record<string, unknown>) : {};
        const url = new URL(req.url || '/', baseUrl);
        const send = (status: number, payload: unknown) => {
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(payload));
        };
        const p = url.pathname;
        if (p === '/wp-json/wp/v2/categories' && req.method === 'GET') {
          return send(200, [{ id: 10, name: 'Government Jobs', slug: 'government-jobs' }]);
        }
        if (p === '/wp-json/wp/v2/categories' && req.method === 'POST') {
          return send(201, { id: 10 + Math.floor(Math.random() * 1000), name: body.name, slug: body.slug });
        }
        if (p === '/wp-json/wp/v2/posts' && req.method === 'GET') {
          // Behaves like WordPress + the OmniHub mu-plugin: exact meta filters, slug filter.
          const filters: Array<[string, string]> = [];
          for (const key of [
            'omnihub_document_identity',
            'omnihub_advt_norm',
            'omnihub_source_url_norm',
            'omnihub_secondary_key',
          ]) {
            const v = url.searchParams.get(key);
            if (v) filters.push([key, v]);
          }
          const slug = url.searchParams.get('slug');
          const list = [...posts.values()].filter(
            (post) =>
              (!slug || post.slug === slug || post.meta.omnihub_external_identity === slug) &&
              filters.every(([k, v]) => post.meta[k] === v)
          );
          return send(200, list);
        }
        if (p === '/wp-json/wp/v2/posts' && req.method === 'POST') {
          if (createDelayMs) await new Promise((r) => setTimeout(r, createDelayMs));
          counts.create++;
          const id = nextId++;
          const slug = String(body.slug);
          const post: MockPost = {
            id,
            status: String(body.status),
            slug,
            link: `${baseUrl}/jobs/${slug}/`,
            title: { raw: String(body.title), rendered: String(body.title) },
            content: { raw: String(body.content), rendered: String(body.content) },
            excerpt: { raw: String(body.excerpt ?? ''), rendered: String(body.excerpt ?? '') },
            categories: (body.categories as number[]) ?? [],
            featured_media: 0,
            meta: (body.meta as Record<string, unknown>) ?? {},
            modified_gmt: new Date().toISOString(),
          };
          posts.set(id, post);
          return send(201, post);
        }
        const m = p.match(/^\/wp-json\/wp\/v2\/posts\/(\d+)$/);
        if (m) {
          const existing = posts.get(Number(m[1]));
          if (!existing) return send(404, { code: 'rest_post_invalid_id', message: 'Invalid post ID.' });
          if (req.method === 'GET') return send(200, existing);
          counts.update++;
          const updated: MockPost = {
            ...existing,
            status: String(body.status ?? existing.status),
            slug: String(body.slug ?? existing.slug),
            title: { raw: String(body.title), rendered: String(body.title) },
            content: { raw: String(body.content), rendered: String(body.content) },
            categories: (body.categories as number[]) ?? existing.categories,
            meta: { ...existing.meta, ...((body.meta as Record<string, unknown>) ?? {}) },
            modified_gmt: new Date().toISOString(),
          };
          posts.set(existing.id, updated);
          return send(200, updated);
        }
        return send(404, { code: 'not_found' });
      })();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    closeDatabase();
  });

  beforeEach(() => {
    initDatabase({ path: ':memory:', forceNew: true });
    seedDocument();
    posts.clear();
    counts.create = 0;
    counts.update = 0;
    createDelayMs = 0;
  });

  async function publish(
    recruitmentIdOrTarget: string | PublishingEvaluationTarget,
    status: 'draft' | 'publish' = 'draft'
  ) {
    const handler = new WordPressPublishStageHandler();
    const input =
      typeof recruitmentIdOrTarget === 'string'
        ? { recruitmentId: recruitmentIdOrTarget }
        : { target: recruitmentIdOrTarget };
    const jobId = typeof recruitmentIdOrTarget === 'string' ? recruitmentIdOrTarget : recruitmentIdOrTarget.recruitmentId;
    const res = await handler.execute(
      { ...input, status, clientConfig: clientConfig(), categories: ['Government Jobs'] },
      makeContext(`${jobId}-${crypto.randomUUID().slice(0, 8)}`)
    );
    return res as typeof res & { output: Record<string, unknown> };
  }

  it('normalises advertisement numbers and source URLs so OCR confusables converge', () => {
    assert.equal(normalizeAdvertisementNumber('Notice No. 04/2026-CGL'), normalizeAdvertisementNumber('O4/2O26-CGL'));
    assert.equal(normalizeAdvertisementNumber('Advt. No. 004/2026'), normalizeAdvertisementNumber('4 / 2026'));
    assert.equal(normalizeAdvertisementNumber('विज्ञापन संख्या ०२/२०२६'), normalizeAdvertisementNumber('02/2026'));
    assert.notEqual(normalizeAdvertisementNumber('04/2026'), normalizeAdvertisementNumber('05/2026'));
    assert.equal(
      normalizeSourceUrl('https://WWW.ssc.gov.in/notices/CGL-2026-official.pdf/#top'),
      normalizeSourceUrl('http://ssc.gov.in/notices/cgl-2026-official.pdf')
    );
    // Content hash is NOT part of the identity (re-uploaded identical/revised notice == same post).
    const a = computePublishingDocumentIdentity({ sourceId: SOURCE_ID, fields: baseFields(), sourceUrl: PDF_URL, contentHash: 'x' });
    const b = computePublishingDocumentIdentity({ sourceId: SOURCE_ID, fields: baseFields(), sourceUrl: PDF_URL, contentHash: 'y' });
    assert.equal(a.documentIdentityKey, b.documentIdentityKey);
  });

  it('OCR fallback fills a missing field on the SAME document/recruitment and re-publishing never duplicates', async () => {
    const recId = 'rec-ocrfb-01';
    seedRecruitment(recId, baseFields());
    const repos = getRepositories();
    const recruitmentsBefore = repos.recruitments.listAll().length;
    const documentsBefore = repos.documents.listAll().length;

    const first = await publish(recId);
    assert.equal(first.success, true, `${first.errorCode}: ${first.errorMessage}`);
    assert.equal(first.output.operation, 'CREATED');
    const postId = first.output.wpPostId;

    const ocr = new TestMockOCRProvider({ pages: { 1: { pageNumber: 1, text: OCR_PAGE_TEXT, quality_score: 0.9 } } });
    const service = new OcrFallbackReextractionService({ provider: ocr });
    const fb = await service.reextractStoredRecruitment(recId, { buffer: Buffer.from('%PDF-1.4 stored') });
    assert.equal(fb.outcome, 'MERGED', JSON.stringify(fb.rejectedFields));
    assert.deepEqual(fb.mergedFields.map((m) => m.field), ['age_max']);
    assert.equal(fb.recruitmentId, recId);
    assert.equal(fb.documentId, DOC_ID);

    // No new document / recruitment rows; identity of the recruitment untouched.
    assert.equal(repos.recruitments.listAll().length, recruitmentsBefore);
    assert.equal(repos.documents.listAll().length, documentsBefore);
    const row = repos.recruitments.findById(recId)!;
    assert.equal(row.notification_number, '04/2026-CGL');
    const payload = JSON.parse(row.raw_payload_json!);
    assert.equal(payload.fields.age_max.value, 32);
    assert.equal(payload.fields.age_max.evidence.derived_by, 'OCR_FALLBACK');

    const second = await publish(recId);
    assert.equal(second.success, true, `${second.errorCode}: ${second.errorMessage}`);
    assert.equal(second.output.operation, 'UPDATED');
    assert.equal(second.output.wpPostId, postId);
    assert.match(posts.get(Number(postId))!.content.raw, /32 Years/);

    // Re-running the fallback for the same content hash is a no-op, and so is re-publishing.
    const again = await service.reextractStoredRecruitment(recId, { buffer: Buffer.from('%PDF-1.4 stored') });
    assert.ok(['NOT_NEEDED', 'ALREADY_ATTEMPTED'].includes(again.outcome));
    const third = await publish(recId);
    assert.equal(third.output.operation, 'NOOP_IDEMPOTENT');

    assert.equal(counts.create, 1);
    assert.equal(posts.size, 1);
    assert.equal(repos.publishing.findByRecruitment(recId).length, 1);
  });

  it('STRUCTURED_EXTRACTION fallback keeps the candidate id / canonical identity and only adds evidenced fields', async () => {
    const repos = getRepositories();
    const doc = reconstructNormalizedDocumentFromDb(repos, DOC_ID, SOURCE_ID)!;
    const ctx = makeContext('job-struct-fb');
    const plain = await new StructuredExtractionStageHandler({ ocrFallbackProvider: null }).execute({ document: doc }, ctx);
    const ocr = new TestMockOCRProvider({ pages: { 1: { pageNumber: 1, text: OCR_PAGE_TEXT, quality_score: 0.9 } } });
    const withFallback = await new StructuredExtractionStageHandler({ ocrFallbackProvider: ocr }).execute(
      { document: doc, buffer: Buffer.from('%PDF-1.4 stored') },
      ctx
    );
    assert.equal(plain.output!.record.id, withFallback.output!.record.id);
    assert.equal(plain.output!.record.canonicalIdentityKey, withFallback.output!.record.canonicalIdentityKey);
    assert.equal(plain.output!.record.fields.age_max.value, null);
    assert.equal(withFallback.output!.record.fields.age_max.value, 32);
    assert.equal(withFallback.output!.record.fields.age_max.evidence?.derived_by, 'OCR_FALLBACK');
    assert.equal(
      withFallback.output!.record.fields.advertisement_number.value,
      plain.output!.record.fields.advertisement_number.value
    );
    assert.deepEqual(withFallback.persistMetadata?.ocrFallbackMergedFields, ['age_max']);
    // Same stored document (OCR text appended for evidence), no recruitment persisted before DUPLICATE_CHECK.
    assert.equal(repos.documents.listAll().length, 1);
    assert.match(repos.documents.getPages(DOC_ID)[0].extracted_text, /Maximum Age: 32 years/);
    assert.equal(repos.recruitments.listAll().length, 0);
  });

  it('identical payload is a no-op (no WordPress write)', async () => {
    seedRecruitment('rec-ocrfb-noop', baseFields());
    const a = await publish('rec-ocrfb-noop');
    assert.equal(a.output.operation, 'CREATED');
    const updatesBefore = counts.update;
    const b = await publish('rec-ocrfb-noop');
    assert.equal(b.output.operation, 'NOOP_IDEMPOTENT');
    assert.equal(b.output.wpPostId, a.output.wpPostId);
    assert.equal(counts.update, updatesBefore);
    assert.equal(counts.create, 1);
  });

  it('an OCR-misread advertisement number still matches the existing post (document identity + secondary key)', async () => {
    const original = await publish(target('rec-ocrfb-orig', baseFields()));
    assert.equal(original.output.operation, 'CREATED');
    const postId = original.output.wpPostId;

    // (a) Confusable misread "O4/2O26-CGL" from OCR under a DIFFERENT recruitment id.
    const misread = baseFields();
    misread.advertisement_number = {
      value: 'O4/2O26-CGL',
      state: 'EXTRACTED',
      confidence: 0.7,
      evidence: { ...ev('advertisement_number', 'Notice No. O4/2O26-CGL', 'OCR') },
    };
    const pageWithOcr = `${PAGE_TEXT}\nNotice No. O4/2O26-CGL\n`;
    const a = await publish(target('rec-ocrfb-misread-a', misread, pageWithOcr));
    assert.equal(a.success, true, `${a.errorCode}: ${a.errorMessage}`);
    assert.notEqual(a.output.operation, 'CREATED');
    assert.equal(a.output.wpPostId, postId);
    assert.equal(a.output.matchedExistingVia, 'DOCUMENT_IDENTITY');

    // (b) Genuinely different digits misread ("04/2025-CGL") -> caught by org + title + last date.
    const misread2 = baseFields();
    misread2.advertisement_number = {
      value: '04/2025-CGL',
      state: 'EXTRACTED',
      confidence: 0.7,
      evidence: { ...ev('advertisement_number', 'Notice No. 04/2025-CGL', 'OCR') },
    };
    const b = await publish(target('rec-ocrfb-misread-b', misread2, `${PAGE_TEXT}\nNotice No. 04/2025-CGL\n`));
    assert.equal(b.success, true, `${b.errorCode}: ${b.errorMessage}`);
    assert.notEqual(b.output.operation, 'CREATED');
    assert.equal(b.output.wpPostId, postId);
    assert.equal(b.output.matchedExistingVia, 'SECONDARY_ORG_TITLE_LAST_DATE');

    assert.equal(counts.create, 1);
    assert.equal(posts.size, 1);
  });

  it('two notices with trusted (text-layer) but different advt numbers are never merged by the secondary key', async () => {
    const first = await publish(target('rec-ocrfb-trusted-1', baseFields()));
    assert.equal(first.output.operation, 'CREATED');
    const second = baseFields();
    setField(second, 'advertisement_number', '05/2026-CGL', 'Notice No. 05/2026-CGL');
    const res = await publish(target('rec-ocrfb-trusted-2', second, `${PAGE_TEXT}\nNotice No. 05/2026-CGL\n`));
    assert.equal(res.success, true, `${res.errorCode}: ${res.errorMessage}`);
    assert.equal(res.output.operation, 'CREATED');
    assert.notEqual(res.output.wpPostId, first.output.wpPostId);
    assert.equal(counts.create, 2);
  });

  it('blocks concurrent creates: in-process races converge and a DB claim held by another worker prevents a create', async () => {
    // In-process: two different recruitment ids for the same document published at the same time.
    createDelayMs = 60;
    const [r1, r2] = await Promise.all([
      publish(target('rec-ocrfb-race-1', baseFields())),
      publish(target('rec-ocrfb-race-2', baseFields())),
    ]);
    assert.equal(r1.success && r2.success, true, `${r1.errorMessage} / ${r2.errorMessage}`);
    assert.equal(counts.create, 1);
    assert.equal(posts.size, 1);
    assert.equal(r1.output.wpPostId, r2.output.wpPostId);

    // Cross-process: another worker holds the DB claim for a NEW document identity.
    const repos = getRepositories();
    const other = baseFields();
    setField(other, 'advertisement_number', '09/2026-CHSL', 'Notice No. 09/2026-CHSL');
    setField(other, 'recruitment_title', 'Combined Higher Secondary Level Examination 2026', 'COMBINED HIGHER SECONDARY LEVEL EXAMINATION 2026');
    const otherPage = `${PAGE_TEXT}\nNotice No. 09/2026-CHSL\nCOMBINED HIGHER SECONDARY LEVEL EXAMINATION 2026\n`;
    const identity = computePublishingDocumentIdentity({ sourceId: SOURCE_ID, fields: other, sourceUrl: PDF_URL });
    const held = repos.publishing.claimIdentity({
      platform: 'WORDPRESS',
      identityKey: identity.documentIdentityKey,
      owner: 'other-process-worker',
      ttlMs: 60_000,
    });
    assert.equal(held.outcome, 'ACQUIRED');
    assert.equal(
      repos.publishing.claimIdentity({ platform: 'WORDPRESS', identityKey: identity.documentIdentityKey, owner: 'me', ttlMs: 60_000 }).outcome,
      'HELD'
    );

    const blocked = await publish(target('rec-ocrfb-chsl', other, otherPage));
    assert.equal(blocked.success, false);
    assert.equal(blocked.errorCode, 'WP_PUBLISH_IN_PROGRESS');
    assert.equal(counts.create, 1, 'must not create while another worker holds the claim');

    // The other worker crashed: its claim expires and the retry proceeds to create exactly once.
    getDatabase()
      .prepare('UPDATE publishing_claims SET expires_at = ? WHERE identity_key = ?')
      .run('2000-01-01T00:00:00.000Z', identity.documentIdentityKey);
    const retried = await publish(target('rec-ocrfb-chsl', other, otherPage));
    assert.equal(retried.success, true, `${retried.errorCode}: ${retried.errorMessage}`);
    assert.equal(retried.output.operation, 'CREATED');
    assert.equal(counts.create, 2);
    const claim = repos.publishing.getClaim('WORDPRESS', identity.documentIdentityKey)!;
    assert.equal(claim.external_post_id, String(retried.output.wpPostId));

    // The DB also refuses a second row for the same document identity.
    assert.throws(() =>
      repos.publishing.create({
        id: 'pub-dup',
        job_id: 'x',
        platform: 'WORDPRESS',
        external_post_id: '999',
        external_identity_key: 'some-other-key',
        publish_status: 'PUBLISHED',
        validation_check_passed: 1,
        published_at: null,
        payload_hash: null,
        error_message: null,
        document_identity_key: identity.documentIdentityKey,
      })
    );
  });

  it('never overwrites a PUBLISHED post with fallback-derived values unless the field was empty', async () => {
    const recId = 'rec-ocrfb-live';
    const live = await publish(target(recId, baseFields()), 'publish');
    assert.equal(live.output.operation, 'CREATED');
    const postId = Number(live.output.wpPostId);

    // Gap fill (age_max was empty on the live post) is allowed.
    const gapFill = baseFields();
    gapFill.age_max = {
      value: 32,
      state: 'EXTRACTED',
      confidence: 0.8,
      evidence: { ...ev('age_max', 'Maximum Age: 32 years', 'OCR'), derived_by: 'OCR_FALLBACK' },
    };
    const filled = await publish(target(recId, gapFill, OCR_PAGE_TEXT), 'publish');
    assert.equal(filled.output.operation, 'UPDATED');
    assert.match(posts.get(postId)!.content.raw, /32 Years/);
    const updatesAfterFill = counts.update;

    // Overwrite of a non-empty live value by the fallback goes to review, not to WordPress.
    const overwrite = JSON.parse(JSON.stringify(gapFill)) as StructuredRecruitmentData;
    overwrite.total_vacancies = {
      value: 16000,
      state: 'EXTRACTED',
      confidence: 0.95,
      evidence: { ...ev('total_vacancies', 'Revised Vacancies: 16000', 'OCR'), derived_by: 'OCR_FALLBACK' },
    };
    const held = await publish(target(recId, overwrite, OCR_PAGE_TEXT), 'publish');
    assert.equal(held.success, true);
    assert.equal(held.output.operation, 'HELD_FOR_REVIEW');
    assert.deepEqual(held.output.reviewRequiredFields, ['total_vacancies']);
    assert.equal(counts.update, updatesAfterFill, 'live post must not be written');
    assert.match(posts.get(postId)!.content.raw, /14582/);
    assert.doesNotMatch(posts.get(postId)!.content.raw, /16000/);
    const record = getRepositories().publishing.findById(String(held.output.publishingRecordId))!;
    assert.equal(record.review_status, 'PENDING_REVIEW');
    assert.match(record.review_payload_json!, /total_vacancies/);
    assert.equal(counts.create, 1);
  });

  it('a corrigendum updates the ORIGINAL post (corrigendum section) while a different notice gets its own post', async () => {
    const recId = 'rec-ocrfb-corr';
    seedRecruitment(recId, baseFields());
    const original = await publish(recId);
    assert.equal(original.output.operation, 'CREATED');
    const postId = Number(original.output.wpPostId);

    const repos = getRepositories();
    repos.documents.create({
      id: 'doc-ocrfb-corrigendum',
      source_document_id: 'sdoc-ocrfb-cgl-2026',
      source_url: 'https://ssc.gov.in/notices/cgl-2026-corrigendum.pdf',
      canonical_url: 'https://ssc.gov.in/notices/cgl-2026-corrigendum.pdf',
      source_domain: 'ssc.gov.in',
      file_path: null,
      file_size: 512,
      page_count: 1,
      mime_type: 'application/pdf',
      sha256_hash: 'c'.repeat(64),
      storage_uri: null,
      validation_status: 'VALID',
      validation_notes: null,
      extraction_status: 'EXTRACTED',
      extraction_method: 'DIRECT_TEXT',
      is_scanned: 0,
    });
    repos.corrigendumAssociations.create({
      id: 'corr-ocrfb-01',
      original_recruitment_id: recId,
      corrigendum_document_id: 'doc-ocrfb-corrigendum',
      related_document_id: DOC_ID,
      amendment_type: 'EXTENSION_OF_LAST_DATE',
      updated_field: 'application_last_date',
      source_page: 1,
      old_value: '2026-07-01',
      new_value: '2026-07-15',
      evidence_snippet: 'Last date extended to 15/07/2026',
      effective_date: '2026-07-15',
      created_at: new Date().toISOString(),
    });

    const updated = await publish(recId);
    assert.equal(updated.success, true, `${updated.errorCode}: ${updated.errorMessage}`);
    assert.equal(updated.output.operation, 'UPDATED');
    assert.equal(updated.output.wpPostId, postId);
    const html = posts.get(postId)!.content.raw;
    assert.match(html, /Corrigendum \/ Updates/);
    assert.match(html, /15\/07\/2026/);

    // A truly different notice (different advt no. + title) is a new post.
    const other = baseFields();
    setField(other, 'advertisement_number', '09/2026-CHSL', 'Notice No. 09/2026-CHSL');
    setField(other, 'recruitment_title', 'Combined Higher Secondary Level Examination 2026', 'COMBINED HIGHER SECONDARY LEVEL EXAMINATION 2026');
    const fresh = await publish(
      target('rec-ocrfb-other', other, `${PAGE_TEXT}\nNotice No. 09/2026-CHSL\nCOMBINED HIGHER SECONDARY LEVEL EXAMINATION 2026\n`)
    );
    assert.equal(fresh.output.operation, 'CREATED');
    assert.notEqual(fresh.output.wpPostId, postId);
    assert.equal(counts.create, 2);
  });

  it('stores source PDF URL, advertisement number and content/evidence hashes as post meta and publishing columns', async () => {
    seedRecruitment('rec-ocrfb-meta', baseFields());
    const res = await publish('rec-ocrfb-meta');
    const meta = posts.get(Number(res.output.wpPostId))!.meta;
    assert.equal(meta.omnihub_source_pdf_url, PDF_URL);
    assert.equal(meta.omnihub_advertisement_number, '04/2026-CGL');
    assert.equal(meta.omnihub_advt_norm, normalizeAdvertisementNumber('04/2026-CGL'));
    assert.equal(meta.omnihub_content_hash, PDF_SHA);
    assert.match(String(meta.omnihub_evidence_hash), /^[0-9a-f]{64}$/);
    assert.match(String(meta.omnihub_document_identity), /^docid:/);
    const rec = getRepositories().publishing.findByRecruitment('rec-ocrfb-meta')[0];
    assert.equal(rec.document_identity_key, meta.omnihub_document_identity);
    assert.equal(rec.content_hash, PDF_SHA);
    assert.ok(rec.published_fields_json);
  });

  it('fallback merge never replaces an existing identity field and requires evidence on the stored page', () => {
    const base = baseFields();
    const candidate = baseFields();
    candidate.advertisement_number = { value: '05/2026-CGL', state: 'VERIFIED', confidence: 0.99, evidence: { ...ev('advertisement_number', 'Notice No. 05/2026-CGL', 'OCR') } };
    candidate.age_max = { value: 40, state: 'VERIFIED', confidence: 0.99, evidence: { ...ev('age_max', 'Maximum Age: 40 years', 'OCR') } };
    const result = mergeOcrFallbackFields({
      base,
      candidate,
      targetFields: ['advertisement_number', 'age_max'],
      validationPages: [{ pageNumber: 1, extractedText: PAGE_TEXT }],
    });
    assert.equal(result.merged.length, 0);
    assert.deepEqual(
      result.rejected.map((r) => r.reason).sort(),
      ['EVIDENCE_NOT_ON_STORED_PAGE', 'IDENTITY_FIELD_LOCKED']
    );
    assert.equal(result.fields.advertisement_number.value, '04/2026-CGL');
  });

  it('freshness gate blocks expired advertisements when enabled (GATE_REFERENCE_DATE pins today)', async () => {
    const prev = { f: process.env.GATE_FRESHNESS, d: process.env.GATE_REFERENCE_DATE };
    try {
      process.env.GATE_FRESHNESS = 'on';
      process.env.GATE_REFERENCE_DATE = '2026-12-07';
      const expired = await PublishingGate.evaluate({ ...target('rec-fresh', baseFields()) });
      assert.equal(expired.allowed, false);
      assert.ok(expired.reasons.some((r) => r.startsWith('EXPIRED')));
      process.env.GATE_REFERENCE_DATE = '2026-06-15';
      const open = await PublishingGate.evaluate({ ...target('rec-fresh-2', baseFields()) });
      assert.equal(open.allowed, true, open.reasons.join('; '));
    } finally {
      if (prev.f === undefined) delete process.env.GATE_FRESHNESS;
      else process.env.GATE_FRESHNESS = prev.f;
      if (prev.d === undefined) delete process.env.GATE_REFERENCE_DATE;
      else process.env.GATE_REFERENCE_DATE = prev.d;
    }
  });

  it('replacePages is atomic: a failed re-insert rolls back the delete (no half-updated document)', () => {
    const repos = getRepositories();
    const before = repos.documents.getPages(DOC_ID);
    assert.ok(before.length > 0, 'fixture document must have pages');
    const dupId = crypto.randomUUID();
    const bad = [1, 2].map((n) => ({
      id: dupId, // same primary key twice -> second insert fails mid-way
      document_id: DOC_ID,
      page_number: n,
      char_count: 3,
      extracted_text: 'new',
      extraction_method: 'OCR',
      is_scanned: 1,
      quality_score: null,
    }));
    assert.throws(() => repos.documents.replacePages(DOC_ID, bad));
    const after = repos.documents.getPages(DOC_ID);
    assert.deepEqual(after.map((p) => p.extracted_text), before.map((p) => p.extracted_text));
  });

  it('stripOcrFallbackText keeps only the original text layer (OCR block never leaks into similarity/search)', () => {
    const original = 'Advertisement No. 01/2026 Last date 30-12-2026';
    const combined = `${original}\n\n${OCR_FALLBACK_PAGE_MARKER}\nAdvertisernent No. O1/2026 Last date 30-12-2O26`;
    assert.equal(stripOcrFallbackText(combined), original);
    assert.equal(stripOcrFallbackText(original), original);
  });

  it(`migrates a v5 database to v${CURRENT_SCHEMA_VERSION} (identity columns, claims table, unique index)`, () => {
    closeDatabase();
    const dbPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'omnihub-v6-')), 'legacy.db');
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE publishing_records (
        id TEXT PRIMARY KEY, job_id TEXT NOT NULL, recruitment_id TEXT, platform TEXT NOT NULL,
        external_post_id TEXT, external_identity_key TEXT, permalink TEXT, post_status TEXT,
        categories_json TEXT, canonical_source_url TEXT, official_pdf_url TEXT,
        publish_status TEXT NOT NULL DEFAULT 'PENDING', validation_check_passed INTEGER NOT NULL DEFAULT 0,
        published_at TEXT, updated_at TEXT, payload_hash TEXT, error_message TEXT
      );
      INSERT INTO publishing_records (id, job_id, platform, external_post_id, external_identity_key, publish_status)
      VALUES ('pub-legacy', 'job-legacy', 'WORDPRESS', '42', 'omnihub-legacy-key', 'PUBLISHED');
      PRAGMA user_version = 5;
    `);
    legacy.close();
    const db = initDatabase({ path: dbPath, forceNew: true });
    const cols = (db.prepare("PRAGMA table_info('publishing_records')").all() as Array<{ name: string }>).map((c) => c.name);
    for (const c of ['document_identity_key', 'advertisement_number_norm', 'source_url_norm', 'secondary_match_key', 'content_hash', 'review_status', 'published_fields_json']) {
      assert.ok(cols.includes(c), `missing column ${c}`);
    }
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name = 'publishing_claims'").get());
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name = 'idx_publishing_document_identity'").get());
    assert.equal((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, CURRENT_SCHEMA_VERSION);
    assert.equal(getRepositories().publishing.findByExternalIdentity('WORDPRESS', 'omnihub-legacy-key')?.external_post_id, '42');
    closeDatabase();
  });
});
