/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { ExtractedField, StructuredRecruitmentData } from '../extraction/types.ts';

/**
 * Stable publishing identity for one official notice.
 *
 * Primary identity  = source/organisation + normalised advertisement number + normalised source URL.
 * Secondary identity = organisation + normalised title + last date (guards against OCR misreads of the
 *                      advertisement number before a WordPress post is ever created).
 *
 * The PDF content hash is deliberately NOT part of either key: it is only carried as a version /
 * change-detection marker, so a re-uploaded identical (or revised) notice never becomes a new post.
 */

export type IdentityFieldProvenance =
  | 'LISTING_METADATA'
  | 'TEXT_LAYER'
  | 'PRIMARY_PASS'
  | 'OCR'
  | 'AI'
  | 'NONE';

export interface PublishingDocumentIdentity {
  /** Deterministic primary key: `docid:<sha256-24>` */
  documentIdentityKey: string;
  /** Human readable basis of the primary key (useful in audit logs). */
  documentIdentityBasis: string;
  advertisementNumber: string | null;
  advertisementNumberNorm: string;
  advertisementNumberProvenance: IdentityFieldProvenance;
  sourceUrl: string;
  sourceUrlNorm: string;
  /** `sec:<sha256-24>` or null when organisation/title/last date are not all available. */
  secondaryMatchKey: string | null;
  /** PDF content hash (sha256) for version/change detection only. */
  contentHash: string | null;
  /** Hash over the evidence snippets backing the published fields. */
  evidenceHash: string;
}

const DEVANAGARI_DIGITS = '०१२३४५६७८९';

function foldDevanagariDigits(raw: string): string {
  return raw.replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)));
}

/**
 * Normalises an advertisement number for MATCHING (never for display):
 * - strips "Advt. No.", "Notice No.", "विज्ञापन संख्या" style prefixes,
 * - folds Devanagari digits and the OCR-confusable glyphs (O->0, I/l/|->1, S->5, B->8, Z->2)
 *   so that a text-layer "04/2026" and an OCR "O4/2O26" converge,
 * - collapses every separator into a single "-" and drops leading zeros of numeric runs.
 */
