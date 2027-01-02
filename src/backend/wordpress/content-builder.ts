/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { detectNoticeKind, extractNoticeFacts, extractOfflineApplicationDetails, buildNoticeSectionsHtml, buildOfflineDetailsSectionHtml, buildEvidenceTableHtml, buildInternalLinksHtml, buildFriendlyTitle, buildNoticeLead, buildRecruitmentLead, isWeakRecruitmentTitle, cleanOcrText, normalizePdfText, isValidAdvtNumber, isPastDmy, shortOrgName, KIND_CATEGORY, slugifyCategory } from './notice-insights.ts';
import crypto from 'node:crypto';
import type { ApplicationFeeStructure } from '../extraction/types.ts';
import type {
  FormattedWordPressJobPost,
  WordPressBuildContentInput,
  WordPressCorrigendumEntry,
  WordPressIdentityInput,
} from './types.ts';
import type { StructuredRecruitmentData } from '../extraction/types.ts';
import { buildPublisherOrganizationJsonLd, decideJobPosting, jobPostingScriptTag, todayInIndia } from './job-posting-schema.ts';
import { getPublicSiteConfig, type PublicSiteConfig } from './site-config.ts';

function sanitizeSlugSegment(input: string, maxLen = 36): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, maxLen) || 'entity'
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatApplicationFee(fee: ApplicationFeeStructure | string | null | undefined): string {
  if (!fee) return 'As per Official Notification';
  if (typeof fee === 'string') return fee.trim() || 'As per Official Notification';

  const parts: string[] = [];
  if (fee.unreserved !== null && fee.unreserved !== undefined) parts.push(`UR/General: ₹${fee.unreserved}`);
  if (fee.obc !== null && fee.obc !== undefined) parts.push(`OBC: ₹${fee.obc}`);
  if (fee.ews !== null && fee.ews !== undefined) parts.push(`EWS: ₹${fee.ews}`);
  if (fee.sc !== null && fee.sc !== undefined) parts.push(`SC: ₹${fee.sc}`);
  if (fee.st !== null && fee.st !== undefined) parts.push(`ST: ₹${fee.st}`);
  if (fee.female !== null && fee.female !== undefined) parts.push(`Female: ₹${fee.female}`);
  if (fee.pwd !== null && fee.pwd !== undefined) parts.push(`PwD: ₹${fee.pwd}`);
  if (fee.exemptionDetails) parts.push(fee.exemptionDetails);

  if (parts.length > 0) return parts.join(' | ');
  if (fee.rawSnippet) return fee.rawSnippet;
  return 'As per Official Notification';
}

export function normalizeCanonicalUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    parsed.hash = '';
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

/**
 * Computes a deterministic external job/recruitment identity key from:
 * sourceId + recruitmentId/jobId + canonical official URL hash.
 * Ensures the same recruitment/job never creates duplicate WordPress posts on retry.
 */
export function computeDeterministicExternalIdentity(input: WordPressIdentityInput): {
  externalIdentityKey: string;
  urlHash: string;
} {
  const normalizedSource = sanitizeSlugSegment(input.sourceId, 24);
  const entityId =
    input.jobId && input.jobId.trim() ? input.jobId.trim() : input.recruitmentId.trim();
  const normalizedEntity = sanitizeSlugSegment(entityId, 32);

  const canonicalUrl = normalizeCanonicalUrl(
    input.officialNotificationUrl || input.canonicalSourceUrl || ''
  );

  const canonicalDigestInput = [
    input.sourceId.trim().toUpperCase(),
    entityId,
    canonicalUrl,
  ].join('|');

  const urlHash = crypto
    .createHash('sha256')
    .update(canonicalDigestInput)
    .digest('hex')
    .slice(0, 12);
  const externalIdentityKey = `omnihub-${normalizedSource}-${normalizedEntity}-${urlHash}`;

  return {
    externalIdentityKey,
    urlHash,
  };
}

/** Only http(s) URLs may become hrefs (escaping alone does not stop `javascript:` links). */
function safeHttpUrl(raw: string | null | undefined): string {
  const v = String(raw || '').trim();
  if (!v) return '';
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? v : '';
  } catch {
    return '';
  }
}

const CDN_OR_BUCKET_HOST_RE = /(?:^|\.)(?:s3\.amazonaws\.com|s3\.[a-z0-9-]+\.amazonaws\.com|cdnbbsr\.s3waas\.gov\.in|cdn\.s3waas\.gov\.in|cloudfront\.net|storage\.googleapis\.com)$/i;

const KNOWN_PORTAL_URLS: Record<string, string> = {
  'IN-CENTRAL-SSC': 'https://ssc.gov.in',
  'IN-CENTRAL-UPSC': 'https://upsc.gov.in',
  'IN-CENTRAL-RRB': 'https://www.rrbcdg.gov.in',
  'IN-UP-UPPSC': 'https://uppsc.up.nic.in',
  'IN-UP-UPSSSC': 'https://upsssc.gov.in',
  'IN-BIHAR-BPSC': 'https://bpsc.bihar.gov.in',
  'IN-BIHAR-BSSC': 'https://bssc.bihar.gov.in',
  'IN-BIHAR-BPSSC': 'https://bpssc.bihar.gov.in',
  'IN-BIHAR-BTSC': 'https://btsc.bihar.gov.in',
  'IN-BIHAR-CSBC': 'https://csbc.bihar.gov.in',
  'IN-BIHAR-SHSB': 'https://shs.bihar.gov.in',
  'IN-BIHAR-BCECEB': 'https://bceceboard.bihar.gov.in',
  'IN-BIHAR-BSEB': 'https://biharboardonline.bihar.gov.in',
  'IN-BIHAR-NIT-PATNA': 'https://www.nitp.ac.in',
  'IN-BIHAR-IGIMS': 'https://www.igims.org',
  'IN-BIHAR-JEEVIKA': 'https://brlps.in',
  'IN-BIHAR-PATNA-HIGH-COURT': 'https://patnahighcourt.gov.in',
  'IN-BIHAR-VIDHAN-SABHA': 'https://vidhansabha.bihar.gov.in',
  'IN-BIHAR-VIDHAN-PARISHAD': 'https://biharvidhanparishad.gov.in',
};

