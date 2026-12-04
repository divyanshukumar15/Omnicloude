/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Hybrid OCR: local Tesseract (tessdata_best hin+eng) first, Gemini only when
 * Tesseract's own confidence says the page (or any number on it) is unreliable.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import type { OCRProvider, OcrPageResult, OcrDocumentResult, OcrStatus } from '../types.ts';
import { OcrQualityValidator } from '../ocr-quality-validator.ts';
import { GeminiOCRProvider } from './gemini-ocr-provider.ts';
import { IngestionError } from '../../types.ts';
import { logger } from '../../../config/logger.ts';
import { preserveDocumentLayoutText } from '../../extraction/text-structure.ts';

interface TessRun {
  text: string;
  meanConf: number;
  words: number;
  lowConfWordRatio: number;
  numericTokens: number;
  lowConfNumericTokens: number;
  psm: number;
}

function run(cmd: string, args: string[], timeoutMs: number, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 64 * 1024 * 1024,
        signal,
        env: { ...process.env, OMP_THREAD_LIMIT: '1' },
      },
      (err, stdout, stderr) => {
        if (err) reject(new Error(`${cmd} failed: ${err.message} ${String(stderr).slice(0, 300)}`));
        else resolve(String(stdout));
      }
    );
  });
}

const sem = { active: 0, queue: [] as Array<() => void> };
async function withTessSlot<T>(limit: number, fn: () => Promise<T>): Promise<T> {
  if (sem.active >= limit) await new Promise<void>((r) => sem.queue.push(r));
  sem.active++;
  try {
    return await fn();
  } finally {
    sem.active--;
    sem.queue.shift()?.();
  }
}

export class HybridOCRProvider implements OCRProvider {
  readonly providerName = 'HYBRID_TESSERACT_GEMINI';
  readonly modelVersion: string;
  private gemini: GeminiOCRProvider;
  private tessLang: string;
  private minMeanConf: number;
  private minNumericConf: number;
  private maxLowNumericRatio: number;
  private dpi: number;
  private tessConcurrency: number;
  private workDir: string;

  constructor(options: { gemini?: GeminiOCRProvider } = {}) {
    this.gemini = options.gemini ?? new GeminiOCRProvider();
    this.tessLang = process.env.OCR_TESS_LANG || 'hin+eng';
    this.minMeanConf = Number(process.env.OCR_TESS_MIN_CONF || 80);
    this.minNumericConf = Number(process.env.OCR_TESS_MIN_NUMERIC_CONF || 70);
    this.maxLowNumericRatio = Number(process.env.OCR_TESS_MAX_LOW_NUMERIC_RATIO || 0.10);
    this.dpi = Number(process.env.OCR_TESS_DPI || 300);
    this.tessConcurrency = Math.max(1, Number(process.env.OCR_TESS_CONCURRENCY || os.cpus().length || 1));
    this.workDir = path.join(os.tmpdir(), 'omni-ocr');
    this.modelVersion = `tesseract-best-${this.tessLang}-v1+${this.gemini.modelVersion}`;
  }

  isAvailable(): boolean {
    return true;
  }

  private ensurePdf(buffer: Buffer, checksum: string): string {
    try {
      const cutoff = Date.now() - 6 * 3600 * 1000;
      for (const d of fs.existsSync(this.workDir) ? fs.readdirSync(this.workDir) : []) {
        const full = path.join(this.workDir, d);
        if (d !== checksum && fs.statSync(full).mtimeMs < cutoff) fs.rmSync(full, { recursive: true, force: true });
      }
    } catch { /* best effort */ }
    const dir = path.join(this.workDir, checksum);
    fs.mkdirSync(dir, { recursive: true });
    const pdf = path.join(dir, 'doc.pdf');
    if (!fs.existsSync(pdf)) fs.writeFileSync(pdf, buffer);
    return pdf;
  }

  private parseTsv(tsv: string): Omit<TessRun, 'text' | 'psm'> {
    let confSum = 0;
    let words = 0;
    let low = 0;
    let numeric = 0;
    let lowNumeric = 0;
    for (const line of tsv.split('\n').slice(1)) {
      const cols = line.split('\t');
      if (cols.length < 12) continue;
      const conf = Number(cols[10]);
      const word = (cols[11] || '').trim();
      if (!word || !(conf >= 0)) continue;
      words++;
      confSum += conf;
      if (conf < 60) low++;
      if ((word.match(/[0-9०-९]/g) || []).length >= 2) {
        numeric++;
        if (conf < this.minNumericConf) lowNumeric++;
      }
    }
    return {
      meanConf: words ? confSum / words : 0,
      words,
      lowConfWordRatio: words ? low / words : 1,
      numericTokens: numeric,
      lowConfNumericTokens: lowNumeric,
    };
  }