export function normalizeAdvertisementNumber(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  let s = foldDevanagariDigits(String(raw)).trim().toUpperCase();
  if (!s) return '';
  s = s
    .replace(/^(?:ADVT\.?|ADVERTISEMENT|NOTICE|NOTIFICATION|CEN|विज्ञापन|सूचना)\s*(?:NO\.?|NUMBER|संख्या|सं\.?)?\s*[:.\-–]?\s*/u, '')
    .replace(/\b(?:NO\.?|NUMBER)\s*[:.\-–]?\s*/g, '');
  s = s
    .replace(/O/g, '0')
    .replace(/[IL|]/g, '1')
    .replace(/S/g, '5')
    .replace(/B/g, '8')
    .replace(/Z/g, '2');
  s = s.replace(/[^A-Z0-9\u0900-\u097F]+/gu, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  s = s.replace(/(^|-)0+(\d)/g, '$1$2');
  return s;
}

export function normalizeSourceUrl(raw: string | null | undefined): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    parsed.hash = '';
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = decodeURI(parsed.pathname).replace(/\/+$/, '') || '/';
    // Drop tracking parameters but keep meaningful query strings (some portals serve PDFs by id).
    const params = [...parsed.searchParams.entries()]
      .filter(([k]) => !/^(utm_|fbclid|gclid|ver$|v$|_$)/i.test(k))
      .sort(([a], [b]) => a.localeCompare(b));
    const query = params.length ? `?${params.map(([k, v]) => `${k}=${v}`).join('&')}` : '';
    // http/https of the same official document are the same notice.
    return `${host}${parsed.port ? `:${parsed.port}` : ''}${pathname.toLowerCase()}${query}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

export function normalizeTitleForMatch(raw: string | null | undefined): string {
  return foldDevanagariDigits(String(raw ?? ''))
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/gu, ' ')
    .replace(/\b(?:the|of|for|and|in|notice|notification|advertisement|advt|recruitment|official)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeOrganization(raw: string | null | undefined): string {
  return normalizeTitleForMatch(raw).replace(/\s+/g, '-');
}

function digest(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 24);
}

function isEmptyValue(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '') ||
    (Array.isArray(value) && value.length === 0)
  );
}

export function fieldHasValue(field: ExtractedField<unknown> | undefined | null): boolean {
  return Boolean(
    field && field.state !== 'MISSING' && field.state !== 'NOT_APPLICABLE' && !isEmptyValue(field.value)
  );
}

/** True when a field value came from the OCR re-extraction fallback rather than the primary pass. */
export function isFallbackDerived(field: ExtractedField<unknown> | undefined | null): boolean {
  return Boolean(field?.evidence && field.evidence.derived_by === 'OCR_FALLBACK');
}

function fieldProvenance(field: ExtractedField<unknown> | undefined | null): IdentityFieldProvenance {
  if (!fieldHasValue(field)) return 'NONE';
  const ev = field!.evidence;
  if (!ev) return 'AI';
  if (ev.derived_by === 'OCR_FALLBACK' || ev.extraction_method === 'OCR') return 'OCR';
  if (ev.extraction_method === 'DOCUMENT_METADATA') return 'LISTING_METADATA';
  return 'TEXT_LAYER';
}

/**
 * Picks the advertisement number used for IDENTITY. Preference order:
 *   adapter/listing metadata  >  PDF text layer  >  OCR / fallback / AI.
 * An OCR-derived number is still returned (better than nothing) but flagged so callers can require a
 * secondary match before allowing a create.
 */
export function resolveIdentityAdvertisementNumber(params: {
  fields: StructuredRecruitmentData;
  listingAdvertisementNumber?: string | null;
  storedAdvertisementNumber?: string | null;
}): { value: string | null; provenance: IdentityFieldProvenance } {
  const listing = String(params.listingAdvertisementNumber ?? '').trim();
  if (listing) return { value: listing, provenance: 'LISTING_METADATA' };

  const field = params.fields.advertisement_number;
  const provenance = fieldProvenance(field);
  if (provenance === 'TEXT_LAYER' || provenance === 'LISTING_METADATA') {
    return { value: String(field.value).trim(), provenance };
  }

  // The recruitment row's notification_number is written by the primary extraction pass and is never
  // overwritten by the OCR fallback, so it beats a fallback-derived value for identity purposes.
  const stored = String(params.storedAdvertisementNumber ?? '').trim();
  if (stored && (provenance === 'NONE' || isFallbackDerived(field))) {
    return { value: stored, provenance: 'PRIMARY_PASS' };
  }

  if (provenance === 'NONE') return { value: null, provenance: 'NONE' };
  return { value: String(field.value).trim(), provenance };
}

export function computeEvidenceHash(fields: StructuredRecruitmentData): string {
  const parts = Object.entries(fields)
    .filter(([, f]) => fieldHasValue(f as ExtractedField<unknown>))
    .map(([k, f]) => `${k}=${(f as ExtractedField<unknown>).evidence?.evidence_text ?? ''}`)
    .sort();
  return crypto.createHash('sha256').update(parts.join('\n')).digest('hex');
}

export function computePublishingDocumentIdentity(params: {
  sourceId: string;
  fields: StructuredRecruitmentData;
  sourceUrl: string;
  listingAdvertisementNumber?: string | null;
  storedAdvertisementNumber?: string | null;
  contentHash?: string | null;
}): PublishingDocumentIdentity {
  const sourceKey = (params.sourceId || 'UNKNOWN_SOURCE').trim().toUpperCase();
  const advt = resolveIdentityAdvertisementNumber({
    fields: params.fields,
    listingAdvertisementNumber: params.listingAdvertisementNumber,
    storedAdvertisementNumber: params.storedAdvertisementNumber,
  });
  const advertisementNumberNorm = normalizeAdvertisementNumber(advt.value);
  const sourceUrlNorm = normalizeSourceUrl(params.sourceUrl);

  const basis = `${sourceKey}|advt:${advertisementNumberNorm}|url:${sourceUrlNorm}`;

  const org = normalizeOrganization(String(params.fields.organization?.value ?? '')) || sourceKey.toLowerCase();
  const title = normalizeTitleForMatch(String(params.fields.recruitment_title?.value ?? ''));
  const lastDate = String(params.fields.application_last_date?.value ?? '').trim();
  const secondaryMatchKey =
    title.length >= 6 && /^\d{4}-\d{2}-\d{2}$/.test(lastDate)
      ? `sec:${digest(`${sourceKey}|${org}|${title}|${lastDate}`)}`
      : null;

  return {
    documentIdentityKey: `docid:${digest(basis)}`,
    documentIdentityBasis: basis,
    advertisementNumber: advt.value,
    advertisementNumberNorm,
    advertisementNumberProvenance: advt.provenance,
    sourceUrl: params.sourceUrl,
    sourceUrlNorm,
    secondaryMatchKey,
    contentHash: params.contentHash ?? null,
    evidenceHash: computeEvidenceHash(params.fields),
  };
}

/** Compact snapshot of field values as published (used to detect what a later update changes). */
export function snapshotFieldValues(fields: StructuredRecruitmentData): Record<string, unknown> {
  const snap: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(fields)) {
    const f = field as ExtractedField<unknown> | undefined;
    snap[key] = fieldHasValue(f) ? f!.value : null;
  }
  return snap;
}

export interface ReviewRequiredChange {
  field: string;
  previous: unknown;
  proposed: unknown;
}

/**
 * Fallback-derived values must never silently overwrite a field that was already non-empty on a
 * PUBLISHED post. Gap-filling (previously empty) and primary-pass / corrigendum changes are allowed.
 */
export function findFallbackChangesRequiringReview(
  previousSnapshot: Record<string, unknown> | null,
  fields: StructuredRecruitmentData
): ReviewRequiredChange[] {
  if (!previousSnapshot) return [];
  const out: ReviewRequiredChange[] = [];
  for (const [key, field] of Object.entries(fields)) {
    const f = field as ExtractedField<unknown> | undefined;
    if (!isFallbackDerived(f) || !fieldHasValue(f)) continue;
    const previous = previousSnapshot[key];
    if (isEmptyValue(previous)) continue;
    if (JSON.stringify(previous) !== JSON.stringify(f!.value)) {
      out.push({ field: key, previous, proposed: f!.value });
    }
  }
  return out;
}
