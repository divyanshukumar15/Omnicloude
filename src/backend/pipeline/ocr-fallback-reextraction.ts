/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import { getRepositories, getDatabase, type RepositoryContainer } from '../database/index.ts';
import { runInSqliteTransaction } from '../database/connection.ts';
import { OCR_FALLBACK_PAGE_MARKER, stripOcrFallbackText } from '../extraction/ocr-fallback-text.ts';
import type { NormalizedDocument, NormalizedPage } from '../ingestion/types.ts';
import type { OCRProvider } from '../ingestion/ocr/types.ts';
import { OcrOrchestrator } from '../ingestion/ocr/ocr-orchestrator.ts';
import type { StructuredRecruitmentData, StructuredRecruitmentRecord } from '../extraction/types.ts';
import {
  findFieldsNeedingOcrFallback,
  looksLikeNoticeDocument,
  mergeOcrFallbackFields,
  resolveOcrFallbackTargetFields,
  type OcrFallbackMergedField,
  type OcrFallbackRejectedField,
} from '../extraction/ocr-fallback-merge.ts';
import { getAuditService } from '../audit/index.ts';
import { logger } from '../config/logger.ts';
import {
  loadPdfBufferFromDurableStorage,
  reconstructNormalizedDocumentFromDb,
  reconstructStructuredRecruitmentFromDb,
} from './ingestion-handlers.ts';

/**
 * OCR re-extraction FALLBACK.
 *
 * Runs only when structured extraction left critical fields missing / low-confidence. It OCRs the SAME
 * stored PDF, re-runs structured extraction on the OCR text as an in-memory candidate, and merges back
 * only improved, evidence-validated fields:
 *   - the document row and recruitment row keep their ids (no new document/recruitment, no new identity),
 *   - identity fields (advt no., organisation, title, notification URL) are filled only when empty,
 *   - merged values carry evidence.derived_by = 'OCR_FALLBACK' so publishing can route changes to an
 *     already-live post into review instead of overwriting it,
 *   - the OCR text is appended to the stored page text so the publishing gate can re-verify evidence.
 * Publishing is a separate, idempotent stage: re-running this never creates a WordPress post by itself.
 */

export type OcrFallbackOutcome =
  | 'MERGED'
  | 'NO_IMPROVEMENT'
  | 'NOT_NEEDED'
  | 'ALREADY_ATTEMPTED'
  | 'OCR_UNAVAILABLE'
  | 'NO_PDF'
  | 'NOT_FOUND'
  | 'OCR_FAILED';

export interface OcrFallbackResult {
  outcome: OcrFallbackOutcome;
  recruitmentId: string | null;
  documentId: string | null;
  neededFields: string[];
  mergedFields: OcrFallbackMergedField[];
  rejectedFields: OcrFallbackRejectedField[];
  record?: StructuredRecruitmentRecord;
}

export interface OcrFallbackAttemptMarker {
  attemptedAt: string;
  contentHash: string | null;
  provider: string;
  modelVersion: string;
  outcome: OcrFallbackOutcome;
  mergedFields: string[];
}

export { OCR_FALLBACK_PAGE_MARKER, stripOcrFallbackText };

export function isOcrFallbackEnabled(): boolean {
  return (process.env.OCR_FALLBACK_REEXTRACTION || 'on').toLowerCase() !== 'off';
}

/** Default provider: the same engine selection the TEXT_EXTRACTION stage uses. */
export function resolveDefaultOcrFallbackProvider(): OCRProvider | null {
  const provider = new OcrOrchestrator().getProvider();
  return provider.isAvailable() ? provider : null;
}

export interface OcrFallbackServiceOptions {
  provider?: OCRProvider | null;
  minConfidence?: number;
  maxPages?: number;
  timeoutMs?: number;
}

export class OcrFallbackReextractionService {
  private provider: OCRProvider | null;
  private minConfidence: number;
  private maxPages: number;
  private timeoutMs: number;