  private async tesseract(pdf: string, pageNumber: number, timeoutMs: number, signal?: AbortSignal): Promise<TessRun> {
    const dir = path.dirname(pdf);
    const base = path.join(dir, `p${pageNumber}-${crypto.randomUUID().slice(0, 8)}`);
    const png = `${base}.png`;
    const clean = `${base}-c.png`;
    const deadline = Date.now() + timeoutMs;
    const left = () => Math.max(1000, deadline - Date.now());
    try {
      await run('pdftoppm', ['-f', String(pageNumber), '-l', String(pageNumber), '-r', String(this.dpi), '-gray', '-png', '-singlefile', pdf, base], left(), signal);
      // Deskew + contrast normalise (morphological line removal was too slow on a 2-vCPU VPS).
      await run('convert', [png, '-deskew', '40%', '-normalize', clean], Math.min(20000, left()), signal)
        .catch(() => fs.copyFileSync(png, clean));

      const once = async (psm: number): Promise<TessRun> => {
        const out = `${base}-psm${psm}`;
        await run('tesseract', [clean, out, '-l', this.tessLang, '--oem', '1', '--psm', String(psm), '--dpi', String(this.dpi),
          '-c', 'preserve_interword_spaces=1', 'txt', 'tsv'], left(), signal);
        const text = fs.readFileSync(`${out}.txt`, 'utf8');
        const stats = this.parseTsv(fs.readFileSync(`${out}.tsv`, 'utf8'));
        return { text, psm, ...stats };
      };

      let best = await once(3);
      // Table-heavy pages: a uniform-block pass often reads rows better.
      if (!this.accepts(best) && left() > 5000) {
        const alt = await once(6).catch(() => null);
        if (alt && this.score(alt) > this.score(best)) best = alt;
      }
      return best;
    } finally {
      for (const f of fs.readdirSync(dir)) {
        if (f.startsWith(path.basename(base))) fs.rmSync(path.join(dir, f), { force: true });
      }
    }
  }

  private score(r: TessRun): number {
    const numPenalty = r.numericTokens ? r.lowConfNumericTokens / r.numericTokens : 0;
    return r.meanConf - 40 * numPenalty - 20 * r.lowConfWordRatio;
  }

  private accepts(r: TessRun): boolean {
    const lowNumRatio = r.numericTokens ? r.lowConfNumericTokens / r.numericTokens : 0;
    if (r.words < 10) return false;
    // Strong pages: tolerate a few shaky numeric tokens (stamps, handwritten dispatch numbers).
    if (r.meanConf >= 88 && lowNumRatio <= 0.35) return true;
    if (r.meanConf >= 85 && lowNumRatio <= 0.25) return true;
    return r.meanConf >= this.minMeanConf && lowNumRatio <= this.maxLowNumericRatio;
  }

  private toResult(documentId: string, pageNumber: number, text: string, started: number, r: TessRun): OcrPageResult {
    const preserved = preserveDocumentLayoutText(text);
    const result: OcrPageResult = {
      document_id: documentId,
      page_number: pageNumber,
      text: preserved,
      language: this.gemini.detectLanguage(preserved),
      model_confidence: Math.round(r.meanConf) / 100,
      confidence: Math.round(r.meanConf) / 100,
      quality_score: 0,
      confidence_source: 'MODEL',
      provider: this.providerName,
      model_version: this.modelVersion,
      processing_time_ms: Date.now() - started,
      status: 'OCR_SUCCESS',
      char_count: preserved.length,
      word_count: preserved.split(/\s+/).filter(Boolean).length,
      retry_count: 0,
      ocr_result_id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
    };
    const q = OcrQualityValidator.validatePage(result);
    result.status = q.status;
    result.quality_score = q.qualityScore;
    result.quality_notes = [
      `engine=tesseract psm=${r.psm} meanConf=${r.meanConf.toFixed(1)} lowNumeric=${r.lowConfNumericTokens}/${r.numericTokens}`,
      ...q.issues,
    ].join('; ');
    return result;
  }

