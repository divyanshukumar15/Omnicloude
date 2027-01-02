/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  CriticalFailureCode,
  FieldVerificationItem,
  PublishingEvaluationTarget,
  VerificationSummary,
} from './types.ts';
import { DateValidator } from '../extraction/date-validator.ts';
import { EvidenceValidator } from '../extraction/evidence-validator.ts';
import type { ExtractedField, StructuredRecruitmentData } from '../extraction/types.ts';
import type { RepositoryContainer } from '../database/index.ts';
import { OFFICIAL_SOURCE_DOMAINS, isHostAllowedForSource } from '../ingestion/discovery/official-domains.ts';
import type { ListingEvidence } from './types.ts';

/** "Advt. No. 03/25", "03/2025", "०३/२०२५" -> "3/2025" (number without leading zeros / 4-digit year). */
export function normalizeAdvtNo(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const ascii = String(raw).replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
  const m = ascii.match(/(\d{1,4})\s*[\/\-]\s*(\d{2,4})(?!\d)/);
  if (!m) return null;
  const num = String(Number(m[1]));
  const yr = m[2].length === 2 ? `20${m[2]}` : m[2].length === 4 ? m[2] : null;
  return yr ? `${num}/${yr}` : null;
}

function advtAppearsInText(listingAdvt: string, pages: Array<{ extractedText: string }>): boolean {
  const target = normalizeAdvtNo(listingAdvt);
  if (!target) return false;
  for (const p of pages) {
    const text = String(p.extractedText || '').replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
    for (const m of text.matchAll(/(\d{1,4})\s*[\/\-]\s*(\d{2,4})(?!\d)/g)) {
      if (normalizeAdvtNo(m[0]) === target) return true;
    }
  }
  return false;
}

/**
 * Detects OCR lookalike drift in alphanumeric advertisement numbers (e.g. "WI/2026" vs "W1/2026"
 * or "O3/2026" vs "03/2026") without mutating the official PDF value shown to users.
 */
export function isOcrLookalikeAdvtMismatch(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  const compact = (v: string | null | undefined) =>
    String(v || '')
      .replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)))
      .toUpperCase()
      .replace(/^(?:ADVT\.?|NO\.?|NOTIFICATION|विज्ञापन|सं\.?|संख्या|\s)+/g, '')
      .replace(/[^A-Z0-9]/g, '');
  const fold = (s: string) => s.replace(/[IL]/g, '1').replace(/O/g, '0');
  const ca = compact(a);
  const cb = compact(b);
  if (!ca || !cb || ca === cb) return false;
  return fold(ca) === fold(cb);
}

export interface GateRuleCheckContext {
  target: PublishingEvaluationTarget;
  fields: StructuredRecruitmentData;
  documentId: string;
  sourceId: string;
  pages: Array<{ pageNumber: number; extractedText: string }>;
  repos?: RepositoryContainer;
  listing?: ListingEvidence | null;
}

export class GateRules {
  /**
   * Evaluates all 15 Critical Gate Conditions deterministically.
   */
  public static evaluateAll(context: GateRuleCheckContext): {
    criticalFailures: CriticalFailureCode[];
    reasons: string[];
    warnings: string[];
    summary: VerificationSummary;
  } {
    const criticalFailures: CriticalFailureCode[] = [];
    const reasons: string[] = [];
    const warnings: string[] = [];

    const summary: VerificationSummary = {
      officialSourceIdentified: false,
      officialDocumentDownloaded: false,
      pdfValidationPassed: false,
      documentProvenanceStored: false,
      requiredFieldsExtracted: false,
      criticalEvidenceVerified: false,
      datesValid: false,
      noFieldConflicts: false,
      noUnresolvedDuplicates: false,
      noCorrigendumConflicts: false,
      recruitmentIdentityVerified: false,
      officialNotificationUrlPresent: false,
      officialApplicationUrlResolved: false,
      noHallucinationsPresent: false,
      sourceChecksumRecorded: false,
      urlProvenance: {},
      fieldsSummary: {},
    };

    // 1. Official Source Check
    this.checkOfficialSource(context, criticalFailures, reasons, summary);

    // 2. Official Document Downloaded & Validated
    this.checkDocumentDownloadAndPdf(context, criticalFailures, reasons, summary);

    // 3. Document Provenance & Checksum
    this.checkProvenanceAndChecksum(context, criticalFailures, reasons, summary);

    // 4. Critical Fields & Evidence
    this.checkCriticalFieldsAndEvidence(context, criticalFailures, reasons, warnings, summary);

    // 5. Date Validation
    this.checkDates(context, criticalFailures, reasons, summary);

    // 6. Field Conflicts & Relationships
    this.checkFieldConflicts(context, criticalFailures, reasons, summary);

    // 7. Deduplication State
    this.checkDeduplicationState(context, criticalFailures, reasons, summary);

    // 8. Corrigendum Conflicts
    this.checkCorrigendumConflicts(context, criticalFailures, reasons, summary);

    // 9. Hallucination Check
    this.checkHallucinations(context, criticalFailures, reasons, summary);

    // 10. Listing row vs PDF cross-check (advertisement number / application last date)
    this.checkListingPdfConsistency(context, criticalFailures, reasons, warnings);

    return {
      criticalFailures,
      reasons,
      warnings,
      summary,
    };
  }

  /**
   * Condition 1: Official Source Identified & Active
   */
  private static checkOfficialSource(
    ctx: GateRuleCheckContext,
    failures: CriticalFailureCode[],
    reasons: string[],
    summary: VerificationSummary
  ): void {
    if (!ctx.sourceId || ctx.sourceId.trim().length === 0) {
      failures.push('OFFICIAL_SOURCE_NOT_IDENTIFIED');
      reasons.push('Official source identifier is missing from recruitment');
      summary.officialSourceIdentified = false;
      return;
    }

    if (ctx.repos) {
      const source = ctx.repos.sources.findById(ctx.sourceId);
      if (!source) {
        // Not in the DB yet: accept only ids defined in the code registry (no prefix-based fallback).
        if (!OFFICIAL_SOURCE_DOMAINS[ctx.sourceId]) {
          failures.push('OFFICIAL_SOURCE_NOT_IDENTIFIED');
          reasons.push(`Official source '${ctx.sourceId}' is not registered in source registry`);
          summary.officialSourceIdentified = false;
          return;
        }
      } else if (source.is_active === 0) {
        failures.push('OFFICIAL_SOURCE_INACTIVE');
        reasons.push(`Official source '${ctx.sourceId}' is currently inactive or suspended`);
        summary.officialSourceIdentified = false;
        return;
      }
    }

    summary.officialSourceIdentified = true;
  }

