/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Free OpenAI-compatible vision fallbacks (Groq qwen, Z.ai glm-4.6v-flash) used by
 * the hybrid provider after Gemini. Each backend goes on cooldown when it hits a
 * quota/rate limit, so the next one in the chain takes over automatically.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { logger } from '../../../config/logger.ts';

export interface VisionBackend {
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  extraBody?: Record<string, unknown>;
}

const cooldownUntil = new Map<string, number>();

export function markCooldown(name: string, ms: number): void {
  cooldownUntil.set(name, Date.now() + ms);
  logger.warn(`OCR backend ${name} on cooldown for ${Math.round(ms / 1000)}s`);
}

export function isCoolingDown(name: string): boolean {
  return (cooldownUntil.get(name) || 0) > Date.now();
}

export function configuredVisionBackends(): VisionBackend[] {
  const list: VisionBackend[] = [];
  const groq = process.env.GROQ_API_KEY?.trim();
  if (groq) {
    list.push({
      name: 'groq',
      baseUrl: process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1',
      apiKey: groq,
      model: process.env.OCR_GROQ_MODEL || 'qwen/qwen3.8-27b',
    });
  }
  const zai = process.env.ZAI_API_KEY?.trim();
  if (zai) {
    list.push({
      name: 'zai',
      baseUrl: process.env.ZAI_BASE_URL || 'https://api.z.ai/api/paas/v4',
      apiKey: zai,
      model: process.env.OCR_ZAI_MODEL || 'glm-4.6v-flash',
      extraBody: { thinking: { type: 'disabled' } },
    });
  }
  const order = (process.env.OCR_VLM_CHAIN || 'groq,zai').split(',').map((s) => s.trim());
  return list.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
}

function run(cmd: string, args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs }, (err, _o, stderr) =>
      err ? reject(new Error(`${cmd} failed: ${err.message} ${String(stderr).slice(0, 200)}`)) : resolve()
    );
  });
}

export async function renderPageJpeg(pdfPath: string, pageNumber: number): Promise<string> {
  const dpi = Number(process.env.OCR_VLM_DPI || 170);
  const base = path.join(path.dirname(pdfPath), `vlm-p${pageNumber}-${crypto.randomUUID().slice(0, 8)}`);
  await run('pdftoppm', ['-f', String(pageNumber), '-l', String(pageNumber), '-r', String(dpi), '-gray', '-jpeg', '-jpegopt', 'quality=85', '-singlefile', pdfPath, base], 60000);
  const file = `${base}.jpg`;
  try {
    return fs.readFileSync(file).toString('base64');
  } finally {
    fs.rmSync(file, { force: true });
  }
}

const PROMPT = `You are a verbatim OCR system for an official Indian government recruitment notification page.
Transcribe ALL text on this page exactly as printed. Keep Hindi in Devanagari and English as is; never translate.
Preserve line breaks, lists and table layout (use "|" between table columns). Keep every number, date, fee, URL exactly.
Output ONLY the transcribed text, no commentary, no markdown fences.`;

function parseRetryAfter(h: string | null): number | null {
  if (!h) return null;
  const n = Number(h);
  return Number.isFinite(n) ? n * 1000 : null;
}

export async function visionOcr(b: VisionBackend, jpegB64: string, timeoutMs: number, signal?: AbortSignal): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(new Error('VLM timeout')), timeoutMs);
  const onAbort = () => ctrl.abort(signal?.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(`${b.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${b.apiKey}` },
        body: JSON.stringify({
          model: b.model,
          temperature: 0,
          max_tokens: Number(process.env.OCR_VLM_MAX_TOKENS || 4000),
          ...(b.extraBody || {}),
          messages: [
            {
              role: 'user',
              content: [
                { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${jpegB64}` } },
                { type: 'text', text: PROMPT },
              ],
            },
          ],
        }),
      });
      if (res.status === 429) {
        const ra = parseRetryAfter(res.headers.get('retry-after'));
        const body = (await res.text()).slice(0, 200);
        // Short per-minute limit: wait once and retry. Long/daily limit: cool down and move on.
        if (attempt === 0 && ra !== null && ra <= 30000) {
          await new Promise((r) => setTimeout(r, ra + 500));
          continue;
        }
        markCooldown(b.name, Math.max(ra ?? 0, Number(process.env.OCR_VLM_COOLDOWN_MS || 30 * 60 * 1000)));
        throw new Error(`${b.name} 429: ${body}`);
      }
      if (res.status === 401 || res.status === 403) {
        markCooldown(b.name, 6 * 3600 * 1000);
        throw new Error(`${b.name} auth ${res.status}`);
      }
      if (!res.ok) {
        if (res.status >= 500) markCooldown(b.name, 5 * 60 * 1000);
        throw new Error(`${b.name} HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      }
      const json: any = await res.json();
      let text: string = json?.choices?.[0]?.message?.content || '';
      text = text.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^```[a-z]*\n?|```\s*$/g, '').trim();
      if (!text) throw new Error(`${b.name} returned empty text`);
      return text;
    }
    throw new Error(`${b.name} retry exhausted`);
  } finally {
    clearTimeout(t);
    signal?.removeEventListener('abort', onAbort);
  }
}

// ---- Daily caps (persisted so a restart does not reset them) ----
const CAP_FILE = process.env.OCR_CAP_FILE || '/app/data/ocr-daily-usage.json';
const DEFAULT_CAPS: Record<string, number> = { gemini: 200, groq: 60, zai: 100 };

function today(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function readUsage(): { day: string; used: Record<string, number> } {
  try {
    const u = JSON.parse(fs.readFileSync(CAP_FILE, 'utf8'));
    if (u.day === today()) return u;
  } catch { /* first run */ }
  return { day: today(), used: {} };
}

export function capFor(name: string): number {
  const v = process.env[`OCR_DAILY_CAP_${name.toUpperCase()}`];
  return v ? Number(v) : DEFAULT_CAPS[name] ?? 50;
}

export function underDailyCap(name: string): boolean {
  return (readUsage().used[name] || 0) < capFor(name);
}

export function countUse(name: string): void {
  try {
    const u = readUsage();
    u.used[name] = (u.used[name] || 0) + 1;
    fs.mkdirSync(path.dirname(CAP_FILE), { recursive: true });
    fs.writeFileSync(CAP_FILE, JSON.stringify(u));
  } catch (e) {
    logger.warn('Could not record OCR usage', { error: String(e) });
  }
}

// ---- Cross-check AI text against Tesseract: numbers and dates must agree ----
function numberTokens(text: string): string[] {
  const ascii = text.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
  return (ascii.match(/\d{2,}/g) || []).map((t) => t.replace(/^0+(?=\d)/, ''));
}

export function numericAgreement(aiText: string, tessText: string): { ratio: number; total: number; missing: string[] } {
  const ai = numberTokens(aiText);
  if (!ai.length) return { ratio: 1, total: 0, missing: [] };
  const tess = new Set(numberTokens(tessText));
  const missing = ai.filter((t) => !tess.has(t));
  return { ratio: (ai.length - missing.length) / ai.length, total: ai.length, missing: [...new Set(missing)].slice(0, 15) };
}

const REVIEW_FILE = process.env.OCR_REVIEW_FILE || '/app/data/ocr-review.jsonl';
export function addToReview(entry: Record<string, unknown>): void {
  try {
    fs.appendFileSync(REVIEW_FILE, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
  } catch (e) {
    logger.warn('Could not write OCR review entry', { error: String(e) });
  }
}