  constructor(options: OcrFallbackServiceOptions = {}) {
    this.provider = options.provider === undefined ? resolveDefaultOcrFallbackProvider() : options.provider;
    this.minConfidence = options.minConfidence ?? Number(process.env.OCR_FALLBACK_MIN_CONFIDENCE || 0.6);
    this.maxPages = options.maxPages ?? Number(process.env.OCR_FALLBACK_MAX_PAGES || 8);
    this.timeoutMs = options.timeoutMs ?? Number(process.env.OCR_FALLBACK_TIMEOUT_MS || 60000);
  }

  /**
   * Improves an in-memory extraction candidate of a document that is already stored (TEXT_EXTRACTION
   * persisted it). The candidate keeps its id and canonicalIdentityKey; augmented page text is written
   * back to the SAME document so downstream evidence checks pass.
   */
  async improveCandidate(params: {
    record: StructuredRecruitmentRecord;
    document: NormalizedDocument;
    correlationId: string;
    buffer?: Buffer;
  }): Promise<OcrFallbackResult> {
    return this.run({ ...params, persistRecruitment: false });
  }

  /** Re-runs the fallback for a recruitment that is already persisted (e.g. from an operations job). */
  async reextractStoredRecruitment(
    recruitmentId: string,
    options: { correlationId?: string; buffer?: Buffer; force?: boolean } = {}
  ): Promise<OcrFallbackResult> {
    const repos = getRepositories();
    const record = reconstructStructuredRecruitmentFromDb(repos, recruitmentId);
    const recruitmentRow = repos.recruitments.findById(recruitmentId);
    const documentId = record?.documentId || recruitmentRow?.document_id || null;
    const document = documentId
      ? reconstructNormalizedDocumentFromDb(repos, documentId, recruitmentRow?.source_id)
      : null;
    if (!record || !recruitmentRow || !document) {
      return {
        outcome: 'NOT_FOUND',
        recruitmentId,
        documentId,
        neededFields: [],
        mergedFields: [],
        rejectedFields: [],
      };
    }
    return this.run({
      record: { ...record, id: recruitmentRow.id },
      document,
      correlationId: options.correlationId || crypto.randomUUID(),
      buffer: options.buffer,
      force: options.force,
      persistRecruitment: true,
    });
  }