/**
 * Returns a human-trustworthy official portal URL rather than an S3/S3WaaS CDN bucket hostname.
 */
export function resolveOfficialPortalUrl(
  sourceId: string,
  officialNotificationUrl: string,
  canonicalSourceUrl: string
): string {
  const isCdnHost = (raw: string): boolean => {
    const safe = safeHttpUrl(raw);
    if (!safe) return true;
    try {
      return CDN_OR_BUCKET_HOST_RE.test(new URL(safe).hostname);
    } catch {
      return true;
    }
  };
  const safeCanonical = safeHttpUrl(canonicalSourceUrl);
  if (safeCanonical && !isCdnHost(safeCanonical)) {
    try {
      const u = new URL(safeCanonical);
      return `${u.protocol}//${u.host}`;
    } catch {
      // fall through
    }
  }
  const sid = String(sourceId || '').trim().toUpperCase();
  if (KNOWN_PORTAL_URLS[sid]) return KNOWN_PORTAL_URLS[sid];
  const courtM = /^IN-BIHAR-DCOURT-([A-Z]+)$/.exec(sid);
  if (courtM) return `https://${courtM[1].toLowerCase()}.dcourts.gov.in`;
  const distM = /^IN-BIHAR-DIST-([A-Z]+)$/.exec(sid);
  if (distM) return `https://${distM[1].toLowerCase()}.nic.in`;
  const safePdf = safeHttpUrl(officialNotificationUrl);
  if (safePdf && !isCdnHost(safePdf)) {
    try {
      const u = new URL(safePdf);
      return `${u.protocol}//${u.host}`;
    } catch {
      // fall through
    }
  }
  return safeCanonical || safePdf || '';
}

/**
 * Generates a concise, keyword-rich, Google-friendly URL slug for new posts (never UUID noise).
 * Uniqueness across duplicate titles is guaranteed by appending a short 6-char hash of the identity key.
 */
export function buildSeoSlug(postTitle: string, externalIdentityKey: string, maxLen = 68): string {
  const cleaned = String(postTitle || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  const shortHash = crypto
    .createHash('sha256')
    .update(externalIdentityKey)
    .digest('hex')
    .slice(0, 6);
  const baseBudget = Math.max(20, maxLen - 7);
  const base = cleaned
    .slice(0, baseBudget)
    .replace(/-[^-]*$/, (m) => (cleaned.length > baseBudget ? '' : m))
    .replace(/^-+|-+$/g, '');
  if (!base || base.length < 6) return externalIdentityKey;
  return `${base}-${shortHash}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Formats a stored timestamp as its India calendar date ("09 Dec 2026"). Date-only precision keeps the
 * payload hash stable for re-fetches on the same day. Returns null for a missing/unparseable value.
 */
export function formatIstDate(raw: string | null | undefined): string | null {
  const v = String(raw || '').trim();
  if (!v) return null;
  // SQLite `datetime('now')` style values ("2026-12-09 08:15:00") are UTC without a zone marker.
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(v) ? `${v.replace(' ', 'T')}Z` : v;
  const t = Date.parse(normalized);
  if (!Number.isFinite(t)) return null;
  const ist = new Date(t + 5.5 * 3600 * 1000);
  const dd = String(ist.getUTCDate()).padStart(2, '0');
  return `${dd} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`;
}

const BOX_BASE_STYLE =
  'box-sizing:border-box;max-width:100%;margin:0 0 16px;padding:12px 14px;border-radius:8px;font-size:15px;line-height:1.5;overflow-wrap:anywhere;word-break:break-word;';

/**
 * Trust box rendered at the top of every post. The green "verified" badge appears only when an
 * official notification/page URL is stored; otherwise a neutral "source pending verification" note.
 * Every value comes from stored pipeline data; lines whose data is missing are omitted.
 */
export function buildVerifiedBoxHtml(params: {
  officialNotificationUrl: string;
  officialWebsiteUrl?: string | null;
  sourceBodyName: string | null;
  verifiedAt: string | null;
  applicationsClosed?: boolean;
}): string[] {
  const url = safeHttpUrl(params.officialNotificationUrl);
  if (!url) {
    return [
      `  <div class="omnihub-source-pending" style="${BOX_BASE_STYLE}border:1px solid #d0d7de;background:#f6f8fa;color:#57606a;">`,
      `    <p style="margin:0;">&#8505; Source pending verification &mdash; official notification ka link abhi uplabdh nahi hai. Apply karne se pehle official website par jaankari confirm karein.</p>`,
      `  </div>`,
    ];
  }
  const siteRaw = safeHttpUrl(params.officialWebsiteUrl) || url;
  const parsed = new URL(siteRaw);
  const domain = parsed.hostname.replace(/^www\./i, '');
  const site = `${parsed.protocol}//${parsed.host}`;
  const verifiedDate = formatIstDate(params.verifiedAt);
  const source = (params.sourceBodyName || '').trim();
  const closed = Boolean(params.applicationsClosed);
  const row = 'margin:0 0 4px;';
  if (closed) {
    return [
      `  <div class="omnihub-verified-box omnihub-verified-box--closed" style="${BOX_BASE_STYLE}border:2px solid #9a6700;background:#fff8c5;color:#1f2328;">`,
      `    <p style="margin:0 0 8px;font-weight:700;color:#9a6700;">&#9201; Applications Closed &mdash; Archived Official Record</p>`,
      ...(source ? [`    <p style="${row}"><strong>Source:</strong> ${escapeHtml(source)}</p>`] : []),
      `    <p style="${row}"><strong>Official website:</strong> <a href="${escapeHtml(site)}" target="_blank" rel="noopener noreferrer" style="color:#0a58ca;">${escapeHtml(domain)}</a></p>`,
      ...(verifiedDate ? [`    <p style="${row}"><strong>Last verified:</strong> ${escapeHtml(verifiedDate)} (IST)</p>`] : []),
      `    <p style="margin:10px 0 0;"><a class="omnihub-pdf-archived" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;max-width:100%;box-sizing:border-box;padding:9px 16px;border-radius:6px;background:#57606a;color:#ffffff;font-weight:600;text-decoration:none;text-align:center;">View Archived Notice (Closed)</a></p>`,
      `  </div>`,
    ];
  }
  return [
    `  <div class="omnihub-verified-box" style="${BOX_BASE_STYLE}border:2px solid #1a7f37;background:#f0fff4;color:#1f2328;">`,
    `    <p style="margin:0 0 8px;font-weight:700;color:#1a7f37;">&#10004; Official source se verified <span style="font-weight:400;">(Verified from official source)</span></p>`,
    ...(source ? [`    <p style="${row}"><strong>Source:</strong> ${escapeHtml(source)}</p>`] : []),
    `    <p style="${row}"><strong>Official website:</strong> <a href="${escapeHtml(site)}" target="_blank" rel="noopener noreferrer" style="color:#0a58ca;">${escapeHtml(domain)}</a></p>`,
    ...(verifiedDate ? [`    <p style="${row}"><strong>Last verified:</strong> ${escapeHtml(verifiedDate)} (IST)</p>`] : []),
    `    <p style="margin:10px 0 0;"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;max-width:100%;box-sizing:border-box;padding:9px 16px;border-radius:6px;background:#1a7f37;color:#ffffff;font-weight:600;text-decoration:none;text-align:center;">Official Notification Dekhein</a></p>`,
    `  </div>`,
  ];
}