  async extractPage(
    pageNumber: number,
    documentBuffer: Buffer,
    options?: {
      documentId?: string;
      languageHint?: 'ENGLISH' | 'HINDI' | 'MIXED';
      timeoutMs?: number;
      signal?: AbortSignal;
      checksum?: string;
    }
  ): Promise<OcrPageResult> {
    const started = Date.now();
    const documentId = options?.documentId || crypto.randomUUID();
    const checksum = options?.checksum || crypto.createHash('sha256').update(documentBuffer).digest('hex');
    const totalBudget = options?.timeoutMs ?? 150000;
    const tessBudget = Math.min(Number(process.env.OCR_TESS_TIMEOUT_MS || 90000), Math.floor(totalBudget * 0.6));

    let tess: TessRun | null = null;
    try {
      const pdf = this.ensurePdf(documentBuffer, checksum);
      tess = await withTessSlot(this.tessConcurrency, () => this.tesseract(pdf, pageNumber, tessBudget, options?.signal));
    } catch (err) {
      if (options?.signal?.aborted) throw err;
      logger.warn('Tesseract OCR failed; falling back to Gemini', { documentId, pageNumber, error: (err as Error).message });
    }

    if (tess && this.accepts(tess)) {
      const res = this.toResult(documentId, pageNumber, tess.text, started, tess);
      if (res.status === 'OCR_SUCCESS') {
        logger.info('Tesseract OCR accepted page', { documentId, pageNumber, meanConf: tess.meanConf, psm: tess.psm });
        return res;
      }
    }

    if (this.gemini.isAvailable()) {
      try {
        const remaining = Math.max(5000, totalBudget - (Date.now() - started));
        const g = await this.gemini.extractPage(pageNumber, documentBuffer, { ...options, documentId, checksum, timeoutMs: remaining });
        g.quality_notes = [`engine=gemini (tesseract meanConf=${tess ? tess.meanConf.toFixed(1) : 'n/a'})`, g.quality_notes]
          .filter(Boolean)
          .join('; ');
        g.provider = this.providerName;
        g.model_version = this.modelVersion;
        return g;
      } catch (err) {
        // Gemini unavailable (quota/503): keep the Tesseract text so the document still moves.
        // The publishing gate blocks incomplete fields, and posts are created as drafts only.
        if (tess && tess.text.trim() && process.env.OCR_TESS_ACCEPT_ON_FALLBACK_FAILURE !== 'false') {
          const res = this.toResult(documentId, pageNumber, tess.text, started, tess);
          res.quality_notes = `UNVERIFIED_TESSERACT (gemini unavailable: ${(err as Error).message.slice(0, 80)}); ${res.quality_notes}`;
          logger.warn('Gemini fallback unavailable; using unverified Tesseract text', { documentId, pageNumber, tessMeanConf: tess.meanConf });
          return res;
        }
        logger.warn('Gemini fallback failed for low-confidence Tesseract page', {
          documentId,
          pageNumber,
          tessMeanConf: tess?.meanConf,
          tessLowNumeric: tess ? `${tess.lowConfNumericTokens}/${tess.numericTokens}` : undefined,
          error: (err as Error).message,
        });
        throw err;
      }
    }

    if (tess && tess.text.trim()) {
      const res = this.toResult(documentId, pageNumber, tess.text, started, tess);
      if (res.status === 'OCR_SUCCESS') res.status = 'OCR_LOW_QUALITY';
      return res;
    }
    throw new IngestionError('Hybrid OCR produced no text', 'OCR_FAILED', { documentId, pageNumber });
  }

  async extractDocument(
    documentBuffer: Buffer,
    options?: { documentId?: string; checksum?: string; scannedPageNumbers?: number[]; timeoutMs?: number; signal?: AbortSignal }
  ): Promise<OcrDocumentResult> {
    const documentId = options?.documentId || crypto.randomUUID();
    const checksum = options?.checksum || crypto.createHash('sha256').update(documentBuffer).digest('hex');
    const targetPages = options?.scannedPageNumbers || [1];
    const pages: OcrPageResult[] = [];
    const failedPages: number[] = [];
    let failureReason: string | undefined;
    let lowQ = false;
    for (const p of targetPages) {
      try {
        const r = await this.extractPage(p, documentBuffer, { documentId, checksum, timeoutMs: options?.timeoutMs, signal: options?.signal });
        pages.push(r);
        if (r.status === 'OCR_LOW_QUALITY') lowQ = true;
      } catch (err) {
        failedPages.push(p);
        failureReason = (err as Error).message;
      }
    }
    let overallStatus: OcrStatus = lowQ ? 'OCR_LOW_QUALITY' : 'OCR_SUCCESS';
    if (failedPages.length === targetPages.length) overallStatus = 'OCR_FAILED';
    else if (failedPages.length) overallStatus = 'OCR_PARTIAL';
    return {
      document_id: documentId,
      checksum_sha256: checksum,
      provider: this.providerName,
      model_version: this.modelVersion,
      totalPages: pages.length,
      scannedPages: pages.length,
      textPages: 0,
      isMixed: false,
      pages,
      failedPages,
      overallStatus,
      cached: false,
      failure_reason: failureReason,
    };
  }
}
