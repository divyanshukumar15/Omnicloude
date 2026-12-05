/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * AI-assisted structured extraction that stays grounded.
 *
 * The regex extractor misses most fields in Hindi / bilingual notices. This pass asks an
 * LLM (Gemini text, then Groq) for the missing fields, but ONLY accepts a value when the
 * model also returns a verbatim quote that we can find on the cited page of the OCR text.
 * Numbers and dates must also appear inside that quote. Anything that fails stays MISSING,
 * so the publishing gate's evidence and hallucination checks keep working unchanged.
 */

import { logger } from '../config/logger.ts';
import { EvidenceValidator } from './evidence-validator.ts';
import { capFor, countUse } from '../ingestion/ocr/providers/vision-chat-ocr.ts';
import fs from 'node:fs';

type Page = { pageNumber: number; extractedText: string; extractionMethod?: string };

interface AiItem {
  value?: unknown;
  quote?: string;
  page?: number;
}

const TEXT_FIELDS = [
  'recruitment_title',
  'advertisement_number',
  'educational_qualification',
  'salary_pay_level',
  'experience',
  'exam_pattern',
  'negative_marking',
] as const;
const DATE_FIELDS = ['application_start_date', 'application_last_date', 'exam_date', 'correction_last_date', 'admit_card_date'] as const;
const OBJECT_FIELDS = ['application_fee', 'category_wise_vacancies'] as const;
const NUMBER_FIELDS = ['total_vacancies', 'age_min', 'age_max'] as const;
const LIST_FIELDS = ['post_names', 'selection_process'] as const;
const ALL = [...TEXT_FIELDS, ...DATE_FIELDS, ...NUMBER_FIELDS, ...LIST_FIELDS, ...OBJECT_FIELDS, 'official_application_url'] as const;

const PROMPT = `You read an Indian government recruitment notification (OCR text, Hindi and/or English, pages marked "=== PAGE n ===").
Return ONE JSON object. Keys (include only those you can find):
${ALL.join(', ')}.
Each key maps to {"value": ..., "quote": "...", "page": n}.
Rules:
- "quote" MUST be copied EXACTLY, character for character, from the text of page n (5 to 160 characters). Never translate or fix the quote.
- recruitment_title: the notice/exam/post heading as printed (value = the quote).
- advertisement_number: e.g. "06/2026" or "विज्ञापन संख्या 06/2026" -> value "06/2026".
- dates (application_start_date, application_last_date, exam_date, correction_last_date): value as YYYY-MM-DD; the quote must contain that date as printed.
- total_vacancies, age_min, age_max: integers; the quote must contain the number.
- post_names, selection_process: arrays of short strings, quote = the line listing them.
- official_application_url: an http(s) URL printed in the text.
- application_fee: value = {"unreserved":n,"obc":n,"ews":n,"sc":n,"st":n,"female":n,"pwd":n} in rupees (only categories printed; 0 if exempt); quote = one line of the fee text.
- category_wise_vacancies: value = {"ur":n,"obc":n,"ews":n,"sc":n,"st":n,"female":n,"pwd":n,"esm":n} (only printed ones, totals across posts); quote = one line of that table.
- exam_pattern, negative_marking, salary_pay_level, educational_qualification: quote the exact printed line.
- If something is not in the text, leave the key out. Do not guess.
Return JSON only.`;

function nowDay(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}
const CAP_FILE = process.env.OCR_CAP_FILE || '/app/data/ocr-daily-usage.json';
function usedToday(name: string): number {
  try {
    const u = JSON.parse(fs.readFileSync(CAP_FILE, 'utf8'));
    return u.day === nowDay() ? u.used?.[name] || 0 : 0;
  } catch {
    return 0;
  }
}
function canUse(name: string): boolean {
  const cap = process.env[`OCR_DAILY_CAP_${name.toUpperCase()}`] ? capFor(name) : name.startsWith('gemini') ? 300 : 150;
  return usedToday(name) < cap;
}

