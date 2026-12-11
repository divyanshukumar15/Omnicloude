/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * `npm run verify:sources` – walks the Bihar source registry and verifies every listing live:
 *   1. fetch the listing through the source's adapter (POST/JSON aware, strict host allowlist,
 *      bundled intermediate CA for the hosts that need it);
 *   2. parse it and confirm the expected structure;
 *   3. download the first document link (strict per-source host policy) and confirm it is a PDF;
 *   4. write the outcome to `source_health` (unless --no-write).
 *
 * Options:
 *   --source=ID[,ID]   only these sources        --tier=N        only this tier
 *   --all              include inactive sources   --no-pdf        skip the PDF download check
 *   --concurrency=N    parallel sources (default 4)  --timeout=MS  per request (default 20000)
 *   --json=PATH        write the machine-readable report  --no-write  do not touch the database
 *   --soft             always exit 0
 * Exit code 1 when any checked active source fails (listing unreachable, structure missing, or the
 * first document is off-allowlist / not a PDF).
 *
 * The legacy 7-portal live check is still available as `npm run source:live-check`.
 */

import fs from 'node:fs';
import { getBiharSources, type RegistrySource } from './bihar-registry.ts';
import { computeStructureHash, recordSourceHealth } from './source-health.ts';
import { isHostAllowedForSource } from '../ingestion/discovery/official-domains.ts';

export interface RegistryVerificationResult {
  sourceId: string;
  tier: number;
  active: boolean;
  registryStatus: string;
  outcome: 'PASS' | 'PASS_EMPTY' | 'FAIL' | 'NEEDS_BROWSER' | 'UNVERIFIED' | 'SKIPPED';
  listingUrl: string;
  httpStatus: number | null;
  notices: number;
  structureIntact: boolean | null;
  structureHash: string | null;
  firstDocument: string | null;
  firstDocumentHostAllowed: boolean | null;
  firstDocumentIsPdf: boolean | null;
  firstDocumentSha256: string | null;
  error: string | null;
  durationMs: number;
}

interface Options {
  sources?: string[];
  tier?: number;
  all: boolean;
  pdf: boolean;
  concurrency: number;
  timeoutMs: number;
  json?: string;
  write: boolean;
  soft: boolean;
}

export function parseVerifyArgs(argv: string[]): Options {
  const o: Options = { all: false, pdf: true, concurrency: 4, timeoutMs: 20000, write: true, soft: false };
  for (const a of argv) {
    if (a.startsWith('--source=')) o.sources = a.slice(9).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith('--tier=')) o.tier = Number(a.slice(7));
    else if (a === '--all') o.all = true;
    else if (a === '--no-pdf') o.pdf = false;
    else if (a.startsWith('--concurrency=')) o.concurrency = Math.max(1, Math.min(16, Number(a.slice(14)) || 4));
    else if (a.startsWith('--timeout=')) o.timeoutMs = Math.max(1000, Math.min(30000, Number(a.slice(10)) || 20000));
    else if (a.startsWith('--json=')) o.json = a.slice(7);
    else if (a === '--no-write') o.write = false;
    else if (a === '--soft') o.soft = true;
    else if (a === '--e2e' || a === '--no-cache' || a === '--verbose' || a === '-v') continue;
    else throw new Error(`Unknown option ${a}`);
  }
  return o;
}

export function selectSources(all: RegistrySource[], o: Pick<Options, 'sources' | 'tier' | 'all'>): RegistrySource[] {
  return all.filter(
    (s) =>
      (!o.sources || o.sources.includes(s.id)) &&
      (o.tier === undefined || s.tier === o.tier) &&
      (o.all || o.sources !== undefined || s.active)
  );
}

/** Verifies listings in priority order (like the executor's fallback) and returns the first PASS. */
export async function verifyRegistrySource(src: RegistrySource, o: Pick<Options, 'pdf' | 'timeoutMs'>): Promise<RegistryVerificationResult> {
  const ordered = [...src.listings].sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
  let best: RegistryVerificationResult | null = null;
  for (const listing of ordered) {
    const r = await verifyRegistryListing(src, listing, o);
    if (r.outcome === 'PASS' || r.outcome === 'NEEDS_BROWSER' || r.outcome === 'UNVERIFIED') return r;
    if (!best || (best.outcome === 'FAIL' && r.outcome === 'PASS_EMPTY')) best = r;
  }
  return best!;
}