/** Short top-of-post "Important Dates / Links" list; empty (not rendered) when no date/apply field exists. */
function buildQuickDatesLinksHtml(rows: Array<[string, string, string | null]>): string[] {
  // rows: [label, text, href|null]
  if (rows.length === 0) return [];
  return [
    `  <div class="omnihub-quick-dates" style="${BOX_BASE_STYLE}border:1px solid #d0d7de;background:#ffffff;">`,
    `    <p style="margin:0 0 6px;font-weight:700;">Important Dates / Links</p>`,
    `    <ul style="margin:0;padding-left:20px;">`,
    ...rows.map(([label, text, href]) =>
      href
        ? `      <li><strong>${escapeHtml(label)}:</strong> <a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a></li>`
        : `      <li><strong>${escapeHtml(label)}:</strong> ${escapeHtml(text)}</li>`
    ),
    `    </ul>`,
    `  </div>`,
  ];
}

const CORRIGENDUM_FIELD_LABELS: Record<string, string> = {
  application_last_date: 'Application Last Date',
  application_start_date: 'Application Start Date',
  total_vacancies: 'Total Vacancies',
  exam_date: 'Examination Date',
  correction_last_date: 'Correction Last Date',
  age_max: 'Maximum Age',
  age_min: 'Minimum Age',
};

/**
 * Applies the latest corrigendum value of each amended field onto a COPY of the original fields so the
 * original post shows the revised values (the corrigendum section keeps the earlier values visible).
 */
export function applyCorrigendumOverrides(
  fields: StructuredRecruitmentData,
  corrigenda: WordPressCorrigendumEntry[]
): StructuredRecruitmentData {
  if (!corrigenda.length) return fields;
  const copy = JSON.parse(JSON.stringify(fields)) as StructuredRecruitmentData;
  const latest = new Map<string, WordPressCorrigendumEntry>();
  for (const c of [...corrigenda].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))) {
    latest.set(c.field, c);
  }
  for (const [field, c] of latest) {
    const target = (copy as unknown as Record<string, { value: unknown; state: string } | undefined>)[field];
    if (!target) continue;
    if (field === 'total_vacancies' || field === 'age_min' || field === 'age_max') {
      const n = Number(c.newValue);
      if (Number.isFinite(n)) target.value = n;
    } else {
      target.value = c.newValue;
    }
  }
  return copy;
}

function isoToIndian(x: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(x);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : x;
}

function shortOrgNameSafe(name: string): string {
  return name.length > 40 ? name.slice(0, 40) : name;
}

export function resolveWordPressSectionCategory(noticeCategory?: string | null): string {
  const normalized = (noticeCategory || 'NOTIFICATION').trim().toUpperCase();
  if (normalized === 'ADMIT_CARD' || normalized === 'ADMIT CARD') {
    return 'Admit Card';
  }
  if (normalized === 'RESULT' || normalized === 'RESULTS') {
    return 'Results';
  }
  if (normalized === 'ANSWER_KEY') {
    return 'Answer Key';
  }
  if (normalized === 'CORRIGENDUM') {
    return 'Corrigendum';
  }
  return 'Latest Jobs';
}

/**
 * Builds structured, semantic HTML job content, category names, canonical links,
 * and embedded deterministic external identity markers for WordPress publishing.
 */
