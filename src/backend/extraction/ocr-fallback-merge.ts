/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ExtractedField, StructuredRecruitmentData } from './types.ts';
import { EvidenceValidator } from './evidence-validator.ts';

/**
 * Field-level merge rules for the OCR re-extraction fallback.
 *
 * The fallback re-reads the SAME stored PDF through OCR and only ever IMPROVES the existing structured
 * record: it never creates a new document/recruitment and never touches identity fields that the primary
 * (text-layer / listing) pass already produced.
 */

/** Fields whose absence / low confidence triggers the fallback (override with OCR_FALLBACK_FIELDS). */
export const DEFAULT_OCR_FALLBACK_FIELDS: ReadonlyArray<keyof StructuredRecruitmentData> = [
  'advertisement_number',
  'total_vacancies',
  'application_start_date',
  'application_last_date',
  'educational_qualification',
  'age_min',
  'age_max',
  'application_fee',
];

/** Identity fields: the fallback may fill them when EMPTY but never replaces an existing value. */
export const OCR_FALLBACK_IDENTITY_FIELDS: ReadonlySet<string> = new Set([
  'advertisement_number',
  'organization',
  'recruitment_title',
  'official_notification_url',
]);

export interface OcrFallbackMergedField {
  field: string;
  previousState: string;
  previousValue: unknown;
  newValue: unknown;
  confidence: number;
  pageNumber: number;
}

export interface OcrFallbackRejectedField {
  field: string;
  reason:
    | 'NOT_FOUND_BY_OCR'
    | 'CANDIDATE_NOT_VALID'
    | 'NO_VERIFIED_EVIDENCE'
    | 'IDENTITY_FIELD_LOCKED'
    | 'NOT_IMPROVED'
    | 'LOW_CONFIDENCE'
    | 'EVIDENCE_NOT_ON_STORED_PAGE';
}

function hasValue(field: ExtractedField<unknown> | undefined | null): boolean {
  if (!field || field.state === 'MISSING' || field.state === 'NOT_APPLICABLE') return false;
  const v = field.value;
  return !(
    v === null ||
    v === undefined ||
    (typeof v === 'string' && v.trim() === '') ||
    (Array.isArray(v) && v.length === 0)
  );
}

export function resolveOcrFallbackTargetFields(): Array<keyof StructuredRecruitmentData> {
  const raw = (process.env.OCR_FALLBACK_FIELDS || '').trim();
  if (!raw) return [...DEFAULT_OCR_FALLBACK_FIELDS];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean) as Array<keyof StructuredRecruitmentData>;
}

/** Critical fields that are missing, invalid/conflicting, or below `minConfidence`. */
export function findFieldsNeedingOcrFallback(
  fields: StructuredRecruitmentData,
  targetFields: ReadonlyArray<keyof StructuredRecruitmentData> = DEFAULT_OCR_FALLBACK_FIELDS,
  minConfidence = 0.6
): Array<keyof StructuredRecruitmentData> {
  const out: Array<keyof StructuredRecruitmentData> = [];
  for (const key of targetFields) {
    const f = fields[key] as ExtractedField<unknown> | undefined;
    if (!f) continue;
    if (f.state === 'NOT_APPLICABLE') continue;
    if (!hasValue(f) || f.state === 'INVALID' || f.state === 'CONFLICT' || f.confidence < minConfidence) {
      out.push(key);
    }
  }
  return out;
}

/**
 * Notice-type documents (answer key, admit card, result, schedule…) never carry vacancies/age, so OCR'ing
 * them for those fields is wasted spend. Mirrors the publishing gate's light-gate heuristic.
 */
export function looksLikeNoticeDocument(fields: StructuredRecruitmentData): boolean {
  const title = String(fields.recruitment_title?.value || '');
  const noticeRe =
    /answer\s*key|admit\s*card|e-?admit|result|marks|cut-?off|schedule|advisory|interview|document\s*verification|सूचना|परिणाम|उत्तर\s*कुंजी|प्रवेश\s*पत्र|साक्षात्कार/i;
  return (
    noticeRe.test(title) &&
    !hasValue(fields.total_vacancies as ExtractedField<unknown>) &&
    !hasValue(fields.age_min as ExtractedField<unknown>) &&
    !hasValue(fields.age_max as ExtractedField<unknown>)
  );
}