async function verifyRegistryListing(
  src: RegistrySource,
  listing: RegistrySource['listings'][number],
  o: Pick<Options, 'pdf' | 'timeoutMs'>
): Promise<RegistryVerificationResult> {
  const started = Date.now();
  const base: RegistryVerificationResult = {
    sourceId: src.id,
    tier: src.tier,
    active: src.active,
    registryStatus: src.status,
    outcome: 'FAIL',
    listingUrl: listing.url,
    httpStatus: null,
    notices: 0,
    structureIntact: null,
    structureHash: null,
    firstDocument: null,
    firstDocumentHostAllowed: null,
    firstDocumentIsPdf: null,
    firstDocumentSha256: null,
    error: null,
    durationMs: 0,
  };
  if (listing.parser === 'postback' || listing.parser === 'js') {
    return {
      ...base,
      outcome: src.status === 'needs_browser' ? 'NEEDS_BROWSER' : 'UNVERIFIED',
      error: src.statusNote ?? `${listing.parser} listing`,
      durationMs: 0,
    };
  }
  // Lazy imports keep `--help`-style failures cheap and avoid loading the pipeline for unit tests.
  const { sourceRegistry } = await import('../ingestion/adapters/registry.ts');
  const { DocumentDownloader } = await import('../ingestion/downloader/document-downloader.ts');
  const adapter = sourceRegistry.get(src.id);
  if (!adapter) return { ...base, error: 'adapter not registered', durationMs: Date.now() - started };
  try {
    const res = await adapter.fetchWithRetry(listing.url, {
      timeoutMs: o.timeoutMs,
      maxRetries: 1,
      methodType: 'LISTING',
      runnerMode: 'LOCAL',
    });
    const parsed = adapter.parseNotices(res.text, listing.url);
    const result: RegistryVerificationResult = {
      ...base,
      httpStatus: res.status,
      notices: parsed.notices.length,
      structureIntact: parsed.structureIntact,
      structureHash: computeStructureHash(res.text),
    };
    if (!parsed.structureIntact) {
      return { ...result, outcome: 'FAIL', error: 'listing structure missing', durationMs: Date.now() - started };
    }
    const firstDoc = parsed.notices.flatMap((n) => n.documents).find((d) => d.url)?.url ?? null;
    result.firstDocument = firstDoc;
    if (!firstDoc) {
      return { ...result, outcome: 'PASS_EMPTY', durationMs: Date.now() - started };
    }
    result.firstDocumentHostAllowed = isHostAllowedForSource(firstDoc, src.id);
    if (!result.firstDocumentHostAllowed) {
      return { ...result, outcome: 'FAIL', error: `first document host not allowed: ${firstDoc}`, durationMs: Date.now() - started };
    }
    if (o.pdf) {
      try {
        const dl = await new DocumentDownloader().download(firstDoc, {
          sourceId: src.id,
          runnerMode: 'LOCAL',
          maxRetries: 1,
          requestTimeoutMs: o.timeoutMs,
        });
        result.firstDocumentIsPdf = dl.buffer.subarray(0, 5).toString('latin1') === '%PDF-';
        result.firstDocumentSha256 = dl.checksumSha256 ?? null;
        if (!result.firstDocumentIsPdf) {
          return { ...result, outcome: 'FAIL', error: 'first document is not a PDF', durationMs: Date.now() - started };
        }
      } catch (err) {
        result.firstDocumentIsPdf = false;
        return { ...result, outcome: 'FAIL', error: `first document download failed: ${(err as Error).message}`, durationMs: Date.now() - started };
      }
    }
    return { ...result, outcome: 'PASS', durationMs: Date.now() - started };
  } catch (err) {
    return { ...base, error: (err as Error).message?.slice(0, 300) ?? String(err), durationMs: Date.now() - started };
  }
}

async function runPool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

async function main(): Promise<void> {
  const o = parseVerifyArgs(process.argv.slice(2));
  const selected = selectSources(getBiharSources(), o);
  let db: import('node:sqlite').DatabaseSync | null = null;
  if (o.write) {
    try {
      const { initDatabase } = await import('../database/index.ts');
      db = initDatabase();
    } catch (err) {
      console.error(`source_health not written (database unavailable): ${(err as Error).message}`);
    }
  }
  console.log(`Verifying ${selected.length} Bihar registry source(s)…`);
  const results = await runPool(selected, o.concurrency, async (src) => {
    const r = await verifyRegistrySource(src, o);
    console.log(
      `${r.outcome.padEnd(13)} T${r.tier} ${r.sourceId.padEnd(28)} http=${r.httpStatus ?? '-'} notices=${r.notices}` +
        `${r.firstDocument ? ` pdf=${r.firstDocumentIsPdf ?? 'n/a'}` : ''}${r.error ? `  ${r.error.slice(0, 140)}` : ''}`
    );
    if (db) {
      try {
        recordSourceHealth(db, {
          sourceId: r.sourceId,
          ok: r.outcome === 'PASS' || r.outcome === 'PASS_EMPTY',
          itemCount: r.notices,
          structureIntact: r.structureIntact ?? undefined,
          structureHash: r.structureHash,
          httpStatus: r.httpStatus,
          error: r.error,
          needsBrowser: r.outcome === 'NEEDS_BROWSER',
        });
      } catch {
        // reporting must not abort the walk
      }
    }
    return r;
  });
  const counts = results.reduce<Record<string, number>>((acc, r) => ((acc[r.outcome] = (acc[r.outcome] ?? 0) + 1), acc), {});
  console.log(`Summary: ${JSON.stringify(counts)}`);
  if (o.json) fs.writeFileSync(o.json, JSON.stringify({ checkedAt: new Date().toISOString(), counts, results }, null, 2));
  const failedActive = results.filter((r) => r.active && r.outcome === 'FAIL');
  process.exit(!o.soft && failedActive.length > 0 ? 1 : 0);
}

const isDirectRun = Boolean(process.argv[1] && /verify-registry\.(ts|js)$/.test(process.argv[1]));
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