  /**
   * Condition 2: Official Document Successfully Downloaded & PDF Validated
   */
  private static checkDocumentDownloadAndPdf(
    ctx: GateRuleCheckContext,
    failures: CriticalFailureCode[],
    reasons: string[],
    summary: VerificationSummary
  ): void {
    let docRecord = ctx.target.document ? {
      validation_status: ctx.target.document.extractionStatus === 'FAILED' ? 'FAILED' : 'VALID',
      file_size: ctx.target.document.fileSize,
      file_path: ctx.target.document.sourceUrl,
      mime_type: 'application/pdf',
    } : null;

    if (!docRecord && ctx.repos && ctx.documentId) {
      const dbDoc = ctx.repos.documents.findById(ctx.documentId);
      if (dbDoc) {
        docRecord = {
          validation_status: dbDoc.validation_status,
          file_size: dbDoc.file_size || 0,
          file_path: dbDoc.file_path || '',
          mime_type: dbDoc.mime_type || 'application/pdf',
        };
      }
    }

    if (!docRecord) {
      // Check if document exists in in-memory target
      if (ctx.documentId && ctx.pages && ctx.pages.length > 0) {
        summary.officialDocumentDownloaded = true;
        summary.pdfValidationPassed = true;
        return;
      }
      failures.push('DOCUMENT_NOT_DOWNLOADED');
      reasons.push(`Official recruitment document (${ctx.documentId || 'unspecified'}) has not been downloaded`);
      summary.officialDocumentDownloaded = false;
      summary.pdfValidationPassed = false;
      return;
    }

    if (docRecord.file_size <= 0) {
      failures.push('DOCUMENT_NOT_DOWNLOADED');
      reasons.push(`Downloaded recruitment PDF is empty (0 bytes)`);
      summary.officialDocumentDownloaded = false;
    } else {
      summary.officialDocumentDownloaded = true;
    }

    if (docRecord.validation_status !== 'VALID') {
      failures.push('DOCUMENT_PDF_VALIDATION_FAILED');
      reasons.push(`Recruitment document failed PDF structure/signature validation (status: ${docRecord.validation_status})`);
      summary.pdfValidationPassed = false;
    } else {
      summary.pdfValidationPassed = true;
    }
  }

  /**
   * Condition 3: Document Provenance Stored & Checksum Recorded
   */
  private static checkProvenanceAndChecksum(
    ctx: GateRuleCheckContext,
    failures: CriticalFailureCode[],
    reasons: string[],
    summary: VerificationSummary
  ): void {
    let sourceUrl = ctx.target.document?.sourceUrl || ctx.fields.official_notification_url.value || '';
    let checksum = ctx.target.document?.checksumSha256 || '';

    if ((!sourceUrl || !checksum) && ctx.repos && ctx.documentId) {
      const dbDoc = ctx.repos.documents.findById(ctx.documentId);
      if (dbDoc) {
        sourceUrl = sourceUrl || dbDoc.source_url || dbDoc.canonical_url || '';
        checksum = checksum || dbDoc.sha256_hash || '';
      }
    }

    if (!sourceUrl || sourceUrl.trim().length === 0) {
      failures.push('DOCUMENT_PROVENANCE_MISSING');
      reasons.push('Source document provenance URL is missing');
      summary.documentProvenanceStored = false;
    } else {
      summary.documentProvenanceStored = true;
    }

    // Strict host allowlist: the document URL and its final (post-redirect) URL must both be on the
    // allowlist of THIS source (exact hosts + path prefixes from the registry).
    if (sourceUrl && ctx.sourceId && OFFICIAL_SOURCE_DOMAINS[ctx.sourceId]) {
      const urls = new Set<string>([sourceUrl]);
      const canonical = ctx.target.document?.canonicalUrl;
      if (canonical) urls.add(canonical);
      if (ctx.repos && ctx.documentId) {
        const dbDoc = ctx.repos.documents.findById(ctx.documentId);
        if (dbDoc?.source_url) urls.add(dbDoc.source_url);
        if (dbDoc?.canonical_url) urls.add(dbDoc.canonical_url);
      }
      const rejected = [...urls].filter((u) => !isHostAllowedForSource(u, ctx.sourceId));
      if (rejected.length > 0) {
        failures.push('DOCUMENT_HOST_NOT_ALLOWED');
        reasons.push(
          `Document host not on the allowlist of ${ctx.sourceId}: ${rejected
            .map((u) => {
              try {
                return new URL(u).hostname;
              } catch {
                return u;
              }
            })
            .join(', ')}`
        );
        summary.documentProvenanceStored = false;
      }
    }

    // SHA-256 checksum: must be non-empty, typically 64 hex characters
    if (!checksum || checksum.trim().length < 16) {
      failures.push('SOURCE_CHECKSUM_MISSING');
      reasons.push('Source document SHA-256 cryptographic checksum is missing');
      summary.sourceChecksumRecorded = false;
    } else {
      summary.sourceChecksumRecorded = true;
    }
  }

