/**
 * Notice-type insights for public posts (result, answer key, admit card, walk-in, general notice).
 * Everything here is read from the official document text or the extracted fields; nothing is
 * invented. When a fact is not found, its row/sentence is simply left out.
 */

export type NoticeKind = 'RESULT' | 'ANSWER_KEY' | 'ADMIT_CARD' | 'WALK_IN' | 'EXAM_SCHEDULE' | 'RECRUITMENT' | 'NOTICE';

const esc = (t: string): string =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Section category names as they exist on the WordPress site. */
export const KIND_CATEGORY: Record<NoticeKind, string> = {
  RESULT: 'Result',
  ANSWER_KEY: 'Answer Key',
  ADMIT_CARD: 'Admit Card',
  WALK_IN: 'Latest Jobs',
  EXAM_SCHEDULE: 'Notice',
  RECRUITMENT: 'Latest Jobs',
  NOTICE: 'Notice',
};

export const KIND_LABEL: Record<NoticeKind, string> = {
  RESULT: 'Result',
  ANSWER_KEY: 'Answer Key',
  ADMIT_CARD: 'Admit Card',
  WALK_IN: 'Walk-in Interview',
  EXAM_SCHEDULE: 'Exam Schedule',
  RECRUITMENT: 'Recruitment',
  NOTICE: 'Official Notice',
};

export function detectNoticeKind(params: {
  noticeCategory?: string | null;
  title: string;
  text: string;
  isNoticeDoc: boolean;
}): NoticeKind {
  const nc = String(params.noticeCategory || '').toUpperCase().replace(/\s+/g, '_');
  if (nc === 'RESULT' || nc === 'RESULTS') return 'RESULT';
  if (nc === 'ANSWER_KEY') return 'ANSWER_KEY';
  if (nc === 'ADMIT_CARD') return 'ADMIT_CARD';
  const head = `${params.title} ${params.text.slice(0, 2500)}`.toLowerCase();
  const title = params.title.toLowerCase();
  const pick = (s: string): NoticeKind | null => {
    if (/answer\s*key|response\s*sheet|उत्तर\s*कुंजी/.test(s)) return 'ANSWER_KEY';
    if (/\bresult\b|qualified|shortlisted|merit\s*list|परिणाम|marks\s*of\s*(?:qualified|candidates)/.test(s)) return 'RESULT';
    if (/admit\s*card|e-?admit|call\s*letter|प्रवेश\s*पत्र/.test(s)) return 'ADMIT_CARD';
    if (/walk[\s-]*in/.test(s)) return 'WALK_IN';
    if (/exam(?:ination)?\s*(?:schedule|calendar|programme|program)|date\s*sheet/.test(s)) return 'EXAM_SCHEDULE';
    return null;
  };
  const byTitle = pick(title);
  if (byTitle) return byTitle;
  if (!params.isNoticeDoc) return 'RECRUITMENT';
  return pick(head) || (/recruitment|vacanc|applications?\s+(?:are\s+)?invited|bharti|भर्ती/.test(head) ? 'RECRUITMENT' : 'NOTICE');
}

/** Replaces PDF font-encoding ligatures (e.g. Ɵ -> ti, ﬁ -> fi) and drops replacement chars while preserving HTML/newlines. */
export function normalizePdfLigatures(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw)
    .replace(/[\u019f\u0275]/gi, 'ti')
    .replace(/\ufb01/g, 'fi')
    .replace(/\ufb02/g, 'fl')
    .replace(/\ufb00/g, 'ff')
    .replace(/\ufb03/g, 'ffi')
    .replace(/\ufb04/g, 'ffl')
    .replace(/\uFFFD/g, '');
}

/** Normalizes PDF-extracted titles/labels without dropping short valid strings. */
export function normalizePdfText(raw: string | null | undefined): string {
  if (!raw) return '';
  return normalizePdfLigatures(raw)
    .replace(/\bwalk\s*-\s*in\s*:\s*interview\b/gi, 'Walk-in Interview')
    .replace(/\bwalk\s*-\s*in\b/gi, 'Walk-in')
    .replace(/\s+/g, ' ')
    .replace(/[:\-–\s]+$/, '')
    .trim();
}

/** Returns false for placeholders, OCR garbage, or bare 1-2 digit numbers (e.g. "2") mistakenly parsed as Advt No. */
export function isValidAdvtNumber(raw: string | null | undefined): boolean {
  const s = normalizePdfText(raw);
  if (!s || s.length < 2) return false;
  if (/^(?:not specified|refer official|n\/?a|nil|none|null|undefined|-+)$/i.test(s)) return false;
  if (/refer official|not specified/i.test(s)) return false;
  // Bare 1-2 digit integers without separators or letters are never real advertisement numbers.
  if (/^\d{1,2}$/.test(s)) return false;
  if (!/[A-Za-z0-9]/.test(s)) return false;
  return true;
}