/**
 * Merges ONLY improved, evidence-validated fields from the OCR candidate into a copy of `base`.
 * `validationPages` are the pages that will be stored for the document after the merge (text layer +
 * OCR text); every merged snippet must be verifiable on them so the publishing gate can re-check it.
 */
export function mergeOcrFallbackFields(params: {
  base: StructuredRecruitmentData;
  candidate: StructuredRecruitmentData;
  targetFields: ReadonlyArray<keyof StructuredRecruitmentData>;
  validationPages: Array<{ pageNumber: number; extractedText: string }>;
  minConfidence?: number;
  provider?: string;
  modelVersion?: string;
}): {
  fields: StructuredRecruitmentData;
  merged: OcrFallbackMergedField[];
  rejected: OcrFallbackRejectedField[];
} {
  const minConfidence = params.minConfidence ?? 0.6;
  const fields = JSON.parse(JSON.stringify(params.base)) as StructuredRecruitmentData;
  const merged: OcrFallbackMergedField[] = [];
  const rejected: OcrFallbackRejectedField[] = [];

  for (const key of params.targetFields) {
    const b = params.base[key] as ExtractedField<unknown> | undefined;
    const c = params.candidate[key] as ExtractedField<unknown> | undefined;

    if (!hasValue(c)) {
      rejected.push({ field: key, reason: 'NOT_FOUND_BY_OCR' });
      continue;
    }
    if (c!.state !== 'VERIFIED' && c!.state !== 'EXTRACTED') {
      rejected.push({ field: key, reason: 'CANDIDATE_NOT_VALID' });
      continue;
    }
    const ev = c!.evidence;
    if (!ev || !(ev.verified_in_document || ev.verifiedInDocument)) {
      rejected.push({ field: key, reason: 'NO_VERIFIED_EVIDENCE' });
      continue;
    }
    if (OCR_FALLBACK_IDENTITY_FIELDS.has(key) && hasValue(b)) {
      rejected.push({ field: key, reason: 'IDENTITY_FIELD_LOCKED' });
      continue;
    }
    if (c!.confidence < minConfidence) {
      rejected.push({ field: key, reason: 'LOW_CONFIDENCE' });
      continue;
    }
    const baseUsable = hasValue(b) && b!.state !== 'INVALID' && b!.state !== 'CONFLICT';
    if (baseUsable && c!.confidence <= b!.confidence) {
      rejected.push({ field: key, reason: 'NOT_IMPROVED' });
      continue;
    }
    const onStoredPage = EvidenceValidator.verifySnippetOnPage(ev, params.validationPages);
    if (!onStoredPage.verified) {
      rejected.push({ field: key, reason: 'EVIDENCE_NOT_ON_STORED_PAGE' });
      continue;
    }

    (fields as unknown as Record<string, ExtractedField<unknown>>)[key] = {
      ...c!,
      evidence: {
        ...ev,
        extraction_method: 'OCR',
        derived_by: 'OCR_FALLBACK',
        verified_in_document: true,
        ...(params.provider ? { provider: params.provider } : {}),
        ...(params.modelVersion ? { model_version: params.modelVersion } : {}),
        timestamp: new Date().toISOString(),
      },
      validationNotes: `OCR fallback re-extraction (previous state ${b?.state ?? 'MISSING'})`,
    };
    merged.push({
      field: key,
      previousState: b?.state ?? 'MISSING',
      previousValue: b?.value ?? null,
      newValue: c!.value,
      confidence: c!.confidence,
      pageNumber: ev.page_number ?? ev.pageNumber ?? 0,
    });
  }

  return { fields, merged, rejected };
}