  /**
   * Condition 4: Required Critical Fields Extracted & Validated with Page-Level Evidence
   */
  private static checkCriticalFieldsAndEvidence(
    ctx: GateRuleCheckContext,
    failures: CriticalFailureCode[],
    reasons: string[],
    warnings: string[],
    summary: VerificationSummary
  ): void {
    const f = ctx.fields;

    // District / civil-court notices sometimes omit an explicit header organization name.
    // Restrict source-name fallback strictly to district/court sources (or explicit opt-in)
    // and never fabricate VERIFIED document evidence for central/state commission recruitments.
    const orgVal = String(f.organization?.value ?? '').trim();
    const isDistrictOrCourtSource = /-dist-|-dcourt-/i.test(String(ctx.sourceId || ''));
    const allowSourceOrgFallback =
      isDistrictOrCourtSource || process.env.ALLOW_SOURCE_ORG_FALLBACK === 'true';
    if (!orgVal && allowSourceOrgFallback && ctx.repos && ctx.sourceId) {
      const src = ctx.repos.sources.findById(ctx.sourceId);
      if (src?.name) {
        (f as any).organization = {
          ...(f.organization || {}),
          value: src.name,
          state: 'EXTRACTED',
          confidence: 0.7,
          validationNotes: 'Derived from registered district/court source because notice omitted explicit organization header',
          derivedFromSource: true,
        };
        warnings.push('ORGANIZATION_DERIVED_FROM_SOURCE');
      }
    }

    // Light gate for notice-type documents (answer key, admit card, result, schedule, advisory).
    // These never carry vacancies/age/qualification, so those fields become NOT_APPLICABLE with a
    // reason. Organization, a grounded title and the official PDF URL are still mandatory.
    const isMissing = (x: any) => !x || x.state === 'MISSING' || x.value === null || x.value === undefined || x.value === '';
    const titleText = String(f.recruitment_title?.value || '');
    const noticeRe = /answer\s*key|admit\s*card|e-?admit|result|marks|cut-?off|schedule|advisory|notice|corrigendum|addendum|interview|document\s*verification|exam(?:ination)?\s*date|merit\s*list|select(?:ion)?\s*list|short\s*list|provisional\s*list|wait\s*list|counsel(?:l)?ing|empanelled|सूचना|परिणाम|उत्तर\s*कुंजी|प्रवेश\s*पत्र|परीक्षा\s*तिथि|साक्षात्कार|शुद्धि|मेधा\s*सूची|चयन\s*सूची|प्रतीक्षा\s*सूची|औपबंधिक|काउंसलिंग|अभ्यर्थियों\s*की\s*सूची/i;
    const strongNoticeRe = /corrigendum|addendum|answer\s*key|admit\s*card|e-?admit|merit\s*list|provisional\s*list|result\b|शुद्धि\s*पत्र|उत्तर\s*कुंजी|प्रवेश\s*पत्र|मेधा\s*सूची|अंतिम\s*मेधा|औपबंधिक\s*मेधा/i;
    const looksLikeNotice =
      (process.env.GATE_NOTICE_LIGHT || 'on') !== 'off' &&
      !isMissing(f.recruitment_title) &&
      (strongNoticeRe.test(titleText) ||
        (noticeRe.test(titleText) &&
          isMissing(f.total_vacancies) &&
          isMissing(f.age_min) &&
          isMissing(f.age_max)));
    if (looksLikeNotice) {
      const reason = 'Notice-type document (not a full recruitment advertisement); field not present by design';
      for (const k of ['advertisement_number', 'total_vacancies', 'application_start_date', 'application_last_date', 'educational_qualification', 'selection_process', 'age_min', 'age_max'] as const) {
        if (isMissing((f as any)[k])) {
          (f as any)[k] = { value: null, state: 'NOT_APPLICABLE', confidence: 0, evidence: null, notApplicableReason: reason };
        }
      }
      warnings.push('LIGHT_GATE_NOTICE_DOCUMENT');
    }

    // Light gate for genuine walk-in interview notices: these often specify vacancies and an
    // interview date but omit online-application-only fields (start date, last date, age range,
    // advt number, selection process). Organization, title, official PDF URL, freshness and
    // evidence/hallucination checks remain strictly mandatory.
    const looksLikeWalkIn =
      !looksLikeNotice &&
      (process.env.GATE_WALKIN_LIGHT || 'on') !== 'off' &&
      !isMissing(f.recruitment_title) &&
      /walk[\s\-]*in|साक्षात्कार/i.test(titleText);
    if (looksLikeWalkIn) {
      const reason = 'Walk-in interview notice; online-application field not present by design';
      for (const k of ['advertisement_number', 'application_start_date', 'application_last_date', 'selection_process', 'age_min', 'age_max'] as const) {
        if (isMissing((f as any)[k])) {
          (f as any)[k] = { value: null, state: 'NOT_APPLICABLE', confidence: 0, evidence: null, notApplicableReason: reason };
        }
      }
      warnings.push('LIGHT_GATE_WALKIN_DOCUMENT');
    }

    // Freshness: never publish an advertisement whose last date has passed, or a notice tied to an old year.
    // GATE_FRESHNESS=off disables the wall-clock checks (the test runner sets it so fixed-date fixtures
    // do not start failing as the calendar moves on); GATE_REFERENCE_DATE=YYYY-MM-DD pins "today".
    const freshnessEnabled = (process.env.GATE_FRESHNESS || 'on').toLowerCase() !== 'off';
    const pinnedToday = String(process.env.GATE_REFERENCE_DATE || '').trim();
    const todayIst = /^\d{4}-\d{2}-\d{2}$/.test(pinnedToday)
      ? pinnedToday
      : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const lastDate = String((f as any).application_last_date?.value || '');
    if (freshnessEnabled && /^\d{4}-\d{2}-\d{2}$/.test(lastDate) && lastDate < todayIst) {
      failures.push('APPLICATION_LAST_DATE_EXPIRED' as CriticalFailureCode);
      reasons.push(`EXPIRED: application last date ${lastDate} is before ${todayIst}`);
    }
    if (looksLikeWalkIn && freshnessEnabled) {
      const walkInMonths: Record<string, string> = {
        jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
        jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
      };
      const walkInDates: string[] = [];
      const examDateVal = String((f as any).exam_date?.value || '').trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(examDateVal)) {
        walkInDates.push(examDateVal);
      }
      const walkInText = (ctx.pages || []).map((pg) => pg.extractedText || '').join(' ').replace(/\s+/g, ' ');
      const kwRe = /date\s+of\s+(?:walk[\s-]*in|interview)|(?:interview|walk[\s-]*in)[^.;]{0,60}?(?:has\s+been\s+|is\s+|will\s+be\s+)?(?:fixed|scheduled|held|conducted)\s+on|walk[\s-]*in[\s-]*interview\s+on/gi;
      const dRe = /(\d{1,2})(?:st|nd|rd|th)?[.\-\/ ](\d{1,2}|jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)[.\-\/, ]+(20\d\d)/gi;
      for (const m of walkInText.matchAll(kwRe)) {
        const win = walkInText.slice(m.index ?? 0, (m.index ?? 0) + 160);
        for (const dm of win.matchAll(dRe)) {
          const dd = dm[1].padStart(2, '0');
          const mm = /^\d+$/.test(dm[2]) ? dm[2].padStart(2, '0') : walkInMonths[dm[2].slice(0, 3).toLowerCase()];
          if (!mm || Number(dd) < 1 || Number(dd) > 31 || Number(mm) < 1 || Number(mm) > 12) continue;
          walkInDates.push(`${dm[3]}-${mm}-${dd}`);
        }
      }
      if (walkInDates.length > 0) {
        const latestWalkIn = walkInDates.sort()[walkInDates.length - 1];
        if (latestWalkIn < todayIst) {
          failures.push('APPLICATION_LAST_DATE_EXPIRED' as CriticalFailureCode);
          reasons.push(`EXPIRED_WALKIN: walk-in interview date ${latestWalkIn} is before ${todayIst}`);
        }
      }
    }
    if (looksLikeNotice && freshnessEnabled) {
      const yr = Number(todayIst.slice(0, 4));
      const blob = `${titleText} ${String((f as any).advertisement_number?.value || '')}`;
      const years = (blob.match(/20\d\d/g) || []).map(Number);
      if (years.length && Math.max(...years) <= yr - 2) {
        failures.push('RECRUITMENT_TITLE_MISSING' as CriticalFailureCode);
        reasons.push(`STALE_NOTICE: notice refers to year ${Math.max(...years)}`);
      }
      // Notice date: latest dd.mm.yyyy / dd-mm-yyyy / dd/mm/yyyy in the PDF text or URL. Older than
      // NOTICE_MAX_AGE_DAYS (default 21) means the news has passed, so do not publish.
      const maxAge = Number(process.env.NOTICE_MAX_AGE_DAYS || 21);
      const text = `${(ctx.pages || []).map((pg) => pg.extractedText || '').join(' ')} ${String(f.official_notification_url?.value || '')}`;
      let latest = '';
      for (const m of text.matchAll(/\b(\d{1,2})[.\-\/](\d{1,2})[.\-\/](20\d\d)\b/g)) {
        const d = Number(m[1]), mo = Number(m[2]);
        if (d < 1 || d > 31 || mo < 1 || mo > 12) continue;
        const iso = `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (iso <= todayIst && iso > latest) latest = iso;
      }
      for (const m of text.matchAll(/_(\d{2})(\d{2})(20\d\d)\b/g)) {
        const iso = `${m[3]}-${m[2]}-${m[1]}`;
        if (iso <= todayIst && iso > latest) latest = iso;
      }
      if (latest) {
        const ageDays = (Date.parse(todayIst) - Date.parse(latest)) / 86400000;
        if (ageDays > maxAge) {
          failures.push('RECRUITMENT_TITLE_MISSING' as CriticalFailureCode);
          reasons.push(`STALE_NOTICE: latest date in notice is ${latest} (${Math.round(ageDays)} days old)`);
        }
      }
    }

    // Define critical fields to evaluate
    const criticalFieldsConfig: Array<{
      key: keyof StructuredRecruitmentData;
      missingCode: CriticalFailureCode;
      label: string;
      allowNotApplicable: boolean;
      requireEvidence: boolean;
    }> = [
      { key: 'organization', missingCode: 'ORGANIZATION_MISSING', label: 'Organization', allowNotApplicable: false, requireEvidence: true },
      { key: 'recruitment_title', missingCode: 'RECRUITMENT_TITLE_MISSING', label: 'Recruitment Title', allowNotApplicable: false, requireEvidence: true },
      { key: 'advertisement_number', missingCode: 'ADVERTISEMENT_NUMBER_MISSING', label: 'Advertisement Number', allowNotApplicable: true, requireEvidence: true },
      { key: 'total_vacancies', missingCode: 'TOTAL_VACANCIES_MISSING', label: 'Total Vacancies', allowNotApplicable: true, requireEvidence: true },
      { key: 'application_start_date', missingCode: 'APPLICATION_START_DATE_MISSING', label: 'Application Start Date', allowNotApplicable: true, requireEvidence: true },
      { key: 'application_last_date', missingCode: 'APPLICATION_LAST_DATE_MISSING', label: 'Application Last Date', allowNotApplicable: true, requireEvidence: true },
      { key: 'educational_qualification', missingCode: 'EDUCATIONAL_QUALIFICATION_MISSING', label: 'Educational Qualification', allowNotApplicable: true, requireEvidence: true },
      { key: 'selection_process', missingCode: 'SELECTION_PROCESS_MISSING', label: 'Selection Process', allowNotApplicable: true, requireEvidence: true },
      { key: 'official_notification_url', missingCode: 'OFFICIAL_NOTIFICATION_URL_MISSING', label: 'Official Notification URL', allowNotApplicable: false, requireEvidence: true },
    ];

    const allowedMetadataUrls = this.resolveAllowedMetadataUrls(ctx);

    let allRequiredPresent = true;
    let allEvidenceValid = true;

    for (const cfg of criticalFieldsConfig) {
      const field = f[cfg.key] as ExtractedField<unknown>;
      const item: FieldVerificationItem = {
        state: field?.state || 'MISSING',
        hasEvidence: Boolean(field?.evidence),
        verifiedInDocument: Boolean(field?.evidence?.verified_in_document || field?.evidence?.verifiedInDocument),
        pageNumber: field?.evidence?.page_number,
        snippet: field?.evidence?.evidence_text || field?.evidence?.snippet,
        notApplicableReason: field?.notApplicableReason,
        notes: field?.validationNotes,
      };

      if (cfg.key === 'organization' && (field as any)?.derivedFromSource && allowSourceOrgFallback) {
        item.state = 'EXTRACTED';
        item.verifiedInDocument = false;
        item.notes =
          item.notes ||
          'Derived from registered district/court source because notice omitted explicit organization header';
        summary.fieldsSummary[cfg.key] = item;
        continue;
      }

      // Case 1: Field explicitly marked NOT_APPLICABLE
      if (field?.state === 'NOT_APPLICABLE') {
        if (!cfg.allowNotApplicable) {
          failures.push(cfg.missingCode);
          reasons.push(`${cfg.label} is mandatory for government recruitment and cannot be NOT_APPLICABLE`);
          allRequiredPresent = false;
        } else if (!field.notApplicableReason || field.notApplicableReason.trim().length < 3) {
          failures.push('NOT_APPLICABLE_WITHOUT_REASON');
          reasons.push(`Field '${cfg.label}' was marked NOT_APPLICABLE but lacks a verified mandatory justification reason`);
          allRequiredPresent = false;
        } else {
          // Properly evidenced NOT_APPLICABLE state is allowed!
          item.state = 'NOT_APPLICABLE';
        }
        summary.fieldsSummary[cfg.key] = item;
        continue;
      }

      // Case 2: Field is MISSING or has null value (MISSING != VERIFIED)
      if (!field || field.state === 'MISSING' || field.value === null || field.value === undefined || field.value === '') {
        failures.push(cfg.missingCode);
        reasons.push(`Critical field '${cfg.label}' is missing or unverified (MISSING != VERIFIED)`);
        allRequiredPresent = false;
        summary.fieldsSummary[cfg.key] = item;
        continue;
      }

      // Case 3: Field is present, verify evidence
      if (cfg.requireEvidence) {
        if (EvidenceValidator.isUrlField(cfg.key)) {
          const urlCheck = EvidenceValidator.validateUrlEvidence(
            cfg.key,
            field,
            ctx.pages,
            ctx.documentId || undefined,
            allowedMetadataUrls
          );
          if (!summary.urlProvenance) {
            summary.urlProvenance = {};
          }
          summary.urlProvenance[cfg.key] = urlCheck.provenanceTier;
          item.urlProvenanceTier = urlCheck.provenanceTier;
          item.provenanceType =
            urlCheck.provenanceTier === 'TRUSTED_METADATA'
              ? 'DOCUMENT_METADATA'
              : urlCheck.provenanceTier === 'PDF_GROUNDED'
                ? 'PAGE_EVIDENCE'
                : undefined;
          item.verifiedInDocument = urlCheck.provenanceTier === 'PDF_GROUNDED';
          item.metadataVerified = urlCheck.provenanceTier === 'TRUSTED_METADATA';

          if (!urlCheck.verified) {
            const reason = urlCheck.failureReason || 'URL_PROVENANCE_UNVERIFIED';
            if (reason.includes('CROSS_RECRUITMENT_CONTAMINATION')) {
              failures.push('EVIDENCE_FOREIGN_DOCUMENT_LINKED');
            } else if (!field.evidence) {
              failures.push('CRITICAL_EVIDENCE_MISSING');
            } else {
              failures.push('EVIDENCE_SNIPPET_UNVERIFIED');
            }
            reasons.push(`URL evidence for '${cfg.label}' failed verification (${reason})`);
            allEvidenceValid = false;
          }
        } else if (!field.evidence) {
          failures.push('CRITICAL_EVIDENCE_MISSING');
          reasons.push(`Critical field '${cfg.label}' has a value but no page-level evidence snippet is attached`);
          allEvidenceValid = false;
        } else {
          const evDocId = field.evidence.document_id || field.evidence.documentId;
          // Cross-document contamination check
          if (ctx.documentId && evDocId && evDocId !== ctx.documentId) {
            failures.push('EVIDENCE_FOREIGN_DOCUMENT_LINKED');
            reasons.push(
              `Evidence for '${cfg.label}' references foreign document (${evDocId}) instead of official document (${ctx.documentId})`
            );
            allEvidenceValid = false;
          }

          // Verify snippet against document pages if pages are available
          if (ctx.pages && ctx.pages.length > 0) {
            const check = EvidenceValidator.verifySnippetOnPage(field.evidence, ctx.pages);
            if (!check.verified) {
              failures.push('EVIDENCE_SNIPPET_UNVERIFIED');
              reasons.push(
                `Evidence snippet for '${cfg.label}' could not be verified on page ${field.evidence.page_number} (${check.failureReason})`
              );
              allEvidenceValid = false;
              item.verifiedInDocument = false;
            } else {
              item.verifiedInDocument = true;
            }
          }
        }
      }

      summary.fieldsSummary[cfg.key] = item;
    }

    // Special Check: Age Information (either age_min, age_max, or age_relaxation or explicit NOT_APPLICABLE)
    const hasAgeMin = f.age_min.value !== null && f.age_min.state !== 'MISSING';
    const hasAgeMax = f.age_max.value !== null && f.age_max.state !== 'MISSING';
    const ageMinNA = f.age_min.state === 'NOT_APPLICABLE';
    const ageMaxNA = f.age_max.state === 'NOT_APPLICABLE';

    if (!hasAgeMin && !hasAgeMax && !ageMinNA && !ageMaxNA) {
      failures.push('AGE_INFORMATION_MISSING');
      reasons.push('Neither minimum age nor maximum age information is extracted (or marked NOT_APPLICABLE with reason)');
      allRequiredPresent = false;
    } else if ((ageMinNA && !f.age_min.notApplicableReason) || (ageMaxNA && !f.age_max.notApplicableReason)) {
      failures.push('NOT_APPLICABLE_WITHOUT_REASON');
      reasons.push('Age information was marked NOT_APPLICABLE without required justification reason');
      allRequiredPresent = false;
    }

    // Populate fieldsSummary for age fields
    summary.fieldsSummary.age_min = {
      state: f.age_min.state,
      hasEvidence: Boolean(f.age_min.evidence),
      verifiedInDocument: Boolean(f.age_min.evidence?.verified_in_document || f.age_min.evidence?.verifiedInDocument),
      pageNumber: f.age_min.evidence?.page_number,
      snippet: f.age_min.evidence?.evidence_text || f.age_min.evidence?.snippet,
      notApplicableReason: f.age_min.notApplicableReason,
      notes: f.age_min.validationNotes,
    };
    summary.fieldsSummary.age_max = {
      state: f.age_max.state,
      hasEvidence: Boolean(f.age_max.evidence),
      verifiedInDocument: Boolean(f.age_max.evidence?.verified_in_document || f.age_max.evidence?.verifiedInDocument),
      pageNumber: f.age_max.evidence?.page_number,
      snippet: f.age_max.evidence?.evidence_text || f.age_max.evidence?.snippet,
      notApplicableReason: f.age_max.notApplicableReason,
      notes: f.age_max.validationNotes,
    };

    // Special Check: Official Application URL & Official Source URL provenance
    const appUrlField = f.official_application_url;
    const appUrlItem: FieldVerificationItem = {
      state: appUrlField.state,
      hasEvidence: Boolean(appUrlField.evidence),
      verifiedInDocument: Boolean(appUrlField.evidence?.verified_in_document || appUrlField.evidence?.verifiedInDocument),
      pageNumber: appUrlField.evidence?.page_number,
      snippet: appUrlField.evidence?.evidence_text || appUrlField.evidence?.snippet,
      notApplicableReason: appUrlField.notApplicableReason,
      notes: appUrlField.validationNotes,
    };

    if (appUrlField.state === 'NOT_APPLICABLE') {
      if (!appUrlField.notApplicableReason || appUrlField.notApplicableReason.trim().length < 3) {
        failures.push('NOT_APPLICABLE_WITHOUT_REASON');
        reasons.push('Official application URL was marked NOT_APPLICABLE without a stated reason (e.g., offline submission)');
      }
      summary.officialApplicationUrlResolved = true;
    } else if (appUrlField.value && appUrlField.value.trim().length > 0) {
      const appCheck = EvidenceValidator.validateUrlEvidence(
        'official_application_url',
        appUrlField,
        ctx.pages,
        ctx.documentId || undefined,
        allowedMetadataUrls
      );
      if (!summary.urlProvenance) summary.urlProvenance = {};
      summary.urlProvenance.official_application_url = appCheck.provenanceTier;
      appUrlItem.urlProvenanceTier = appCheck.provenanceTier;
      appUrlItem.provenanceType = appCheck.provenanceTier === 'PDF_GROUNDED' ? 'PAGE_EVIDENCE' : undefined;
      appUrlItem.verifiedInDocument = appCheck.provenanceTier === 'PDF_GROUNDED';
      appUrlItem.metadataVerified = false;
      summary.officialApplicationUrlResolved = appCheck.verified;
      if (!appCheck.verified) {
        if (appCheck.failureReason?.includes('CROSS_RECRUITMENT_CONTAMINATION')) {
          failures.push('EVIDENCE_FOREIGN_DOCUMENT_LINKED');
        } else {
          failures.push('EVIDENCE_SNIPPET_UNVERIFIED');
        }
        reasons.push(
          `Official application URL could not be verified in document (${appCheck.failureReason})`
        );
        allEvidenceValid = false;
      }
    } else {
      // If missing and recruitment type is direct/online, warn or block
      if (f.recruitment_type.value === 'DIRECT') {
        warnings.push('Official application URL is not specified for a direct recruitment');
      }
      summary.officialApplicationUrlResolved = false;
    }
    summary.fieldsSummary.official_application_url = appUrlItem;

    if (f.official_source_url && f.official_source_url.value && f.official_source_url.state !== 'MISSING') {
      const srcUrlCheck = EvidenceValidator.validateUrlEvidence(
        'official_source_url',
        f.official_source_url,
        ctx.pages,
        ctx.documentId || undefined,
        allowedMetadataUrls
      );
      if (!summary.urlProvenance) summary.urlProvenance = {};
      summary.urlProvenance.official_source_url = srcUrlCheck.provenanceTier;
      summary.fieldsSummary.official_source_url = {
        state: f.official_source_url.state,
        hasEvidence: Boolean(f.official_source_url.evidence),
        verifiedInDocument: srcUrlCheck.provenanceTier === 'PDF_GROUNDED',
        provenanceType:
          srcUrlCheck.provenanceTier === 'TRUSTED_METADATA'
            ? 'DOCUMENT_METADATA'
            : srcUrlCheck.provenanceTier === 'PDF_GROUNDED'
              ? 'PAGE_EVIDENCE'
              : undefined,
        metadataVerified: srcUrlCheck.provenanceTier === 'TRUSTED_METADATA',
        urlProvenanceTier: srcUrlCheck.provenanceTier,
        pageNumber: f.official_source_url.evidence?.page_number,
        snippet: f.official_source_url.evidence?.evidence_text || f.official_source_url.evidence?.snippet,
        notes: f.official_source_url.validationNotes,
      };
      if (!srcUrlCheck.verified) {
        if (srcUrlCheck.failureReason?.includes('CROSS_RECRUITMENT_CONTAMINATION')) {
          failures.push('EVIDENCE_FOREIGN_DOCUMENT_LINKED');
        } else {
          failures.push('EVIDENCE_SNIPPET_UNVERIFIED');
        }
        reasons.push(`Official source URL failed provenance verification (${srcUrlCheck.failureReason})`);
        allEvidenceValid = false;
      }
    }

    // Check Recruitment Identity (Organization + Title + Advertisement Number)
    const orgOk = f.organization.value && f.organization.state !== 'MISSING';
    const titleOk = f.recruitment_title.value && f.recruitment_title.state !== 'MISSING';
    const advtOk = (f.advertisement_number.value && f.advertisement_number.state !== 'MISSING') ||
                   (f.advertisement_number.state === 'NOT_APPLICABLE' && f.advertisement_number.notApplicableReason);

    summary.recruitmentIdentityVerified = Boolean(orgOk && titleOk && advtOk);
    summary.officialNotificationUrlPresent = Boolean(
      f.official_notification_url.value &&
      f.official_notification_url.state !== 'MISSING' &&
      summary.urlProvenance?.official_notification_url !== 'UNVERIFIED'
    );
    summary.requiredFieldsExtracted = allRequiredPresent;
    summary.criticalEvidenceVerified = allEvidenceValid;
  }

  private static resolveAllowedMetadataUrls(ctx: GateRuleCheckContext): string[] {
    const urls = new Set<string>();
    if (ctx.target.document?.canonicalUrl) urls.add(ctx.target.document.canonicalUrl);
    if (ctx.target.document?.sourceUrl) urls.add(ctx.target.document.sourceUrl);
    if (ctx.repos && ctx.documentId) {
      const dbDoc = ctx.repos.documents.findById(ctx.documentId);
      if (dbDoc?.canonical_url) urls.add(dbDoc.canonical_url);
      if (dbDoc?.source_url) urls.add(dbDoc.source_url);
    }
    return Array.from(urls);
  }

  /**
   * Condition 5: Strict Calendar Date & Sequence Validation
   */
  private static checkDates(
    ctx: GateRuleCheckContext,
    failures: CriticalFailureCode[],
    reasons: string[],
    summary: VerificationSummary
  ): void {
    const f = ctx.fields;
    let datesValid = true;

    const dateKeys: Array<keyof StructuredRecruitmentData> = [
      'application_start_date',
      'application_last_date',
      'correction_last_date',
      'exam_date',
      'admit_card_date',
      'result_date',
    ];

    for (const key of dateKeys) {
      const dateField = f[key] as ExtractedField<string>;
      if (dateField.value && dateField.state !== 'MISSING' && dateField.state !== 'NOT_APPLICABLE') {
        if (!DateValidator.isValidCalendarDate(dateField.value)) {
          failures.push('INVALID_CALENDAR_DATE');
          reasons.push(`Field '${key}' has an impossible or invalid calendar date: '${dateField.value}'`);
          datesValid = false;
        }
      }
    }

    // Sequence Check: Start Date <= Last Date
    const startDate = f.application_start_date.value;
    const lastDate = f.application_last_date.value;

    if (startDate && lastDate && f.application_start_date.state !== 'NOT_APPLICABLE' && f.application_last_date.state !== 'NOT_APPLICABLE') {
      const seq = DateValidator.validateDateSequence(startDate, lastDate);
      if (seq.isConflict) {
        failures.push('DATE_SEQUENCE_CONFLICT');
        reasons.push(seq.message || `Application start date (${startDate}) is after application last date (${lastDate})`);
        datesValid = false;
      }
    }

    // Sequence Check: Last Date <= Exam Date (if exam date is specified)
    const examDate = f.exam_date.value;
    if (lastDate && examDate && f.exam_date.state !== 'NOT_APPLICABLE') {
      const examSeq = DateValidator.validateDateSequence(lastDate, examDate);
      if (examSeq.isConflict) {
        failures.push('DATE_SEQUENCE_CONFLICT');
        reasons.push(examSeq.message || `Application closing date (${lastDate}) cannot be after exam date (${examDate})`);
        datesValid = false;
      }
    }

    summary.datesValid = datesValid;
  }

  /**
   * Condition 6: No Unresolved Field Conflicts or Impossible Relationships
   */
  private static checkFieldConflicts(
    ctx: GateRuleCheckContext,
    failures: CriticalFailureCode[],
    reasons: string[],
    summary: VerificationSummary
  ): void {
    const f = ctx.fields;
    let noConflicts = true;

    // Check if any field has state CONFLICT or INVALID
    for (const [key, field] of Object.entries(f)) {
      const typedField = field as ExtractedField<unknown>;
      if (typedField.state === 'CONFLICT') {
        failures.push('FIELD_RELATIONSHIP_CONFLICT');
        reasons.push(`Field '${key}' is in an unresolved CONFLICT state: ${typedField.validationNotes || 'conflicting data values'}`);
        noConflicts = false;
      } else if (typedField.state === 'INVALID') {
        failures.push('FIELD_RELATIONSHIP_CONFLICT');
        reasons.push(`Field '${key}' is in an INVALID state: ${typedField.validationNotes || 'data validation failed'}`);
        noConflicts = false;
      }
    }

    // Age relationship conflict (min > max)
    const ageMin = f.age_min.value;
    const ageMax = f.age_max.value;
    if (typeof ageMin === 'number' && typeof ageMax === 'number' && ageMin > ageMax) {
      failures.push('FIELD_RELATIONSHIP_CONFLICT');
      reasons.push(`Age conflict: minimum age (${ageMin}) exceeds maximum age (${ageMax})`);
      noConflicts = false;
    }

    // Negative vacancies check
    const totalVacancies = f.total_vacancies.value;
    if (typeof totalVacancies === 'number' && (isNaN(totalVacancies) || totalVacancies < 0)) {
      failures.push('FIELD_RELATIONSHIP_CONFLICT');
      reasons.push(`Total vacancies cannot be negative (${totalVacancies})`);
      noConflicts = false;
    }

    summary.noFieldConflicts = noConflicts;
  }

  /**
   * Condition 7: No Unresolved Duplicates
   */
  private static checkDeduplicationState(
    ctx: GateRuleCheckContext,
    failures: CriticalFailureCode[],
    reasons: string[],
    summary: VerificationSummary
  ): void {
    if (!ctx.repos) {
      summary.noUnresolvedDuplicates = true;
      return;
    }

    const docId = ctx.documentId;
    const recId = ctx.target.recruitmentId;

    // Check deduplication evaluations for document or recruitment
    const docEvals = docId ? ctx.repos.deduplicationEvaluations.findByIncomingDocument(docId) : [];
    const recEvals = recId ? ctx.repos.deduplicationEvaluations.findByMatchedRecruitment(recId) : [];

    const allEvals = [...docEvals, ...recEvals];

    for (const ev of allEvals) {
      if (ev.decision === 'DUPLICATE_DOCUMENT' || ev.decision === 'DUPLICATE_RECRUITMENT') {
        failures.push('DUPLICATE_UNRESOLVED');
        reasons.push(`Document/Recruitment has an unresolved duplicate decision (${ev.decision}): ${ev.reason}`);
        summary.noUnresolvedDuplicates = false;
        return;
      }
      if (ev.decision === 'POSSIBLE_DUPLICATE') {
        failures.push('DUPLICATE_UNRESOLVED');
        reasons.push(`Unresolved potential duplicate requires operator verification: ${ev.reason}`);
        summary.noUnresolvedDuplicates = false;
        return;
      }
    }

    summary.noUnresolvedDuplicates = true;
  }

  /**
   * Condition 8: No Unresolved Corrigendum Conflicts
   */
  private static checkCorrigendumConflicts(
    ctx: GateRuleCheckContext,
    failures: CriticalFailureCode[],
    reasons: string[],
    summary: VerificationSummary
  ): void {
    if (!ctx.repos || !ctx.target.recruitmentId) {
      summary.noCorrigendumConflicts = true;
      return;
    }

    // Check if there are corrigendum associations with unapplied or conflicting effective dates
    const associations = ctx.repos.corrigendumAssociations.listByOriginalRecruitment(ctx.target.recruitmentId);
    for (const assoc of associations) {
      if (assoc.amendment_type === 'DATE_EXTENSION' && assoc.effective_date) {
        if (!DateValidator.isValidCalendarDate(assoc.effective_date)) {
          failures.push('CORRIGENDUM_CONFLICT_UNRESOLVED');
          reasons.push(`Corrigendum date extension contains an unresolvable date: ${assoc.effective_date}`);
          summary.noCorrigendumConflicts = false;
          return;
        }
      }
    }

    summary.noCorrigendumConflicts = true;
  }

  /**
   * Condition 10: the listing row and the PDF must agree.
   *  - advertisement number: listing advt no must equal the extracted advertisement_number, unless
   *    the listing number appears verbatim in the PDF text (rows often cite the parent advt);
   *  - application last date: compared ONLY when the listing states an explicit application last
   *    date (closingDateKind APPLICATION_LAST_DATE), never a board display-end date.
   * A corrigendum row, or a recruitment with a linked corrigendum, downgrades a date mismatch to a
   * warning (the corrigendum is the documented reason). Mismatch => blocked and held (CONFLICT).
   */
  private static checkListingPdfConsistency(
    ctx: GateRuleCheckContext,
    failures: CriticalFailureCode[],
    reasons: string[],
    warnings: string[]
  ): void {
    const listing = ctx.listing ?? ctx.target.listing ?? null;
    if (!listing) return;
    const mismatches: string[] = [];

    const listingAdvt = normalizeAdvtNo(listing.advertisementNumber);
    const extractedRaw = ctx.fields.advertisement_number?.value;
    const extractedAdvt = normalizeAdvtNo(extractedRaw === null || extractedRaw === undefined ? null : String(extractedRaw));
    if (isOcrLookalikeAdvtMismatch(listing.advertisementNumber, extractedRaw === null || extractedRaw === undefined ? null : String(extractedRaw))) {
      warnings.push(
        `ADVT_OCR_LOOKALIKE_MISMATCH: listing "${listing.advertisementNumber}" vs PDF "${String(extractedRaw)}"`
      );
    } else if (listingAdvt && extractedAdvt && listingAdvt !== extractedAdvt && !advtAppearsInText(listingAdvt, ctx.pages || [])) {
      mismatches.push(`advertisement number: listing ${listing.advertisementNumber} vs PDF ${String(extractedRaw)}`);
    }

    const isCorrigendumRow = /corrigendum|addendum/i.test(String(listing.category || ''));
    const hasLinkedCorrigendum = Boolean(
      ctx.repos &&
        ctx.target.recruitmentId &&
        (() => {
          try {
            return ctx.repos!.corrigendumAssociations.listByOriginalRecruitment(ctx.target.recruitmentId).length > 0;
          } catch {
            return false;
          }
        })()
    );
    const listingLast = String(listing.closingDate || '');
    const pdfLast = String(ctx.fields.application_last_date?.value || '');
    if (
      listing.closingDateKind === 'APPLICATION_LAST_DATE' &&
      /^\d{4}-\d{2}-\d{2}$/.test(listingLast) &&
      /^\d{4}-\d{2}-\d{2}$/.test(pdfLast) &&
      listingLast !== pdfLast
    ) {
      const msg = `application last date: listing ${listingLast} vs PDF ${pdfLast}`;
      if (isCorrigendumRow || hasLinkedCorrigendum) {
        warnings.push(`LISTING_PDF_DATE_DIFFERS_CORRIGENDUM: ${msg}`);
      } else {
        mismatches.push(msg);
      }
    }

    if (mismatches.length > 0) {
      failures.push('LISTING_PDF_MISMATCH');
      reasons.push(`LISTING_PDF_MISMATCH (held for review): ${mismatches.join('; ')}`);
    }
  }

  /**
   * Condition 9: No Hallucinated Fields Present
   */
  private static checkHallucinations(
    ctx: GateRuleCheckContext,
    failures: CriticalFailureCode[],
    reasons: string[],
    summary: VerificationSummary
  ): void {
    const f = ctx.fields;
    let noHallucinations = true;
    const allowedMetadataUrls = this.resolveAllowedMetadataUrls(ctx);

    for (const [key, field] of Object.entries(f)) {
      if (!field) continue;
      const typedField = field as ExtractedField<unknown>;

      if (typedField.value !== null && typedField.state !== 'MISSING' && typedField.state !== 'NOT_APPLICABLE') {
        // URL fields MUST be validated through EvidenceValidator (PDF_GROUNDED or TRUSTED_METADATA) — never bypassed (BUG 5)
        if (EvidenceValidator.isUrlField(key)) {
          const urlCheck = EvidenceValidator.validateUrlEvidence(
            key,
            typedField,
            ctx.pages,
            ctx.documentId || undefined,
            allowedMetadataUrls
          );
          if (!summary.urlProvenance) summary.urlProvenance = {};
          summary.urlProvenance[key] = urlCheck.provenanceTier;

          if (!urlCheck.verified) {
            failures.push('HALLUCINATED_FIELD_DETECTED');
            reasons.push(
              `URL field '${key}' failed provenance verification (${urlCheck.failureReason}); unverified URLs cannot pass publishing gate`
            );
            noHallucinations = false;
          }
          continue;
        }

        // If value claims extraction/verification but has no evidence snippet at all
        if (!typedField.evidence || !typedField.evidence.evidence_text || typedField.evidence.evidence_text.trim().length === 0) {
          failures.push('HALLUCINATED_FIELD_DETECTED');
          reasons.push(`Field '${key}' has value '${String(typedField.value).slice(0, 40)}' but completely lacks source document evidence`);
          noHallucinations = false;
          continue;
        }

        // If pages are provided, verify the snippet is genuinely in the document
        if (ctx.pages && ctx.pages.length > 0) {
          const check = EvidenceValidator.verifySnippetOnPage(typedField.evidence, ctx.pages);
          if (!check.verified) {
            failures.push('HALLUCINATED_FIELD_DETECTED');
            reasons.push(
              `Field '${key}' evidence snippet was not found in official document (hallucination detected: ${check.failureReason})`
            );
            noHallucinations = false;
          }
        }
      }
    }

    summary.noHallucinationsPresent = noHallucinations;
  }
}