/** Drops OCR noise: lines with too few letters, stray symbols, repeated punctuation. */
export function cleanOcrText(raw: string | null | undefined): string {
  if (!raw) return '';
  const s = normalizePdfLigatures(raw)
    .replace(/[|~^_`{}\[\]<>\\]+/g, ' ')
    .replace(/([.,;:\-])\1{2,}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  const letters = (s.match(/[A-Za-z\u0900-\u097F]/g) || []).length;
  if (letters / s.length < 0.55) return '';
  // Single-letter word soup ("a e i r t") is OCR garbage.
  const words = s.split(' ');
  const tiny = words.filter((w) => /^[A-Za-z]$/.test(w)).length;
  if (words.length >= 5 && tiny / words.length > 0.4) return '';
  return s;
}

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};
const DATE_RE = String.raw`(\d{1,2})(?:st|nd|rd|th)?[.\-\/ ](\d{1,2}|jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)[.\-\/, ]+(20\d\d|\d\d(?![\d.\-\/]))`;

function toDmy(d: string, m: string, y: string): string | null {
  if (y.length === 2) { if (/^\d+$/.test(m)) return null; y = `20${y}`; }
  const mm = /^\d+$/.test(m) ? m.padStart(2, '0') : MONTHS[m.slice(0, 3).toLowerCase()];
  const dd = d.padStart(2, '0');
  if (!mm || Number(dd) < 1 || Number(dd) > 31 || Number(mm) > 12) return null;
  return `${dd}/${mm}/${y}`;
}

function datesIn(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(new RegExp(DATE_RE, 'gi'))) {
    const d = toDmy(m[1], m[2], m[3]);
    if (d) out.push(d);
  }
  return out;
}

/** Finds the sentence-ish window around a keyword. */
function windowsAround(text: string, re: RegExp, span = 260): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))) {
    const i = m.index ?? 0;
    out.push(text.slice(Math.max(0, i - 60), i + span));
    if (out.length >= 4) break;
  }
  return out;
}

export interface NoticeFacts {
  responseStart?: string;
  responseEnd?: string;
  department?: string;
  salary?: string;
  qualificationText?: string;
  objectionStart?: string;
  objectionEnd?: string;
  objectionFee?: string;
  qualifiedCount?: string;
  nextStage?: string;
  interviewDate?: string;
  reportingTime?: string;
  venue?: string;
  submissionMode?: string;
  submissionAddress?: string;
  envelopeSubject?: string;
  requiredDocuments?: string[];
  offlineFeeMode?: string;
  examDates?: string[];
  noticeDate?: string;
}

const NEXT_STAGES: Array<[RegExp, string]> = [
  [/skill\s*test/i, 'Skill Test'],
  [/typing\s*test/i, 'Typing Test'],
  [/paper[\s-]*(?:ii|2)\b/i, 'Paper II'],
  [/tier[\s-]*(?:ii|2)\b/i, 'Tier II'],
  [/\b(?:pet|pst|physical\s*(?:endurance|standard|efficiency))/i, 'PET / PST (Physical Test)'],
  [/document\s*verification|\bdv\b/i, 'Document Verification (DV)'],
  [/medical\s*exam/i, 'Medical Examination'],
  [/\binterview\b|personality\s*test/i, 'Interview'],
];

const OFFLINE_DOC_RULES: Array<[RegExp, string]> = [
  [/\b(?:application\s+form|prescribed\s+(?:format|proforma)|duly\s+filled\s+form)\b|निर्धारित\s+प्रपत्र|आवेदन\s+पत्र/iu, 'Duly filled official Application Form / Proforma (PDF ke saath print karein)'],
  [/\b(?:self[\s-]*attested|attested\s+cop(?:y|ies)|photocop(?:y|ies)|xerox)\b|स्व[\s-]*अभिप्रमाणित/iu, 'Original certificates aur unki self-attested photocopies'],
  [/\b(?:mark\s*sheet|educational\s+(?:qualification|certificate)|degree|diploma|matric|10th|12th|graduation|post\s*graduation)\b|शैक्षणिक\s+योग्यता|अंक\s*पत्र/iu, 'Educational qualification marksheets & degree/diploma certificates'],
  [/\b(?:passport\s*size|recent\s+colou?r(?:ed)?\s+photo|photographs?)\b|पासपोर्ट\s+साइज\s+फोटो/iu, 'Recent passport-size colour photographs'],
  [/\b(?:aadha?r|pan\s+card|voter\s*id|driving\s+licen[cs]e|photo\s+id|identity\s+proof|id\s+proof)\b|पहचान\s+पत्र|आधार/iu, 'Valid photo ID proof (Aadhaar / PAN / Voter ID / DL)'],
  [/\b(?:caste\s+certificate|category\s+certificate|sc\/?st|obc|ebc|ews\s+certificate|non[\s-]*creamy\s+layer)\b|जाति\s+प्रमाण\s*पत्र/iu, 'Caste / Category certificate (SC / ST / OBC / EBC / EWS, agar lagu ho)'],
  [/\b(?:domicile|residential\s+certificate|residence\s+certificate|permanent\s+resident)\b|निवास\s+प्रमाण\s*पत्र|आवासीय/iu, 'Domicile / Residence certificate (agar lagu ho)'],
  [/\b(?:experience\s+certificate|work\s+experience|service\s+certificate)\b|अनुभव\s+प्रमाण\s*पत्र/iu, 'Experience / Service certificates'],
  [/\b(?:bio[\s-]*data|curriculum\s+vitae|\bcv\b|resume)\b/iu, 'Updated Bio-data / Resume (CV)'],
  [/\b(?:no\s+objection\s+certificate|\bnoc\b)\b|अनापत्ति\s+प्रमाण\s*पत्र/iu, 'No Objection Certificate (NOC) — agar pehle se naukri me hain'],
  [/\b(?:medical\s+council|nmc|mci|nursing\s+council|bar\s+council|registration\s+certificate)\b/iu, 'Relevant Council Registration Certificate'],
  [/\b(?:demand\s+draft|bank\s+draft|\bdd\b|postal\s+order|\bipo\b|fee\s+receipt|challan)\b|डिमांड\s+ड्राफ्ट/iu, 'Fee Demand Draft (DD) / Postal Order / Payment receipt'],
  [/\b(?:date\s+of\s+birth\s+proof|birth\s+certificate|age\s+proof|matriculation\s+certificate)\b|जन्म\s+तिथि\s+प्रमाण/iu, 'Date of Birth proof (10th certificate / Birth certificate)'],
  [/\b(?:self[\s-]*addressed\s+(?:stamped\s+)?envelope|stamped\s+envelope)\b|स्व[\s-]*पता\s+लिखा\s+लिफाफा/iu, 'Self-addressed stamped envelope (agar notice me maanga gaya ho)'],
];

/** Extracts strictly grounded offline/walk-in submission details from PDF text (never invents). */
export function extractOfflineApplicationDetails(rawText: string): Partial<NoticeFacts> {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  const out: Partial<NoticeFacts> = {};
  if (!text) return out;

  const modes: string[] = [];
  if (/walk[\s-]*in|साक्षात्कार/iu.test(text)) modes.push('Walk-In Interview');
  if (/speed\s+post|स्पीड\s+पोस्ट/iu.test(text)) modes.push('Speed Post');
  if (/registered\s+post|पंजीकृत\s+डाक/iu.test(text)) modes.push('Registered Post');
  if (/\bby\s+hand\b|व्यक्तिगत\s+रूप\s+से|स्वयं\s+जमा/iu.test(text)) modes.push('By Hand');
  if (/\bby\s+(?:post|ordinary\s+post)\b|डाक\s+द्वारा/iu.test(text) && !modes.some((m) => m.includes('Post'))) {
    modes.push('By Post');
  }
  if (modes.length) out.submissionMode = modes.join(' / ');

  const addrMatch = /(?:send\s+(?:their\s+)?(?:duly\s+filled\s+)?application(?:s|\s+form)?(?:\s+(?:by\s+(?:speed|registered|ordinary)?\s*post|by\s+hand))?\s+(?:to|at)|applications?\s+(?:should|must|may)\s+(?:be\s+)?(?:sent|submitted|addressed)(?:\s+(?:by\s+(?:speed|registered|ordinary)?\s*post|by\s+hand))?\s+(?:to|at)|submit\s+(?:at|to)\s+(?:the\s+)?office\s+of|address\s+for\s+submission\s*[:\-]|report\s+(?:at|to)\s*[:\-]?|venue\s*[:\-])\s*([^;]{12,180}?(?:\b\d{6}\b|\.(?=\s|$)|(?=\s+(?:on\s+or\s+before|latest\s+by|along\s+with|with\s+all|super\s*scribed|the\s+envelope))))/i.exec(text);
  if (addrMatch && addrMatch[1]) {
    const cleaned = cleanOcrText(addrMatch[1].replace(/[.,;:\s]+$/, ''));
    if (cleaned && cleaned.length >= 10) out.submissionAddress = cleaned;
  }

  const repMatch = /(?:reporting|registration)\s*time\s*[:\-]?\s*(\d{1,2}[:.]\d{2}\s*(?:a\.?m\.?|p\.?m\.?|hrs)?(?:\s*(?:to|-)\s*\d{1,2}[:.]\d{2}\s*(?:a\.?m\.?|p\.?m\.?|hrs)?)?)/i.exec(text);
  if (repMatch) out.reportingTime = repMatch[1].toUpperCase().replace(/\./g, '').trim();

  const envMatch = /(?:superscribed?\s+(?:as|with)|envelope\s+(?:should|must)\s+be\s+superscribed(?:\s+as|\s+with)?|mention(?:ed)?\s+on\s+(?:the\s+)?top\s+of\s+(?:the\s+)?envelope)\s*[:\-]?\s*["'“‘]?([^"'”’.;]{6,120})/i.exec(text);
  if (envMatch && envMatch[1]) {
    const cleaned = cleanOcrText(envMatch[1]);
    if (cleaned && cleaned.length >= 6) out.envelopeSubject = cleaned;
  }

  const feeMatch = /((?:demand\s+draft|bank\s+draft|indian\s+postal\s+order|\bipo\b|neft|rtgs)(?:(?!(?<!\b(?:rs|no|dr|mr|ms|sr|jr))\.\s|\.$|;).){0,180})/i.exec(text);
  if (feeMatch && feeMatch[1] && /(?:rs\.?\s*[\d,]|₹\s*[\d,]|inr\s*[\d,]|favou?r\s+of|payable\s+at)/i.test(feeMatch[1])) {
    const cleaned = cleanOcrText(feeMatch[1].replace(/[.,;:\s]+$/, ''));
    if (cleaned) out.offlineFeeMode = cleaned;
  }

  const docs: string[] = [];
  for (const [re, label] of OFFLINE_DOC_RULES) {
    if (re.test(text)) docs.push(label);
  }
  if (docs.length) out.requiredDocuments = docs;

  return out;
}

export function extractNoticeFacts(kind: NoticeKind, rawText: string): NoticeFacts {
  const text = rawText.replace(/\s+/g, ' ');
  const f: NoticeFacts = {};
  if (!text) return f;

  if (kind === 'ANSWER_KEY') {
    const D = DATE_RE;
    const win = new RegExp(String.raw`(?:representation|objection|challenge)s?[^]{0,260}?from\s+${D}[^]{0,60}?(?:to|till|upto|up\s+to)\s+${D}`, 'i').exec(text);
    if (win) {
      f.objectionStart = toDmy(win[1], win[2], win[3]) || undefined;
      f.objectionEnd = toDmy(win[4], win[5], win[6]) || undefined;
    } else {
      for (const w of windowsAround(text, /(?:representation|objection|challenge)s?\s+(?:against|may|can|should|will|window|last)/i, 320)) {
        const ds = datesIn(w);
        if (ds.length >= 2) { f.objectionStart = ds[0]; f.objectionEnd = ds[1]; break; }
      }
    }
    const resp = new RegExp(String.raw`(?:response\s*sheet|answer\s*key)[^]{0,220}?(?:available|accessed|log\s*in)[^]{0,80}?from\s+${D}[^]{0,60}?(?:to|till|upto)\s+${D}`, 'i').exec(text);
    if (resp) {
      f.responseStart = toDmy(resp[1], resp[2], resp[3]) || undefined;
      f.responseEnd = toDmy(resp[4], resp[5], resp[6]) || undefined;
      if (!f.objectionEnd) { f.objectionStart = f.responseStart; f.objectionEnd = f.responseEnd; }
    }
    const fee = /(?:rs\.?|₹|inr)\s*(\d{2,4})\s*\/?-?\s*(?:\([^)]{0,40}\)\s*)?(?:per|for\s+each|for\s+every)\s+(question|answer|objection|response)/i.exec(text);
    if (fee) f.objectionFee = `₹${fee[1]} per ${fee[2].toLowerCase()}`;
  }

  if (kind === 'RESULT') {
    const q = /(\d[\d,]{0,7})\s+(?:\(.*?\)\s+)?candidates?\s+(?:have\s+been\s+|has\s+been\s+|are\s+|were\s+)?(?:declared\s+)?(?:qualified|shortlisted|selected|recommended)/i.exec(text);
    if (q && Number(q[1].replace(/,/g, '')) > 0) f.qualifiedCount = q[1];
    const near = windowsAround(text, /qualif|shortlist|provisionally|next\s+stage|appear\s+in/i, 400).join(' ');
    for (const [re, label] of NEXT_STAGES) {
      if (re.test(near)) { f.nextStage = label; break; }
    }
  }

  if (kind === 'WALK_IN') {
    // Only dates AFTER the walk-in/interview keyword (the letterhead "Date:" is the notice date).
    for (const m of text.matchAll(/date\s+of\s+(?:walk[\s-]*in|interview)|(?:interview|walk[\s-]*in)[^.;]{0,60}?(?:has\s+been\s+|is\s+|will\s+be\s+)?(?:fixed|scheduled|held|conducted)\s+on|walk[\s-]*in[\s-]*interview\s+on/gi)) {
      const ds = datesIn(text.slice(m.index ?? 0, (m.index ?? 0) + 160));
      if (ds.length) { f.interviewDate = ds[0]; break; }
    }
    const t = /(?:reporting|registration)\s*time\s*[:\-]?\s*(\d{1,2}[:.]\d{2}\s*(?:a\.?m\.?|p\.?m\.?|hrs)?)/i.exec(text);
    if (t) f.reportingTime = t[1].toUpperCase().replace(/\./g, '');
    const v = /venue\s*[:\-]\s*([^.;]{8,140})/i.exec(text);
    if (v) { const cv = cleanOcrText(v[1]); if (cv) f.venue = cv; }
    const dep = /department\s+of\s+([A-Z][A-Za-z&,\s]{3,60}?)(?:\s+will|\s+at|\s+is|[.,;])/i.exec(text);
    if (dep) f.department = dep[1].replace(/\s+/g, ' ').trim();
    const sal = /(?:remuneration|salary|honorarium|emoluments?)[^.]{0,40}?(?:rs\.?|₹|inr)\s*([\d,]+(?:\.\d+)?)\s*(?:\/-)?\s*(per\s+(?:month|day|lecture|class))?/i.exec(text);
    if (sal) f.salary = `₹${Number(sal[1].replace(/,/g, '')).toLocaleString('en-IN')}${sal[2] ? ' ' + sal[2].toLowerCase() : ''}`;
    const q = /qualification\s*[:\-]\s*([^]{20,320}?\.)(?=\s+[A-Z][a-z])(?:\s+The\s+candidates\s+who[^]*?\.(?=\s+[A-Z][a-z]|\s*$))?/i.exec(text);
    if (q) { const cq = cleanOcrText(q[0].replace(/^qualification\s*[:\-]\s*/i, '')); if (cq && /ph\.?\s*d|degree|graduat|post\s*graduat|m\.?\s*tech|b\.?\s*tech|diploma|master|bachelor/i.test(cq)) f.qualificationText = cq; }
    const offline = extractOfflineApplicationDetails(text);
    Object.assign(f, {
      ...offline,
      reportingTime: f.reportingTime || offline.reportingTime,
      venue: f.venue || offline.submissionAddress,
    });
  }

  if (kind === 'EXAM_SCHEDULE' || kind === 'ADMIT_CARD') {
    const ds = windowsAround(text, /exam(?:ination)?\s+(?:will\s+be\s+)?(?:held|conducted|scheduled)|date\s+of\s+exam/i, 260).flatMap(datesIn);
    if (ds.length) f.examDates = Array.from(new Set(ds)).slice(0, 4);
  }

  const nd = /(?:dated?|दिनांक)\s*[:\-]?\s*(\d{1,2}[.\-\/]\d{1,2}[.\-\/]20\d\d)/i.exec(text.slice(0, 1500));
  if (nd) {
    const p = nd[1].split(/[.\-\/]/);
    const d = toDmy(p[0], p[1], p[2]);
    if (d) {
      const [dd, mm, yy] = d.split('/').map(Number);
      const age = (Date.now() - Date.UTC(yy, mm - 1, dd)) / 86400000;
      if (age >= -1 && age <= 120) f.noticeDate = d;
    }
  }
  return f;
}

export function isPastDmy(dmy: string): boolean {
  const [d, m, y] = dmy.split('/').map(Number);
  const todayIst = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` < todayIst;
}

/** Notice-specific "what it means / what to do" sections, built from found facts. */
export function buildNoticeSectionsHtml(params: {
  kind: NoticeKind;
  facts: NoticeFacts;
  organization: string;
  noticeTitle: string;
  officialSite: string;
  notificationUrl: string;
  totalVacancies?: string | null;
  advtNumber?: string | null;
  payScale?: string | null;
}): string[] {
  const { kind, facts, organization, officialSite } = params;
  const siteLink = officialSite
    ? `<a href="${esc(officialSite)}" target="_blank" rel="noopener">${esc(officialSite.replace(/^https?:\/\//, ''))}</a>`
    : 'official website';
  const pdfLink = params.notificationUrl
    ? `<a href="${esc(params.notificationUrl)}" target="_blank" rel="noopener">official PDF</a>`
    : 'official PDF';
  const rows: Array<[string, string]> = [
    ['Organization', organization],
    ['Official Notice Title', params.noticeTitle],
    ['Update Type', KIND_LABEL[kind]],
  ];
  if (params.advtNumber && !/not specified|refer official/i.test(params.advtNumber)) {
    rows.push(['Advertisement No.', params.advtNumber]);
  }
  if (params.payScale && !/pay matrix|not specified|official notification/i.test(params.payScale)) {
    rows.push(['Pay Scale / Salary', params.payScale]);
  }
  if (facts.noticeDate) rows.push(['Notice Date', facts.noticeDate]);
  if (facts.qualifiedCount) rows.push(['Qualified / Shortlisted', `${facts.qualifiedCount} candidates`]);
  if (facts.nextStage) rows.push(['Next Stage', facts.nextStage]);
  if (facts.objectionStart && facts.objectionEnd) rows.push(['Objection Window', `${facts.objectionStart} se ${facts.objectionEnd} tak`]);
  else if (facts.objectionEnd) rows.push(['Objection Last Date', facts.objectionEnd]);
  if (facts.objectionEnd && isPastDmy(facts.objectionEnd)) rows.push(['Objection Status', 'Band ho chuki hai (Closed)']);
  if (facts.objectionFee) rows.push(['Objection Fee', facts.objectionFee]);
  if (facts.responseStart && facts.responseEnd) rows.push(['Response Sheet Available', `${facts.responseStart} se ${facts.responseEnd} tak`]);
  if (facts.department) rows.push(['Department', facts.department]);
  if (facts.salary) rows.push(['Salary / Remuneration', facts.salary]);
  if (facts.qualificationText) rows.push(['Qualification', tidyLongValue(facts.qualificationText)]);
  if (kind === 'WALK_IN') {
    rows.push(['Interview Date', facts.interviewDate || 'Official PDF me di gayi schedule table dekhein']);
    rows.push(['Vacancy', params.totalVacancies && String(params.totalVacancies).trim() ? String(params.totalVacancies).trim() : NOT_IN_NOTICE]);
    rows.push(['Age Limit', NOT_IN_NOTICE]);
    rows.push(['Last Date', 'Online form nahi; seedha walk-in interview']);
  }
  if (facts.reportingTime) rows.push(['Reporting Time', facts.reportingTime]);
  if (facts.venue) rows.push(['Venue', facts.venue]);
  if (facts.examDates?.length) rows.push(['Exam Date(s)', facts.examDates.join(', ')]);

  const out: string[] = [
    `  <h2>${esc(KIND_LABEL[kind])} – Key Details</h2>`,
    `  <table class="omnihub-overview-table">`,
    `    <tbody>`,
    ...rows.map(([k, v]) => `      <tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`),
    `    </tbody>`,
    `  </table>`,
  ];

  let steps: string[] = [];
  if (kind === 'RESULT') {
    out.push(
      `  <h2>Result me kya hai?</h2>`,
      `  <p>${esc(organization)} ne is notice ke saath result / shortlist jaari kiya hai.` +
        (facts.qualifiedCount ? ` Kul <strong>${esc(facts.qualifiedCount)}</strong> candidates qualify/shortlist hue hain.` : '') +
        (facts.nextStage ? ` Qualified candidates ka agla stage <strong>${esc(facts.nextStage)}</strong> hai.` : '') +
        `</p>`
    );
    steps = [
      `${pdfLink} kholein aur Ctrl+F (mobile pe "Find in page") se apna Roll Number / Name search karein.`,
      `Naam/Roll number list me hai to aap ${facts.nextStage ? esc(facts.nextStage) : 'agle stage'} ke liye qualified hain.`,
      `Agle stage ki date, admit card aur zaroori documents ki jaankari ke liye ${siteLink} regularly check karein.`,
      `Marks / cut-off alag notice me aate hain; jaari hone par yahi post update hogi.`,
    ];
    out.push(`  <h2>Candidates ko ab kya karna hai</h2>`);
  } else if (kind === 'ANSWER_KEY') {
    steps = [
      `${siteLink} par jaayein aur Answer Key / Response Sheet link kholein.`,
      `Apne Roll Number / Registration ID aur password (DOB) se login karein.`,
      `Response Sheet download karein aur har sawaal ka apna answer official answer key se milayein.`,
      `Kisi answer par aapatti ho to "Submit Objection / Challenge" option se objection darj karein` +
        (facts.objectionFee ? ` (fee: <strong>${esc(facts.objectionFee)}</strong>, online payment).` : ' (fee aur tareeka official notice ke anusaar).'),
      facts.objectionEnd && isPastDmy(facts.objectionEnd)
        ? `Objection window <strong>${esc(facts.objectionEnd)}</strong> ko band ho chuki hai; ab final answer key aur result ka intezaar karein.`
        : facts.objectionEnd
        ? `Objection <strong>${esc(facts.objectionEnd)}</strong> tak hi submit hoga; uske baad link band ho jaayega.`
        : `Objection ki last date ${pdfLink} me di gayi hai; deadline ke baad objection nahi hoga.`,
      `Apni response sheet ka printout/PDF save rakhein. Final answer key aur result baad me jaari honge.`,
    ];
    out.push(`  <h2>Response Sheet dekhne aur Objection darj karne ka tareeka</h2>`);
  } else if (kind === 'ADMIT_CARD') {
    steps = [
      `${siteLink} par Admit Card link kholein.`,
      `Registration ID / Roll Number aur DOB/password daal kar login karein.`,
      `Admit card download karke naam, photo, exam centre aur reporting time check karein.`,
      `Exam ke din admit card ke saath ek original photo ID le kar jaayein.`,
    ];
    out.push(`  <h2>Admit Card kaise download karein</h2>`);
  } else if (kind === 'WALK_IN') {
    steps = [
      `${pdfLink} me di gayi eligibility dhyan se padhein.`,
      `Bhara hua application form (agar diya ho), original certificates aur unki self-attested copies saath le jaayein.`,
      facts.interviewDate
        ? `<strong>${esc(facts.interviewDate)}</strong> ko${facts.reportingTime ? ` ${esc(facts.reportingTime)} tak` : ''} venue par report karein.`
        : `Notice me di gayi date aur time par venue par report karein.`,
    ];
    out.push(`  <h2>Walk-in Interview me kaise shamil ho</h2>`);
  } else if (kind === 'EXAM_SCHEDULE' || kind === 'NOTICE') {
    steps = [
      `${pdfLink} poora padhein; isme di gayi tareekhein aur nirdesh hi final hain.`,
      `Aage ki update ke liye ${siteLink} check karte rahein.`,
    ];
    out.push(`  <h2>Candidates ke liye zaroori baatein</h2>`);
  }
  if (steps.length) out.push(`  <ol>`, ...steps.map((s) => `    <li>${s}</li>`), `  </ol>`);
  return out;
}

/**
 * Renders a plain-language Offline / Walk-In guide built strictly from facts extracted from the PDF.
 * Emits nothing if no grounded offline details were extracted.
 */
export function buildOfflineDetailsSectionHtml(params: {
  facts: NoticeFacts;
  kind: NoticeKind;
  notificationUrl: string;
  includeSteps?: boolean;
}): string[] {
  const { facts, kind } = params;
  const rows: Array<[string, string]> = [];
  if (facts.submissionMode) rows.push(['Form Jama / Mode', facts.submissionMode]);
  const where = facts.venue || facts.submissionAddress;
  if (where) rows.push([kind === 'WALK_IN' ? 'Interview Venue (Kahan Jana Hai)' : 'Form Bhejne ka Pata (Address)', where]);
  if (facts.reportingTime) rows.push(['Reporting Time', facts.reportingTime]);
  if (facts.envelopeSubject) rows.push(['Lifafe Par Kya Likhein', facts.envelopeSubject]);
  if (facts.offlineFeeMode) rows.push(['Fee / Payment Mode', facts.offlineFeeMode]);

  const docs = facts.requiredDocuments || [];
  if (rows.length === 0 && docs.length === 0) return [];

  const pdfLink = params.notificationUrl
    ? `<a href="${esc(params.notificationUrl)}" target="_blank" rel="noopener noreferrer">Official PDF</a>`
    : 'Official PDF';
  const out: string[] = [
    `  <h2>${kind === 'WALK_IN' ? 'Walk-In Venue &amp; Documents Checklist' : 'Offline Form Guide (Kahan, Kaise Aur Kya Documents)'}</h2>`,
  ];
  if (rows.length) {
    out.push(
      `  <table class="omnihub-offline-table">`,
      `    <tbody>`,
      ...rows.map(([k, v]) => `      <tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`),
      `    </tbody>`,
      `  </table>`
    );
  }
  if (docs.length) {
    out.push(
      `  <h3>Zaroori Documents Checklist (PDF ke anusaar)</h3>`,
      `  <ul class="omnihub-docs-list">`,
      ...docs.map((d) => `    <li>${esc(d)}</li>`),
      `  </ul>`
    );
  }
  if (params.includeSteps) {
    const steps: string[] = [
      `${pdfLink} download karke usme diya gaya Application Form / Proforma print karein.`,
      `Form ko saaf handwriting me bharein aur sabhi zaroori documents ki self-attested photocopy lagayein.`,
      facts.envelopeSubject ? `Lifafe (envelope) ke upar saaf likhein: <strong>${esc(facts.envelopeSubject)}</strong>.` : `Lifafe ke upar post ka naam aur Advt No. saaf likhein.`,
      where
        ? `Bhara hua form <strong>${esc(facts.submissionMode || 'Speed Post / By Hand')}</strong> se is pate par bhejein: <strong>${esc(where)}</strong>.`
        : `Bhara hua form official PDF me diye gaye address par last date se pehle bhejein.`,
    ];
    out.push(`  <h3>Form Fill aur Submit karne ka Aasaan Tareeka</h3>`, `  <ol>`, ...steps.map((s) => `    <li>${s}</li>`), `  </ol>`);
  }
  return out;
}

/** Visible evidence table: each fact with the PDF page it was read from. */
export function buildEvidenceTableHtml(
  items: Array<{ label: string; value: string; page?: number | null }>,
  notificationUrl: string
): string[] {
  const rows = items.filter((i) => i.value && i.page);
  if (rows.length < 2) return [];
  const link = (p: number) =>
    notificationUrl ? `<a href="${esc(notificationUrl)}#page=${p}" target="_blank" rel="noopener">Page ${p}</a>` : `Page ${p}`;
  return [
    `  <details class="omnihub-accordion" style="margin:16px 0;padding:10px 14px;border:1px solid #d0d7de;border-radius:8px;">`,
    `    <summary style="cursor:pointer;font-weight:600;font-size:17px;">Source Verification (Official PDF se &middot; ${rows.length} facts)</summary>`,
    `    <table class="omnihub-evidence-table">`,
    `      <thead><tr><th>Detail</th><th>Value</th><th>PDF Page</th></tr></thead>`,
    `      <tbody>`,
    ...rows.map((r) => `        <tr><td>${esc(r.label)}</td><td>${esc(r.value.length > 90 ? r.value.slice(0, 88) + '…' : r.value)}</td><td>${link(r.page as number)}</td></tr>`),
    `      </tbody>`,
    `    </table>`,
    `  </details>`,
  ];
}

/** Internal links to the matching section, state section and useful tools on the site. */
export function buildInternalLinksHtml(params: { siteUrl: string; kind: NoticeKind; isBihar: boolean; orgSlug?: string | null; orgName?: string | null }): string[] {
  const base = params.siteUrl.replace(/\/+$/, '');
  const links: Array<[string, string]> = [];
  const sec: Record<NoticeKind, [string, string]> = {
    RESULT: ['result', 'Sabhi Latest Results'],
    ANSWER_KEY: ['answer-key', 'Sabhi Answer Keys'],
    ADMIT_CARD: ['admit-card', 'Sabhi Admit Cards'],
    WALK_IN: ['latest-jobs', 'Latest Sarkari Jobs'],
    EXAM_SCHEDULE: ['latest-jobs', 'Latest Sarkari Updates'],
    RECRUITMENT: ['latest-jobs', 'Latest Sarkari Jobs'],
    NOTICE: ['latest-jobs', 'Latest Sarkari Updates'],
  };
  const [slug, label] = sec[params.kind];
  links.push([`${base}/category/${slug}/`, label]);
  if (params.kind !== 'RECRUITMENT' && params.kind !== 'WALK_IN') links.push([`${base}/category/latest-jobs/`, 'Latest Sarkari Jobs']);
  if (params.orgSlug && params.orgName) links.push([`${base}/category/${params.orgSlug}/`, `${params.orgName} ki sabhi updates`]);
  if (params.isBihar) links.push([`${base}/category/bihar-jobs/`, 'Bihar Govt Jobs']);
  if (params.kind === 'RECRUITMENT' || params.kind === 'WALK_IN') links.push([`${base}/age-calculator/`, 'Age Calculator – apni umar check karein']);
  const uniq = Array.from(new Map(links.map((l) => [l[0], l])).values());
  return [
    `  <h2>Related Links</h2>`,
    `  <ul class="omnihub-internal-links">`,
    ...uniq.map(([u, t]) => `    <li><a href="${esc(u)}">${esc(t)}</a></li>`),
    `  </ul>`,
  ];
}

export function slugifyCategory(name: string): string {
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

const ORG_SHORT: Array<[RegExp, string]> = [
  [/staff\s+selection\s+commission/i, 'SSC'],
  [/union\s+public\s+service\s+commission/i, 'UPSC'],
  [/bihar\s+public\s+service\s+commission/i, 'BPSC'],
  [/bihar\s+staff\s+selection\s+commission/i, 'BSSC'],
  [/railway\s+recruitment\s+board/i, 'RRB'],
  [/uttar\s+pradesh\s+public\s+service/i, 'UPPSC'],
  [/national\s+institute\s+of\s+technology,?\s+patna|nit\s+patna/i, 'NIT Patna'],
];

export function shortOrgName(org: string): string {
  for (const [re, s] of ORG_SHORT) if (re.test(org)) return s;
  return org;
}

/** Readable public title from an official subject line. */
export function buildFriendlyTitle(params: { organization: string; rawTitle: string; kind: NoticeKind; advt?: string | null; nextStage?: string | null }): string {
  const org = shortOrgName(params.organization);
  let t = cleanOcrText(params.rawTitle) || params.rawTitle;
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (letters.length > 8 && letters === letters.toUpperCase()) {
    t = t.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase())
      .replace(/\b(Of|In|The|For|And|To|At|On|By|With|From)\b/g, (w) => w.toLowerCase())
      .replace(/\b(Ssc|Upsc|Bpsc|Bssc|Rrb|Nit|Capf|Cgl|Chsl|Mts|Gd|Je|Si|Ldce|Udc|Ssa|Ii|Iii|Iv|Cbt|Pet|Pst|Dv)\b/g, (w) => w.toUpperCase());
    t = t.charAt(0).toUpperCase() + t.slice(1);
  }
  if (params.kind === 'WALK_IN') {
    const w = /recruitment\s+of\s+(.+?)(?:\s+(?:in|at)\s+the\s+department\s+of\s+(.+?))?\s*$/i.exec(t.replace(/\s*[-–:]*\s*(?:reg\.?|regarding\.?)\s*$/i, ''));
    if (w) return `${org} ${w[1].trim()}${w[2] ? ` (${w[2].trim()})` : ''} Walk-in Interview`.slice(0, 120);
  }
  // Notices: "<action> of <document> of <Exam Name YYYY>" -> "<Exam Name YYYY> <Kind> Jaari".
  if (params.kind !== 'RECRUITMENT') {
    const em = /\b(?:Examination|Exam)\b[,\s-]*(?:\(?20\d\d(?:-\d{2,4})?\)?)?(?:\s*\((?:Paper|Tier|Stage)[^)]*\))?/.exec(t);
    let exam: [string, string] | null = null;
    if (em) {
      let pre = t.slice(0, em.index);
      const cuts = [...pre.matchAll(/\b(?:of|for|regarding)\s+(?:the\s+)?/gi)];
      if (cuts.length) { const c = cuts[cuts.length - 1]; pre = pre.slice((c.index ?? 0) + c[0].length); }
      pre = pre.replace(/^(?:[a-z][\w-]*\s+)+/, '').trim();
      const name = `${pre} ${em[0]}`.replace(/\s+/g, ' ').trim();
      if (pre.length >= 3) exam = [name, name];
    }
    if (exam && exam[1].length >= 8) {
      const examName = exam[1].replace(/^the\s+/i, '').replace(/\bExamination\b/g, 'Exam').replace(/[,\s]+(20\d\d)/, ' $1').replace(/\s+/g, ' ').trim();
      const tentative = /tentative|provisional/i.test(t) ? 'Tentative ' : /final/i.test(t) ? 'Final ' : '';
      const phrase: Partial<Record<NoticeKind, string>> = {
        ANSWER_KEY: `${tentative}Answer Key${/response\s*sheet/i.test(t) ? ' aur Response Sheet' : ''} Jaari`,
        RESULT: `${tentative}Result Jaari${params.nextStage ? `: ${params.nextStage} ke liye List` : ''}`,
        ADMIT_CARD: 'Admit Card Jaari',
        EXAM_SCHEDULE: 'Exam Date Jaari',
      };
      if (phrase[params.kind]) {
        const lead = new RegExp(`^${org}\\b`, 'i').test(examName) ? examName : `${org} ${examName}`;
        const out = `${lead} ${phrase[params.kind]}`;
        return out.length > 120 ? out.slice(0, 118).replace(/[\s,;:–-]+\S*$/, '') + '…' : out;
      }
    }
  }
  t = t
    .replace(/^\s*(?:notice|notification|press\s+note|advertisement)\s*(?:no\.?\s*[\w\/\-.]+)?\s*[:\-–]?\s*/i, '')
    .replace(/^\s*(?:notice|notification)\s+(?:regarding|for|of|inviting)\s+/i, '')
    .replace(/^\s*(?:applications?\s+(?:are\s+)?invited\s+for|inviting\s+applications?\s+for)\s+/i, '')
    .replace(/\bengagement\s+of\b/i, 'Recruitment of')
    .replace(/\s*[-–:]*\s*(?:reg\.?|regarding\.?)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length > 95) t = t.slice(0, 95).replace(/[\s,;:–-]+\S*$/, '') + '…';
  const hasOrg = new RegExp(`\\b${org.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(t);
  const lead = hasOrg ? t : `${org} ${t}`;
  const kindWord: Partial<Record<NoticeKind, RegExp>> = {
    RESULT: /result|shortlist|qualified/i,
    ANSWER_KEY: /answer\s*key/i,
    ADMIT_CARD: /admit\s*card/i,
    WALK_IN: /walk[\s-]*in/i,
  };
  const suffix: Partial<Record<NoticeKind, string>> = {
    RESULT: 'Result Jaari',
    ANSWER_KEY: 'Answer Key Jaari',
    ADMIT_CARD: 'Admit Card Jaari',
    WALK_IN: 'Walk-in Interview',
  };
  const kw = kindWord[params.kind];
  const withKind = kw && !kw.test(lead) && suffix[params.kind] ? `${lead}: ${suffix[params.kind]}` : lead;
  return withKind.length > 120 ? withKind.slice(0, 118).replace(/[\s,;:–-]+\S*$/, '') + '…' : withKind;
}

/** Standard wording when the official notice genuinely does not state a detail (never used for extraction failures). */
export const NOT_IN_NOTICE = 'Official notification में यह detail स्पष्ट रूप से नहीं दी गई।';

/** Fix OCR spacing (" ," " /") and keep long verbatim notice text readable: cut at a sentence boundary. */
export function tidyLongValue(raw: string, max = 220): string {
  let t = String(raw || '').replace(/\s+/g, ' ').replace(/\s+([,.;:)])/g, '$1').replace(/\(\s+/g, '(').replace(/\s*\/\s*/g, '/').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
  t = (end > 80 ? cut.slice(0, end + 1) : cut.replace(/[\s,;:]+\S*$/, '') + '…');
  return `${t} (poori shart official PDF me dekhein)`;
}

/** Status-aware lead sentence for notice-type posts, so expired/closed updates never read as live. */
export function buildNoticeLead(kind: NoticeKind, organization: string, facts: NoticeFacts): string {
  const f = facts as Record<string, any>;
  if (kind === 'WALK_IN') {
    if (f.interviewDate && isPastDmy(String(f.interviewDate)))
      return `${organization} ka yeh walk-in interview ${f.interviewDate} ko ho chuka hai. Yeh notice ab active nahi hai; record ke liye details neeche di gayi hain.`;
    return f.interviewDate
      ? `${organization} ne ${f.interviewDate} ko walk-in interview ki official soochna di hai. Eligibility, venue, reporting time aur official PDF ka link neeche hai.`
      : `${organization} ne walk-in interview ki official soochna di hai. Date aur venue official PDF ke anusaar neeche diye gaye hain.`;
  }
  if (kind === 'RESULT')
    return `${organization} ne result / shortlist jaari kiya hai.` + (f.qualifiedCount ? ` Kul ${f.qualifiedCount} candidates qualify hue hain.` : '') + (f.nextStage ? ` Agla stage: ${f.nextStage}.` : '') + ' Official PDF ka direct link neeche hai.';
  if (kind === 'ANSWER_KEY') {
    if (f.objectionEnd && isPastDmy(String(f.objectionEnd)))
      return `${organization} ki tentative answer key jaari hui thi. Objection window ${f.objectionEnd} ko band ho chuki hai; ab final answer key aur result ka intezaar hai.`;
    return `${organization} ne tentative answer key jaari ki hai.` + (f.objectionEnd ? ` Objection ${f.objectionEnd} tak darj kar sakte hain.` : '') + ' Response sheet aur objection ka tareeka neeche hai.';
  }
  if (kind === 'ADMIT_CARD') return `${organization} ne admit card jaari kiya hai. Download ka tareeka aur official link neeche hai.`;
  return `${organization} ne is update ki official soochna jaari ki hai. Zaroori tareekhen aur official PDF ka direct link neeche hai.`;
}

/** A recruitment title is weak when it is only an office header, a placeholder, or just the org name. */
export function isWeakRecruitmentTitle(title: string, organization: string): boolean {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  if (!t || t.length < 12) return true;
  if (/^(?:official recruitment notification|.{0,12}\bposts?)$/i.test(t)) return true;
  const rest = t.replace(new RegExp(organization.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '').replace(/^(?:SSC|BPSC|UPSC|BSSC|RRB)\b/i, '').trim();
  if (rest.length < 10) return true;
  if (/^[^A-Za-z]*(?:समाहरणालय|कार्यालय|बिहार सरकार)[^A-Za-z]{0,30}$/.test(rest)) return true;
  return false;
}

/** Hinglish, status-aware lead for recruitment posts (no English template, no "apply" for closed forms). */
export function buildRecruitmentLead(p: { organization: string; vacancies: string | null; lastDate: string | null }): string {
  const vac = p.vacancies && /^\d+$/.test(p.vacancies) ? ` ${p.vacancies} padon ke liye` : '';
  const ld = p.lastDate && /^\d{2}\/\d{2}\/\d{4}$/.test(p.lastDate) ? p.lastDate : null;
  if (ld && isPastDmy(ld)) return `${p.organization} ki${vac ? ` ${p.vacancies} padon wali` : ''} is bharti ki last date ${ld} thi. Form band ho chuka hai; record ke liye details neeche hain.`;
  return `${p.organization} ne${vac} bharti notice jaari kiya hai.` + (ld ? ` Aavedan ki last date ${ld} hai.` : ' Last date official notification ke anusaar.') + ' Eligibility, zaroori tareekhen aur official PDF ka link neeche hai.';
}