  private async run(params: {
    record: StructuredRecruitmentRecord;
    document: NormalizedDocument;
    correlationId: string;
    buffer?: Buffer;
    force?: boolean;
    persistRecruitment: boolean;
  }): Promise<OcrFallbackResult> {
    const repos = getRepositories();
    const { record, document } = params;
    const base: OcrFallbackResult = {
      outcome: 'NOT_NEEDED',
      recruitmentId: record.id,
      documentId: document.id,
      neededFields: [],
      mergedFields: [],
      rejectedFields: [],
      record,
    };

    const targetFields = resolveOcrFallbackTargetFields();
    const needed = looksLikeNoticeDocument(record.fields)
      ? []
      : findFieldsNeedingOcrFallback(record.fields, targetFields, this.minConfidence);
    base.neededFields = needed as string[];
    if (needed.length === 0) return base;

    const previous = (record as StructuredRecruitmentRecord & { ocrFallback?: OcrFallbackAttemptMarker })
      .ocrFallback;
    if (
      !params.force &&
      previous &&
      previous.contentHash === (document.checksumSha256 || null) &&
      previous.provider === (this.provider?.providerName ?? previous.provider)
    ) {
      return { ...base, outcome: 'ALREADY_ATTEMPTED' };
    }

    if (!this.provider || !this.provider.isAvailable()) {
      return { ...base, outcome: 'OCR_UNAVAILABLE' };
    }

    const dbDoc = repos.documents.findById(document.id);
    const buffer =
      params.buffer ??
      loadPdfBufferFromDurableStorage({
        filePath: dbDoc?.file_path ?? undefined,
        sha256Hash: dbDoc?.sha256_hash ?? document.checksumSha256 ?? undefined,
      });
    if (!buffer) return { ...base, outcome: 'NO_PDF' };

    const storedPages = repos.documents.getPages(document.id);
    const pageNumbers = (storedPages.length
      ? storedPages.map((p) => p.page_number)
      : document.pages.map((p) => p.pageNumber)
    ).slice(0, Math.max(1, this.maxPages));

    let ocrPages: Array<{ pageNumber: number; text: string }> = [];
    try {
      const ocr = await this.provider.extractDocument(buffer, {
        documentId: document.id,
        checksum: document.checksumSha256,
        scannedPageNumbers: pageNumbers,
        timeoutMs: this.timeoutMs,
      });
      ocrPages = ocr.pages
        .filter((p) => (p.status === 'OCR_SUCCESS' || p.status === 'OCR_PARTIAL') && p.text.trim().length > 0)
        .map((p) => ({ pageNumber: p.page_number, text: p.text }));
    } catch (err) {
      logger.warn('OCR fallback re-extraction: OCR provider failed', {
        documentId: document.id,
        error: String(err),
      });
      this.markAttempt(repos, params, 'OCR_FAILED', []);
      return { ...base, outcome: 'OCR_FAILED' };
    }
    if (ocrPages.length === 0) {
      this.markAttempt(repos, params, 'NO_IMPROVEMENT', []);
      return { ...base, outcome: 'NO_IMPROVEMENT' };
    }

    // Candidate extraction over the OCR text of the SAME document id (never persisted on its own).
    const ocrDocument: NormalizedDocument = {
      ...document,
      pages: ocrPages.map(
        (p): NormalizedPage => ({
          documentId: document.id,
          pageNumber: p.pageNumber,
          extractedText: p.text,
          charCount: p.text.length,
          extractionMethod: 'OCR',
          isScanned: true,
        })
      ),
    };
    const { getExtractionService } = await import('../extraction/index.ts');
    const candidate = await getExtractionService().extractRecruitment(ocrDocument, params.correlationId, {
      persist: false,
      aiAssist: false,
    });

    // Pages as they will be stored: original text layer + appended OCR text (evidence must verify here).
    const textByPage = new Map<number, string>();
    for (const p of storedPages.length ? storedPages : []) textByPage.set(p.page_number, p.extracted_text);
    if (textByPage.size === 0) for (const p of document.pages) textByPage.set(p.pageNumber, p.extractedText);
    const augmentedPages = [...new Set([...textByPage.keys(), ...ocrPages.map((p) => p.pageNumber)])]
      .sort((a, b) => a - b)
      .map((pageNumber) => {
        const original = stripOcrFallbackText(textByPage.get(pageNumber) ?? '');
        const ocrText = ocrPages.find((p) => p.pageNumber === pageNumber)?.text;
        return {
          pageNumber,
          extractedText: ocrText ? `${original}\n\n${OCR_FALLBACK_PAGE_MARKER}\n${ocrText}` : original,
        };
      });

    const mergeResult = mergeOcrFallbackFields({
      base: record.fields,
      candidate: candidate.fields,
      targetFields: needed,
      validationPages: augmentedPages,
      minConfidence: this.minConfidence,
      provider: this.provider.providerName,
      modelVersion: this.provider.modelVersion,
    });

    if (mergeResult.merged.length === 0) {
      this.markAttempt(repos, params, 'NO_IMPROVEMENT', []);
      return { ...base, outcome: 'NO_IMPROVEMENT', rejectedFields: mergeResult.rejected };
    }

    const marker: OcrFallbackAttemptMarker = {
      attemptedAt: new Date().toISOString(),
      contentHash: document.checksumSha256 || null,
      provider: this.provider.providerName,
      modelVersion: this.provider.modelVersion,
      outcome: 'MERGED',
      mergedFields: mergeResult.merged.map((m) => m.field),
    };
    const improved: StructuredRecruitmentRecord & { ocrFallback?: OcrFallbackAttemptMarker } = {
      ...record,
      fields: mergeResult.fields,
      ocrFallback: marker,
    };

    // Page text swap + recruitment update commit as ONE transaction: a failure in between can no
    // longer leave the document with OCR text but the recruitment un-improved (or vice versa).
    runInSqliteTransaction(getDatabase(), () => {
      if (dbDoc) {
        const byNumber = new Map(storedPages.map((p) => [p.page_number, p]));
        repos.documents.replacePages(
          document.id,
          augmentedPages.map((p) => {
            const prev = byNumber.get(p.pageNumber);
            return {
              id: crypto.randomUUID(),
              document_id: document.id,
              page_number: p.pageNumber,
              char_count: p.extractedText.length,
              extracted_text: p.extractedText,
              extraction_method: prev?.extraction_method ?? 'DIRECT_TEXT',
              is_scanned: prev?.is_scanned ?? 0,
              quality_score: prev?.quality_score ?? null,
            };
          })
        );
      }
      if (params.persistRecruitment) {
        this.persistImprovedRecruitment(repos, improved, mergeResult.merged, params.correlationId);
      }
    });

    getAuditService().record({
      correlationId: params.correlationId,
      actor: 'OCR_FALLBACK_REEXTRACTION',
      action: 'OCR_FALLBACK_FIELDS_MERGED',
      entityType: 'RECRUITMENT',
      entityId: record.id,
      stage: 'STRUCTURED_EXTRACTION',
      status: 'SUCCESS',
      details: {
        documentId: document.id,
        mergedFields: mergeResult.merged.map((m) => m.field),
        rejectedFields: mergeResult.rejected,
        provider: this.provider.providerName,
        persistedRecruitment: params.persistRecruitment,
      },
    });

    return {
      ...base,
      outcome: 'MERGED',
      mergedFields: mergeResult.merged,
      rejectedFields: mergeResult.rejected,
      record: improved,
    };
  }