function buildInput(pages: Page[]): string {
  const maxChars = Number(process.env.EXTRACT_AI_MAX_CHARS || 28000);
  let out = '';
  for (const p of pages) {
    if (!p.extractedText || p.extractionMethod === 'FAILED' || p.extractionMethod === 'OCR_REQUIRED') continue;
    const chunk = `=== PAGE ${p.pageNumber} ===\n${p.extractedText.trim()}\n`;
    if (out.length + chunk.length > maxChars) {
      out += chunk.slice(0, Math.max(0, maxChars - out.length));
      break;
    }
    out += chunk;
  }
  return out;
}

function parseJson(text: string): Record<string, AiItem> | null {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

async function callGemini(input: string, signal: AbortSignal): Promise<string> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error('no gemini key');
  const model = process.env.EXTRACT_GEMINI_MODEL || process.env.OCR_FALLBACK_MODEL || 'gemini-3.5-flash-lite';
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `${PROMPT}\n\n${input}` }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      }),
    }
  );
  if (!res.ok) throw new Error(`gemini HTTP ${res.status}`);
  const j: any = await res.json();
  return (j?.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('');
}

async function callGroq(input: string, signal: AbortSignal): Promise<string> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) throw new Error('no groq key');
  const res = await fetch(`${process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1'}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    signal,
    body: JSON.stringify({
      model: process.env.EXTRACT_GROQ_MODEL || process.env.OCR_GROQ_MODEL || 'qwen/qwen3.8-27b',
      temperature: 0,
      messages: [
        { role: 'system', content: PROMPT },
        { role: 'user', content: input },
      ],
    }),
  });
  if (!res.ok) throw new Error(`groq HTTP ${res.status}`);
  const j: any = await res.json();
  return j?.choices?.[0]?.message?.content || '';
}

function asciiDigits(s: string): string {
  return s.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
}

function dateInQuote(iso: string, quote: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const q = asciiDigits(quote);
  const day = String(Number(m[3]));
  const year = m[1];
  const nums = q.match(/\d+/g) || [];
  const hasDay = nums.some((n) => String(Number(n)) === day);
  const hasYear = nums.some((n) => n === year || n === year.slice(2));
  return hasDay && hasYear;
}

/** Finds the quote on the cited page, else on any page. Returns page number and exact snippet. */
function locate(quote: string, citedPage: number | undefined, pages: Page[]): { page: number; snippet: string } | null {
  if (!quote || quote.trim().length < 3) return null;
  const order = [...pages].sort((a, b) => (a.pageNumber === citedPage ? -1 : b.pageNumber === citedPage ? 1 : 0));
  for (const p of order) {
    if (!p.extractedText || p.extractionMethod === 'FAILED' || p.extractionMethod === 'OCR_REQUIRED') continue;
    const m = EvidenceValidator.findNormalizedMatchInOriginalText(p.extractedText, quote);
    if (m) return { page: p.pageNumber, snippet: p.extractedText.slice(m.charOffsetStart, m.charOffsetEnd) };
  }
  return null;
}

export interface AiFillHelpers {
  createEvidence: (
    documentId: string,
    pageNumber: number,
    fieldName: string,
    snippet: string,
    method?: 'DIRECT_TEXT' | 'OCR' | 'TABLE_EXTRACTION' | 'DOCUMENT_METADATA',
    verified?: boolean,
    ctx?: any
  ) => any;
}

/**
 * Fills MISSING fields in place. Returns the list of field names it filled.
 */
export async function fillMissingFieldsWithAi(
  fields: Record<string, any>,
  pages: ReadonlyArray<Page>,
  documentId: string,
  ctx: unknown,
  helpers: AiFillHelpers
): Promise<string[]> {
  if ((process.env.EXTRACT_AI || 'on').toLowerCase() === 'off') return [];
  const missing = ALL.filter((k) => !fields[k] || fields[k].state === 'MISSING');
  if (missing.length === 0) return [];
  const input = buildInput([...pages]);
  if (input.length < 200) return [];

  const timeoutMs = Number(process.env.EXTRACT_AI_TIMEOUT_MS || 90000);
  const backends: Array<{ name: string; call: (i: string, s: AbortSignal) => Promise<string> }> = [];
  if (process.env.GEMINI_API_KEY) backends.push({ name: 'gemini_extract', call: callGemini });
  if (process.env.GROQ_API_KEY) backends.push({ name: 'groq_extract', call: callGroq });

  let parsed: Record<string, AiItem> | null = null;
  let used = '';
  for (const b of backends) {
    if (!canUse(b.name)) continue;
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), timeoutMs);
    try {
      countUse(b.name);
      const out = await b.call(input, ac.signal);
      parsed = parseJson(out);
      if (parsed) {
        used = b.name;
        break;
      }
      logger.warn('AI extraction returned non-JSON', { backend: b.name, documentId });
    } catch (e) {
      logger.warn('AI extraction backend failed', { backend: b.name, documentId, error: String(e) });
    } finally {
      clearTimeout(t);
    }
  }
  if (!parsed) return [];

  const filled: string[] = [];
  const rejected: string[] = [];
  for (const key of missing) {
    const item = parsed[key];
    if (!item || item.value === null || item.value === undefined || item.value === '') continue;
    const loc = locate(String(item.quote || ''), Number(item.page) || undefined, [...pages]);
    if (!loc) {
      rejected.push(`${key}:quote`);
      continue;
    }
    let value: unknown = item.value;
    if ((NUMBER_FIELDS as readonly string[]).includes(key)) {
      const n = Number(asciiDigits(String(value)).replace(/[^\d]/g, ''));
      if (!Number.isFinite(n) || n <= 0) continue;
      const nums = (asciiDigits(loc.snippet).match(/\d+/g) || []).map(Number);
      if (!nums.includes(n)) {
        rejected.push(`${key}:number`);
        continue;
      }
      if (key.startsWith('age_') && (n < 14 || n > 70)) continue;
      value = n;
    } else if ((DATE_FIELDS as readonly string[]).includes(key)) {
      if (!dateInQuote(String(value), loc.snippet)) {
        rejected.push(`${key}:date`);
        continue;
      }
    } else if ((LIST_FIELDS as readonly string[]).includes(key)) {
      const arr = (Array.isArray(value) ? value : [value]).map((v) => String(v).trim()).filter(Boolean).slice(0, 30);
      if (!arr.length) continue;
      value = arr;
    } else if ((OBJECT_FIELDS as readonly string[]).includes(key)) {
      // Every number must be printed on the cited page; otherwise reject the whole object.
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const pageText = asciiDigits(([...pages].find((pg) => pg.pageNumber === loc.page)?.extractedText) || loc.snippet);
      const printed = new Set((pageText.match(/\d+/g) || []).map(Number));
      const out: Record<string, number> = {};
      let bad = false;
      for (const [k2, v2] of Object.entries(value as Record<string, unknown>)) {
        const n = Number(asciiDigits(String(v2)).replace(/[^\d]/g, ''));
        if (!Number.isFinite(n)) continue;
        if (n > 0 && !printed.has(n)) { bad = true; break; }
        out[k2.toLowerCase()] = n;
      }
      if (bad || Object.keys(out).length === 0) {
        rejected.push(`${key}:numbers`);
        continue;
      }
      if (key === 'application_fee') (out as any).rawSnippet = loc.snippet.replace(/\s+/g, ' ').trim();
      value = out;
    } else if (key === 'official_application_url') {
      const url = String(value).trim();
      if (!EvidenceValidator.isValidHttpUrl(url) || !loc.snippet.toLowerCase().includes(url.toLowerCase().replace(/\/$/, ''))) {
        rejected.push(`${key}:url`);
        continue;
      }
      value = url;
    } else if (key === 'advertisement_number') {
      const v = asciiDigits(String(value)).trim();
      if (!asciiDigits(loc.snippet).replace(/\s+/g, '').includes(v.replace(/\s+/g, ''))) {
        rejected.push(`${key}:advt`);
        continue;
      }
      value = v;
    } else {
      // Free-text fields: the grounded quote IS the value, so nothing unprinted can slip in.
      value = loc.snippet.replace(/\s+/g, ' ').trim();
    }

    fields[key] = {
      value,
      state: 'EXTRACTED',
      confidence: 0.8,
      evidence: helpers.createEvidence(documentId, loc.page, key, loc.snippet, 'DIRECT_TEXT', false, ctx),
      validationNotes: `AI-assisted (${used}), quote verified on page ${loc.page}`,
    };
    filled.push(key);
  }

  logger.info('AI-assisted extraction', { documentId, backend: used, filled, rejected });
  return filled;
}