export function buildWordPressJobContent(input: WordPressBuildContentInput): FormattedWordPressJobPost {
  const { fields } = input;
  const site: PublicSiteConfig = { ...getPublicSiteConfig(), ...(input.siteConfig || {}) };

  const knownOrgs: Record<string, string> = {
    ssc: 'Staff Selection Commission',
    upsc: 'Union Public Service Commission',
    rrb: 'Railway Recruitment Board',
    bpsc: 'Bihar Public Service Commission',
    bssc: 'Bihar Staff Selection Commission',
    bpssc: 'Bihar Police Subordinate Services Commission',
    btsc: 'Bihar Technical Service Commission',
    csbc: 'Central Selection Board of Constable',
    shsb: 'State Health Society Bihar',
    bceceb: 'Bihar Combined Entrance Competitive Examination Board',
    bseb: 'Bihar School Examination Board',
    bsphcl: 'Bihar State Power (Holding) Company Ltd',
    'aiims-patna': 'AIIMS Patna',
    'patna-high-court': 'Patna High Court',
    vidhansabha: 'Bihar Vidhan Sabha',
    vidhanparishad: 'Bihar Vidhan Parishad',
    uppsc: 'Uttar Pradesh Public Service Commission',
    upsssc: 'UP Subordinate Services Selection Commission',
    'nit-patna': 'NIT Patna',
    cusb: 'Central University of South Bihar',
    'rrb-patna': 'Railway Recruitment Board, Patna',
    'rrb-muzaffarpur': 'Railway Recruitment Board, Muzaffarpur',
  };
  const sid = String(input.sourceId || '').toLowerCase();
  const srcKey = Object.keys(knownOrgs)
    .sort((a, b) => b.length - a.length)
    .find((k) => new RegExp(`-${k}(?:-|$)`).test(sid));
  const rawOrg = String(fields.organization?.value || '').replace(/\s+/g, ' ').trim();
  // OCR sometimes yields a sentence fragment as organization (e.g. "I was conducted by the Commission" or "guidelines and orders of the competent authority").
  const orgLooksBroken =
    !rawOrg ||
    rawOrg.length > 90 ||
    /^[a-z]/.test(rawOrg) ||
    /^[A-Z]\s+(?:was|were|is|are|have|has|will|shall)\b/i.test(rawOrg) ||
    /\b(?:was|were)\s+conducted\b/i.test(rawOrg) ||
    /\b(?:hereby|pursuant to|with reference to|applications are invited|guidelines and orders|competent authority|terms and conditions|office order|disclaimer)\b/i.test(rawOrg);
  const titleCase = (x: string) => x.replace(/\b\w/g, (c) => c.toUpperCase());
  const distM = /-dist-([a-z-]+)/.exec(sid), courtM = /-dcourt-([a-z-]+)/.exec(sid);
  const srcName = String(input.sourceBodyName || '').replace(/\s+/g, ' ').trim();
  const derivedOrg =
    srcKey
      ? knownOrgs[srcKey]
      : distM
      ? `District Administration, ${titleCase(distM[1].replace(/-/g, ' '))}`
      : courtM
      ? `District Court, ${titleCase(courtM[1].replace(/-/g, ' '))}`
      : srcName;
  const rawNonLatin = !!rawOrg && !/[A-Za-z]{3}/.test(rawOrg);
  let organization =
    orgLooksBroken || rawNonLatin
      ? (derivedOrg || srcName || rawOrg || 'Official Government Organization')
      : rawOrg;
  if (organization === organization.toUpperCase() && organization.length > 6) organization = organization.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  organization = normalizePdfText(organization) || 'Official Government Organization';
  const recruitmentTitle = normalizePdfText(
    String(fields.recruitment_title?.value || 'Official Recruitment Notification')
      .replace(/\s+/g, ' ')
      .replace(/^\s*(?:subject|विषय)\s*[:\-–]+\s*/i, '')
      .replace(/\s*[-–:]*\s*(?:reg\.?|regarding\.?)\s*$/i, '')
  ) || 'Official Recruitment Notification';
  const rawAdvt = fields.advertisement_number?.value
    ? normalizePdfText(String(fields.advertisement_number.value))
    : '';
  const hasValidAdvt = isValidAdvtNumber(rawAdvt);
  const advtNumber = hasValidAdvt ? rawAdvt : 'Refer Official Notification';
  const totalVacancies =
    fields.total_vacancies?.value !== null && fields.total_vacancies?.value !== undefined
      ? String(fields.total_vacancies.value)
      : 'As per Official Notification';

  const startDate = fields.application_start_date?.value
    ? isoToIndian(String(fields.application_start_date.value).trim())
    : 'Not Specified';
  const lastDate = fields.application_last_date?.value
    ? isoToIndian(String(fields.application_last_date.value).trim())
    : 'Refer Official Notification';
  const examDate = fields.exam_date?.value
    ? isoToIndian(String(fields.exam_date.value).trim())
    : 'Not Specified';

  const qualRaw = cleanOcrText(fields.educational_qualification?.value ? String(fields.educational_qualification.value) : '');
  // A fragment ("claimed. In the absence of...") is OCR spill-over, not a qualification.
  const qualOk = qualRaw.length >= 6 && !/^[a-z]/.test(qualRaw) && /\b(?:10th|12th|matric|intermediate|graduat|degree|diploma|iti|b\.?\s?[a-z]{1,4}\b|m\.?\s?[a-z]{1,4}\b|ph\.?\s?d|master|bachelor|pass|post\s*graduat|certificate|llb|mbbs|ca\b|engineering)/i.test(qualRaw);
  const qualification = qualOk ? qualRaw : 'Refer Official Notification';

  const ageMin =
    fields.age_min?.value !== null && fields.age_min?.value !== undefined
      ? `${fields.age_min.value} Years`
      : null;
  const ageMax =
    fields.age_max?.value !== null && fields.age_max?.value !== undefined
      ? `${fields.age_max.value} Years`
      : null;
  const ageLimitText =
    ageMin && ageMax
      ? `${ageMin} to ${ageMax}`
      : ageMax
      ? `Up to ${ageMax}`
      : ageMin
      ? `Minimum ${ageMin}`
      : 'As per Official Rules';

  const applicationFee = formatApplicationFee(fields.application_fee?.value);

  const payScale = fields.salary_pay_level?.value
    ? normalizePdfText(String(fields.salary_pay_level.value)) || 'As per Government Pay Matrix'
    : 'As per Government Pay Matrix';

  const experience = cleanOcrText(fields.experience?.value ? String(fields.experience.value) : '') || null;

  const selectionProcessList = Array.isArray(fields.selection_process?.value)
    ? fields.selection_process.value.map((s) => String(s).trim()).filter(Boolean)
    : typeof fields.selection_process?.value === 'string' &&
      fields.selection_process.value.trim()
    ? [fields.selection_process.value.trim()]
    : [];

  const officialNotificationUrl = String(
    input.officialNotificationUrl ||
      fields.official_notification_url?.value ||
      input.canonicalSourceUrl ||
      ''
  ).trim();

  const canonicalSourceUrl = String(
    input.canonicalSourceUrl ||
      fields.official_application_url?.value ||
      officialNotificationUrl ||
      ''
  ).trim();

  const externalIdentityKey =
    input.externalIdentityKeyOverride?.trim() ||
    computeDeterministicExternalIdentity({
      sourceId: input.sourceId,
      recruitmentId: input.recruitmentId,
      jobId: input.jobId,
      canonicalSourceUrl,
      officialNotificationUrl,
    }).externalIdentityKey;

  const shortTitle = recruitmentTitle.length > 120 ? recruitmentTitle.slice(0, 120).replace(/[\s,;:–-]+\S*$/, '') + '…' : recruitmentTitle;
  const isNoticeDoc =
    (fields.total_vacancies?.value === null || fields.total_vacancies?.value === undefined) &&
    (fields.age_min?.value === null || fields.age_min?.value === undefined) &&
    (fields.age_max?.value === null || fields.age_max?.value === undefined);
  const documentText = String(input.documentText || '');
  const kind = detectNoticeKind({ noticeCategory: input.noticeCategory, title: recruitmentTitle, text: documentText, isNoticeDoc });
  const noticeFacts = isNoticeDoc || kind === 'WALK_IN' ? extractNoticeFacts(kind, documentText) : {};
  if (kind === 'WALK_IN' && !noticeFacts.interviewDate && fields.exam_date?.value && /^\d{4}-\d{2}-\d{2}$/.test(String(fields.exam_date.value).trim())) {
    noticeFacts.interviewDate = isoToIndian(String(fields.exam_date.value).trim());
  }
  const postTitle0 = buildFriendlyTitle({ organization, rawTitle: recruitmentTitle, kind, advt: hasValidAdvt ? rawAdvt : null, nextStage: (noticeFacts as { nextStage?: string }).nextStage ?? null });
  const postTitleRaw = kind === 'RECRUITMENT' && (isWeakRecruitmentTitle(recruitmentTitle, organization) || isWeakRecruitmentTitle(postTitle0, organization))
    ? `${shortOrgName(organization)} Bharti ${(/(20\d\d)/.exec(String(lastDate)) || /(20\d\d)/.exec(recruitmentTitle) || [, String(new Date().getFullYear())])[1]}${/^\d+$/.test(totalVacancies) ? `: ${totalVacancies} Pad` : ''}`
    : postTitle0;
  const postTitle = normalizePdfText(postTitleRaw) || 'Official Government Update';
  const excerpt = normalizePdfText(
    (isNoticeDoc || kind === 'WALK_IN')
      ? buildNoticeLead(kind, organization, noticeFacts as any)
      : buildRecruitmentLead({ organization, vacancies: totalVacancies, lastDate })
  );

  // Category-wise vacancy breakdown rows if present
  const categoryBreakdown = fields.category_wise_vacancies?.value;
  const categoryEntries: Array<[string, number]> = [];
  if (categoryBreakdown && typeof categoryBreakdown === 'object') {
    for (const [key, val] of Object.entries(categoryBreakdown)) {
      if (key === 'other' && val && typeof val === 'object') {
        for (const [otherKey, otherVal] of Object.entries(val as Record<string, number>)) {
          if (typeof otherVal === 'number') {
            categoryEntries.push([otherKey.toUpperCase(), otherVal]);
          }
        }
      } else if (typeof val === 'number') {
        categoryEntries.push([key.toUpperCase(), val]);
      }
    }
  }

  const categoryBreakdownRowsHtml = categoryEntries
    .map(
      ([cat, count]) =>
        `<tr><td><strong>${escapeHtml(cat)}</strong></td><td>${escapeHtml(String(count))}</td></tr>`
    )
    .join('\n');

  const htmlSections: string[] = [
    `<!-- omnihub-external-identity:${escapeHtml(externalIdentityKey)} -->`,
    `<article class="omnihub-govjob-notification" data-external-identity="${escapeHtml(externalIdentityKey)}" data-source-id="${escapeHtml(input.sourceId)}" data-recruitment-id="${escapeHtml(input.recruitmentId)}">`,
    `  <p class="omnihub-lead">${escapeHtml(excerpt)}</p>`,
    `  <h2>${isNoticeDoc ? 'Notice Overview' : 'Recruitment Overview'}</h2>`,
    `  <table class="omnihub-overview-table">`,
    `    <tbody>`,
    `      <tr><th>Recruiting Organization</th><td>${escapeHtml(organization)}</td></tr>`,
    `      <tr><th>Recruitment / Examination</th><td>${escapeHtml(recruitmentTitle)}</td></tr>`,
    `      <tr><th>Advertisement Number</th><td>${escapeHtml(advtNumber)}</td></tr>`,
    `      <tr><th>Total Vacancies</th><td>${escapeHtml(totalVacancies)}</td></tr>`,
    `      <tr><th>Pay Scale / Salary Level</th><td>${escapeHtml(payScale)}</td></tr>`,
    `    </tbody>`,
    `  </table>`,
  ];

  const isOfflineRecruitment =
    kind === 'RECRUITMENT' &&
    !String(fields.official_application_url?.value || '').trim() &&
    /\b(offline|speed\s+post|registered\s+post|by\s+hand|by\s+post|prescribed\s+(?:format|proforma))\b|डाक\s+द्वारा|ऑफलाइन/iu.test(documentText);
  const offlineFacts = (kind === 'WALK_IN' || isOfflineRecruitment)
    ? { ...extractOfflineApplicationDetails(documentText), ...(noticeFacts as object) }
    : {};

  if (isNoticeDoc || kind === 'WALK_IN') {
    const noticeSite = resolveOfficialPortalUrl(input.sourceId, officialNotificationUrl, canonicalSourceUrl);
    const hasOverviewVac = fields.total_vacancies?.value !== null && fields.total_vacancies?.value !== undefined;
    const noticeHtml = buildNoticeSectionsHtml({
      kind,
      facts: noticeFacts,
      organization,
      noticeTitle: recruitmentTitle,
      officialSite: noticeSite,
      notificationUrl: safeHttpUrl(officialNotificationUrl),
      totalVacancies: hasOverviewVac ? totalVacancies : null,
      advtNumber: hasValidAdvt ? advtNumber : null,
      payScale: fields.salary_pay_level?.value ? payScale : null,
    });
    // The notice/walk-in key-details table replaces the generic overview table to avoid repetition.
    const start = htmlSections.findIndex((l) => l.includes('<h2>Notice Overview</h2>') || l.includes('<h2>Recruitment Overview</h2>'));
    const end = htmlSections.findIndex((l, i) => i > start && l.includes('</table>'));
    if (start >= 0 && end > start) htmlSections.splice(start, end - start + 1);
    htmlSections.push(...noticeHtml);
  }
  if (kind === 'WALK_IN' || isOfflineRecruitment) {
    htmlSections.push(
      ...buildOfflineDetailsSectionHtml({
        facts: offlineFacts,
        kind,
        notificationUrl: safeHttpUrl(officialNotificationUrl),
        includeSteps: isOfflineRecruitment,
      })
    );
  }

  if (categoryBreakdownRowsHtml) {
    htmlSections.push(
      `  <h2>Category-Wise Vacancy Details</h2>`,
      `  <table class="omnihub-vacancy-table">`,
      `    <thead><tr><th>Category</th><th>Vacancies</th></tr></thead>`,
      `    <tbody>`,
      categoryBreakdownRowsHtml,
      `    </tbody>`,
      `  </table>`
    );
  }

  htmlSections.push(
    `  <h2>Important Dates</h2>`,
    `  <table class="omnihub-dates-table">`,
    `    <tbody>`,
    `      <tr><th>Application Start Date</th><td>${escapeHtml(startDate)}</td></tr>`,
    `      <tr><th>Application Last Date</th><td>${escapeHtml(lastDate)}</td></tr>`,
    `      <tr><th>Examination Date</th><td>${escapeHtml(examDate)}</td></tr>`,
    ...(fields.admit_card_date?.value ? [`      <tr><th>Admit Card</th><td>${escapeHtml(isoToIndian(String(fields.admit_card_date.value)))}</td></tr>`] : []),
    ...(fields.correction_last_date?.value ? [`      <tr><th>Correction Last Date</th><td>${escapeHtml(isoToIndian(String(fields.correction_last_date.value)))}</td></tr>`] : []),
    `    </tbody>`,
    `  </table>`,
    `  <h2>Eligibility Criteria &amp; Age Limit</h2>`,
    `  <ul>`,
    `    <li><strong>Educational Qualification:</strong> ${escapeHtml(qualification)}</li>`,
    ...(experience ? [`    <li><strong>Experience:</strong> ${escapeHtml(experience)}</li>`] : []),
    `    <li><strong>Age Limit:</strong> ${escapeHtml(ageLimitText)}</li>`,
    `    <li><strong>Application Fee:</strong> ${escapeHtml(applicationFee)}</li>`,
    ...(fields.exam_pattern?.value ? [`    <li><strong>Exam Pattern:</strong> ${escapeHtml(String(fields.exam_pattern.value))}</li>`] : []),
    ...(fields.negative_marking?.value ? [`    <li><strong>Negative Marking:</strong> ${escapeHtml(String(fields.negative_marking.value))}</li>`] : []),
    `  </ul>`
  );

  if (selectionProcessList.length > 0) {
    htmlSections.push(
      `  <h2>Selection Process</h2>`,
      `  <ol>`,
      ...selectionProcessList.map((step) => `    <li>${escapeHtml(step)}</li>`),
      `  </ol>`
    );
  }

  // How to apply + FAQ, built only from extracted facts (nothing invented).
  const applyUrl = String(fields.official_application_url?.value || '').trim();
  const officialSite = resolveOfficialPortalUrl(input.sourceId, officialNotificationUrl, canonicalSourceUrl);
  const jobPosting = decideJobPosting({
    fields,
    noticeCategory: input.noticeCategory,
    sourceId: input.sourceId,
    officialSite: officialSite || null,
    sourceBodyName: input.sourceBodyName ?? null,
    isNoticeDoc,
    now: input.now,
  });
  if (jobPosting.applicationsClosed) {
    // Expired recruitment: keep the page, say it is closed, drop JobPosting (see job-posting-schema.ts).
    htmlSections.splice(
      3,
      0,
      `  <p class="omnihub-applications-closed"><strong>Applications Closed:</strong> is bharti ki last date (${escapeHtml(lastDate)}) nikal chuki hai. Aage ki update (admit card, result) ke liye official notification dekhein.</p>`
    );
  }

  // Trust box + quick dates/links at the very top of the article (before the lead paragraph).
  const sourceBodyName =
    (input.sourceBodyName || '').trim() || String(fields.organization?.value || '').trim() || null;
  const quickRows: Array<[string, string, string | null]> = [];
  if (fields.application_start_date?.value) quickRows.push(['Apply Start', startDate, null]);
  let closingSoonBadge = '';
  const rawLastIso = String(fields.application_last_date?.value || '').trim();
  if (fields.application_last_date?.value) {
    quickRows.push(['Last Date', lastDate, null]);
    if (!isNoticeDoc && !jobPosting.applicationsClosed && /^\d{4}-\d{2}-\d{2}$/.test(rawLastIso)) {
      const todayIso = todayInIndia(input.now);
      const daysLeft = Math.round((Date.parse(rawLastIso) - Date.parse(todayIso)) / 86400000);
      if (daysLeft === 0) {
        closingSoonBadge = 'Last Day Today! Aaj last date hai.';
      } else if (daysLeft > 0 && daysLeft <= 3) {
        closingSoonBadge = `Closing Soon: Sirf ${daysLeft} din bache`;
      }
    }
  }
  if (fields.exam_date?.value) quickRows.push(['Exam Date', examDate, null]);
  const safeApplyUrl = safeHttpUrl(applyUrl);
  const safeNotificationUrl = safeHttpUrl(officialNotificationUrl);
  const pdfLabel = jobPosting.applicationsClosed ? 'Archived Notice PDF (Closed)' : 'PDF / Notice';
  const hasQuickFacts = quickRows.length > 0 || (safeApplyUrl && !jobPosting.applicationsClosed);
  if (hasQuickFacts && safeNotificationUrl) quickRows.push(['Official Notification', pdfLabel, safeNotificationUrl]);
  if (safeApplyUrl && safeApplyUrl !== safeNotificationUrl && !jobPosting.applicationsClosed) {
    quickRows.push(['Apply Online', 'Official Apply Link', safeApplyUrl]);
  }
  const closingSoonHtml = closingSoonBadge
    ? [`  <p class="omnihub-closing-soon" style="${BOX_BASE_STYLE}border:1px solid #d29922;background:#fff8c5;color:#7a4f01;font-weight:700;">&#9200; ${escapeHtml(closingSoonBadge)}</p>`]
    : [];
  htmlSections.splice(
    2,
    0,
    ...buildVerifiedBoxHtml({
      officialNotificationUrl,
      officialWebsiteUrl: officialSite,
      sourceBodyName,
      verifiedAt: input.verifiedAt ?? null,
      applicationsClosed: jobPosting.applicationsClosed,
    }),
    ...closingSoonHtml,
    ...(hasQuickFacts ? buildQuickDatesLinksHtml(quickRows) : [])
  );

  const hasLast = !!fields.application_last_date?.value;
  const hasVac = fields.total_vacancies?.value !== null && fields.total_vacancies?.value !== undefined;
  const hasQual = qualOk;
  const hasAge = !!(ageMin || ageMax);
  const cleanTitle = recruitmentTitle.replace(/^\s*(?:subject|विषय)\s*[:\-–]+\s*[:\-–]*\s*/i, '');
  if (!isNoticeDoc && kind !== 'WALK_IN' && !isOfflineRecruitment && !jobPosting.applicationsClosed) {
    const steps: string[] = [
      `Official website ${officialSite ? `<a href="${escapeHtml(officialSite)}" target="_blank" rel="noopener">${escapeHtml(officialSite.replace(/^https?:\/\//, ''))}</a>` : ''} par jaayein.`,
      `Official notification PDF dhyan se padhein aur eligibility check karein.`,
      applyUrl ? `<a href="${escapeHtml(applyUrl)}" target="_blank" rel="noopener">Apply Online</a> link par registration karein.` : `Recruitment section me Apply Online link par registration karein.`,
      `Form bharein, photo, signature aur zaroori documents upload karein.`,
      `Application fee (agar lagu ho) jama karein aur form submit karein.`,
      `Submit kiye gaye form ka printout apne paas rakhein.`,
    ];
    if (hasLast) steps.push(`Last date <strong>${escapeHtml(lastDate)}</strong> se pehle apply karein.`);
    htmlSections.push(
      `  <details class="omnihub-accordion" style="margin:16px 0;padding:10px 14px;border:1px solid #d0d7de;border-radius:8px;">`,
      `    <summary style="cursor:pointer;font-weight:600;font-size:17px;">How to Apply</summary>`,
      `    <ol>`,
      ...steps.map((x) => `      <li>${x}</li>`),
      `    </ol>`,
      `  </details>`
    );
  }
  const faq: Array<[string, string]> = [];
  if (hasLast) faq.push([`${cleanTitle} ki last date kya hai?`, `Online apply karne ki last date ${lastDate} hai.`]);
  if (fields.application_start_date?.value) faq.push([`Apply kab se shuru hai?`, `Online application ${startDate} se shuru hai.`]);
  if (hasVac) faq.push([`Kul kitne posts hain?`, `Is bharti me kul ${totalVacancies} posts hain.`]);
  if (hasAge) faq.push([`Age limit kya hai?`, `Age limit ${ageLimitText} hai.`]);
  if (hasQual) faq.push([`Yogyata (qualification) kya chahiye?`, qualification]);
  if (selectionProcessList.length) faq.push([`Selection kaise hoga?`, selectionProcessList.join(', ')]);
  if (fields.exam_date?.value) { const examPast = /^\d{2}\/\d{2}\/\d{4}$/.test(String(examDate)) && isPastDmy(String(examDate)); faq.push(examPast ? [`Exam kab hua tha?`, `Exam ${examDate} ko ho chuka hai.`] : [`Exam kab hai?`, `Exam ${examDate} ko hai.`]); }
  if (applicationFee !== 'As per Official Notification') faq.push([`Application fee kitni hai?`, applicationFee]);
  if (officialSite) faq.push([`Official website kya hai?`, officialSite]);
  if (faq.length >= 2) {
    htmlSections.push(
      `  <details class="omnihub-accordion" style="margin:16px 0;padding:10px 14px;border:1px solid #d0d7de;border-radius:8px;">`,
      `    <summary style="cursor:pointer;font-weight:600;font-size:17px;">FAQ (${faq.length})</summary>`,
      ...faq.map(([q, a]) => `    <p><strong>Q. ${escapeHtml(q)}</strong><br>Ans. ${escapeHtml(a)}</p>`),
      `  </details>`
    );
  }

  const corrigenda = (input.corrigenda || []).filter((c) => c && c.newValue !== undefined && c.newValue !== null);
  if (corrigenda.length > 0) {
    const labelFor = (field: string): string =>
      CORRIGENDUM_FIELD_LABELS[field] || field.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
    const fmt = (v: string | null | undefined): string => (v ? isoToIndian(String(v)) : '—');
    htmlSections.push(
      `  <h2>Corrigendum / Updates</h2>`,
      `  <table class="omnihub-corrigendum-table">`,
      `    <thead><tr><th>Field</th><th>Earlier</th><th>Revised</th><th>Type</th></tr></thead>`,
      `    <tbody>`,
      ...corrigenda.map(
        (c) =>
          `      <tr><td>${escapeHtml(labelFor(c.field))}</td><td>${escapeHtml(fmt(c.oldValue))}</td><td><strong>${escapeHtml(fmt(c.newValue))}</strong></td><td>${escapeHtml(c.amendmentType.replace(/_/g, ' '))}</td></tr>`
      ),
      `    </tbody>`,
      `  </table>`
    );
  }

  const ev = (label: string, key: keyof typeof fields, value: string | null) => {
    const fv = fields[key] as { value?: unknown; evidence?: { page_number?: number | null } } | undefined;
    return { label, value: value || '', page: fv?.value !== null && fv?.value !== undefined && fv?.value !== '' ? fv?.evidence?.page_number ?? null : null };
  };
  htmlSections.push(
    ...buildEvidenceTableHtml(
      [
        ev('Organization', 'organization', organization),
        ev('Advertisement No.', 'advertisement_number', hasValidAdvt ? advtNumber : null),
        ev('Total Vacancies', 'total_vacancies', hasVac ? totalVacancies : null),
        ev('Apply Start', 'application_start_date', fields.application_start_date?.value ? startDate : null),
        ev('Last Date', 'application_last_date', hasLast ? lastDate : null),
        ev('Exam Date', 'exam_date', fields.exam_date?.value ? examDate : null),
        ev('Age Limit', 'age_max', hasAge ? ageLimitText : null),
        ev('Qualification', 'educational_qualification', hasQual && qualification !== 'Refer Official Notification' ? qualification : null),
      ],
      safeHttpUrl(officialNotificationUrl)
    )
  );
  const orgCategoryName = orgLooksBroken && !derivedOrg ? null : organization;
  const isBihar = /BIHAR|-BPSC|-BSSC|-BTSC|-DIST-|-DCOURT-|NIT-PATNA|PATNA/i.test(input.sourceId);
  htmlSections.push(...buildInternalLinksHtml({ siteUrl: site.siteUrl, kind, isBihar, orgSlug: orgCategoryName ? slugifyCategory(orgCategoryName) : null, orgName: orgCategoryName ? shortOrgName(orgCategoryName) : null }));

  const officialPdfRow = jobPosting.applicationsClosed
    ? `      <tr><th>Archived Notification PDF</th><td><a class="omnihub-pdf-archived" href="${escapeHtml(officialNotificationUrl)}" target="_blank" rel="noopener noreferrer">View Archived Notice (Closed)</a></td></tr>`
    : `      <tr><th>Official Notification PDF</th><td><a href="${escapeHtml(officialNotificationUrl)}" target="_blank" rel="noopener noreferrer">Download PDF</a></td></tr>`;

  htmlSections.push(
    `  <h2>Official Links</h2>`,
    `  <table class="omnihub-links-table">`,
    `    <tbody>`,
    officialPdfRow,
    ...(applyUrl && applyUrl !== officialNotificationUrl && !jobPosting.applicationsClosed ? [`      <tr><th>Apply Online</th><td><a href="${escapeHtml(applyUrl)}" target="_blank" rel="noopener noreferrer">Click Here</a></td></tr>`] : []),
    `      <tr><th>Official Website</th><td><a href="${escapeHtml(officialSite || canonicalSourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml((officialSite || canonicalSourceUrl).replace(/^https?:\/\//, ''))}</a></td></tr>`,
    `    </tbody>`,
    `  </table>`,
    `  <p class="omnihub-corrections" style="margin:20px 0 0;padding-top:10px;border-top:1px solid #d0d7de;font-size:14px;color:#57606a;">Galti dikhe? <a href="${escapeHtml(site.correctionsUrl)}" target="_blank" rel="noopener">Humein batayein</a></p>`,
    `</article>`
  );
  if (jobPosting.jsonLd) htmlSections.push(jobPostingScriptTag(jobPosting.jsonLd));
  // Publisher Organization JSON-LD on every post (alongside JobPosting when that is emitted).
  htmlSections.push(
    jobPostingScriptTag(
      buildPublisherOrganizationJsonLd({ name: site.siteName, url: site.siteUrl, logoUrl: site.logoUrl })
    )
  );

  const placeholderRe = /<(?:tr><th>[^<]*<\/th><td>|li><strong>[^<]*<\/strong>\s*)(?:As per Official Notification|Refer Official Notification|As per Official Rules|As per Government Pay Matrix|Not Specified)\s*<\/(?:td><\/tr|li)>/;
  const htmlContent = htmlSections.filter((l) => !placeholderRe.test(l.trim()))
    .join('\n')
    .replace(/<h2>Important Dates<\/h2>\s*<table[^>]*>\s*(?:<tbody>\s*)?(?:<\/tbody>\s*)?<\/table>/g, '')
    .replace(/<h2>Eligibility Criteria &amp; Age Limit<\/h2>\s*<ul>\s*<\/ul>/g, '');

  const sectionCategory = KIND_CATEGORY[kind];
  const isRecruitmentPost = kind === 'RECRUITMENT' || kind === 'WALK_IN';
  const defaultCategories = [
    sectionCategory,
    ...(isRecruitmentPost ? ['Government Jobs'] : []),
    ...(orgCategoryName ? [orgCategoryName] : []),
    // Result / Answer Key / Admit Card / Notice never go into job-listing categories.
    ...(isBihar ? ['Bihar Jobs'] : input.sourceId.includes('JHARKHAND') ? ['Jharkhand Jobs'] : []),
    ...(isRecruitmentPost && !isBihar && !input.sourceId.includes('JHARKHAND')
      ? [input.sourceId.includes('CENTRAL') ? 'Central Government Jobs' : 'State Government Jobs']
      : []),
  ];

  const categoryNames = Array.from(
    new Set(
      (input.categoryNames && input.categoryNames.length > 0
        ? input.categoryNames
        : defaultCategories
      )
        .map((c) => c.trim())
        .filter(Boolean)
    )
  );

  const payloadHash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        externalIdentityKey,
        title: postTitle,
        htmlContent,
        canonicalSourceUrl,
        officialNotificationUrl,
        categoryNames,
      })
    )
    .digest('hex');

  return {
    externalIdentityKey,
    slug: buildSeoSlug(postTitle, externalIdentityKey),
    title: postTitle,
    excerpt,
    htmlContent,
    categoryNames,
    canonicalSourceUrl,
    officialNotificationUrl,
    payloadHash,
    hasJobPosting: Boolean(jobPosting.jsonLd),
    jobPostingStatus: jobPosting.status,
  };
}