  /** Updates the EXISTING recruitment row in place (same id, same canonical identity key). */
  private persistImprovedRecruitment(
    repos: RepositoryContainer,
    record: StructuredRecruitmentRecord,
    merged: OcrFallbackMergedField[],
    correlationId: string
  ): void {
    const row = repos.recruitments.findById(record.id);
    if (!row) return;
    const f: StructuredRecruitmentData = record.fields;
    repos.recruitments.update(record.id, {
      raw_payload_json: JSON.stringify({ ...record, persisted: true }),
      // Only fill columns that were empty; notification_number (identity) is never rewritten by OCR.
      total_vacancies:
        row.total_vacancies ?? (typeof f.total_vacancies.value === 'number' ? f.total_vacancies.value : null),
      application_start_date: row.application_start_date ?? (f.application_start_date.value || null),
      application_end_date: row.application_end_date ?? (f.application_last_date.value || null),
    });
    for (const m of merged) {
      try {
        repos.extractionAudits.create({
          id: crypto.randomUUID(),
          document_id: record.documentId,
          recruitment_id: record.id,
          field: m.field,
          old_value: m.previousValue === null || m.previousValue === undefined ? null : JSON.stringify(m.previousValue),
          new_value: JSON.stringify(m.newValue),
          evidence_id: `${record.documentId}-p${m.pageNumber}-${m.field}-ocr-fallback`,
          validation_status: 'EXTRACTED',
          reason: `OCR fallback re-extraction (confidence ${m.confidence}); correlation ${correlationId}`,
          timestamp: new Date().toISOString(),
        });
      } catch (auditErr) {
        logger.warn('OCR fallback: optional extraction audit insert failed', { error: String(auditErr) });
      }
    }
  }

  private markAttempt(
    repos: RepositoryContainer,
    params: { record: StructuredRecruitmentRecord; document: NormalizedDocument; persistRecruitment: boolean },
    outcome: OcrFallbackOutcome,
    mergedFields: string[]
  ): void {
    const marker: OcrFallbackAttemptMarker = {
      attemptedAt: new Date().toISOString(),
      contentHash: params.document.checksumSha256 || null,
      provider: this.provider?.providerName ?? 'NONE',
      modelVersion: this.provider?.modelVersion ?? 'NONE',
      outcome,
      mergedFields,
    };
    (params.record as StructuredRecruitmentRecord & { ocrFallback?: OcrFallbackAttemptMarker }).ocrFallback = marker;
    if (!params.persistRecruitment) return;
    const row = repos.recruitments.findById(params.record.id);
    if (row) {
      repos.recruitments.update(params.record.id, {
        raw_payload_json: JSON.stringify({ ...params.record, ocrFallback: marker, persisted: true }),
      });
    }
  }
}

