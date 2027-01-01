/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Persisted per-source health (table `source_health`), updated after every discovery run and by
 * `npm run verify:sources`. Replaces the old "VERIFIED at startup" label: a source is only OK when
 * a real fetch+parse succeeded, with the timestamp of that success.
 *
 * Status values:
 *   OK                - last run fetched and parsed the listing, items found
 *   OK_EMPTY          - listing valid but empty (and it was empty before)
 *   EMPTY_AFTER_ITEMS - listing valid but empty where the previous run had items (watch)
 *   STRUCTURE_CHANGED - listing structure hash differs from the last good run, or structure missing
 *   DEGRADED          - 1-2 consecutive failures
 *   FAILING           - >= 3 consecutive failures (tier 3: exponential backoff applies)
 *   NEEDS_BROWSER     - postback/js listing; not fetched
 */

import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getBiharSource } from './bihar-registry.ts';

export type SourceHealthStatus =
  | 'OK'
  | 'OK_EMPTY'
  | 'EMPTY_AFTER_ITEMS'
  | 'STRUCTURE_CHANGED'
  | 'DEGRADED'
  | 'FAILING'
  | 'NEEDS_BROWSER'
  | 'UNKNOWN';

export interface SourceHealthRow {
  source_id: string;
  tier: number | null;
  status: SourceHealthStatus;
  last_ok_at: string | null;
  last_checked_at: string | null;
  last_error: string | null;
  last_http_status: number | null;
  consecutive_failures: number;
  last_item_count: number | null;
  structure_hash: string | null;
  previous_structure_hash: string | null;
  backoff_until: string | null;
  updated_at: string;
}

export interface SourceHealthObservation {
  sourceId: string;
  /** true when the listing was fetched and its structure recognised (even if empty) */
  ok: boolean;
  itemCount: number;
  structureIntact?: boolean;
  structureHash?: string | null;
  httpStatus?: number | null;
  error?: string | null;
  needsBrowser?: boolean;
  at?: Date;
}

export const SOURCE_HEALTH_DDL = `
CREATE TABLE IF NOT EXISTS source_health (
  source_id TEXT PRIMARY KEY,
  tier INTEGER,
  status TEXT NOT NULL DEFAULT 'UNKNOWN',
  last_ok_at TEXT,
  last_checked_at TEXT,
  last_error TEXT,
  last_http_status INTEGER,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  last_item_count INTEGER,
  structure_hash TEXT,
  previous_structure_hash TEXT,
  backoff_until TEXT,
  updated_at TEXT NOT NULL
);`;

/** Failures before tier-3 backoff starts, and the cap on the backoff multiplier. */
export const BACKOFF_AFTER_FAILURES = 3;
export const MAX_BACKOFF_MULTIPLIER = 16;

export function ensureSourceHealthTable(db: DatabaseSync): void {
  db.exec(SOURCE_HEALTH_DDL);
}

/**
 * Structural signature of a listing: table headers, list/table classes and JSON keys, never the
 * row contents. A change means the portal was redesigned and the parser needs a look.
 */
export function computeStructureHash(content: string): string | null {
  if (!content) return null;
  const trimmed = content.trim();
  let signature = '';
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const data = JSON.parse(trimmed) as unknown;
      const first = Array.isArray(data) ? data[0] : data;
      const keysOf = (v: unknown) => (v && typeof v === 'object' ? Object.keys(v as object).sort().join(',') : typeof v);
      signature = `json:${Array.isArray(data) ? 'array' : 'object'}:${keysOf(first)}`;
      const inner = first && typeof first === 'object' ? (first as Record<string, unknown>).data : undefined;
      if (Array.isArray(inner)) signature += `:data[${keysOf(inner[0])}]`;
    } catch {
      return null;
    }
  } else {
    const ths = [...trimmed.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)]
      .map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase())
      .slice(0, 40);
    const classes = [...trimmed.matchAll(/<(table|ul|tbody)\b[^>]*class=["']([^"']+)["']/gi)]
      .map((m) => `${m[1].toLowerCase()}.${m[2].trim().toLowerCase()}`)
      .slice(0, 40);
    signature = `html:${[...new Set(ths)].join('|')}#${[...new Set(classes)].sort().join('|')}`;
  }
  return crypto.createHash('sha256').update(signature).digest('hex').slice(0, 16);
}

export function getSourceHealth(db: DatabaseSync, sourceId: string): SourceHealthRow | null {
  ensureSourceHealthTable(db);
  return (db.prepare('SELECT * FROM source_health WHERE source_id = ?').get(sourceId) as unknown as SourceHealthRow) ?? null;
}

export function listSourceHealth(db: DatabaseSync): SourceHealthRow[] {
  ensureSourceHealthTable(db);
  return db.prepare('SELECT * FROM source_health ORDER BY source_id').all() as unknown as SourceHealthRow[];
}

/** Records one observation and returns the new row. Pure SQL, safe to call from any stage. */
export function recordSourceHealth(db: DatabaseSync, obs: SourceHealthObservation): SourceHealthRow {
  ensureSourceHealthTable(db);
  const now = (obs.at ?? new Date()).toISOString();
  const prev = getSourceHealth(db, obs.sourceId);
  const entry = getBiharSource(obs.sourceId);
  const tier = entry?.tier ?? prev?.tier ?? null;
  const pollMinutes = entry?.pollMinutes ?? 60;

  let status: SourceHealthStatus;
  let failures = prev?.consecutive_failures ?? 0;
  let lastOk = prev?.last_ok_at ?? null;
  let backoffUntil: string | null = null;
  let structureHash = prev?.structure_hash ?? null;
  let previousHash = prev?.previous_structure_hash ?? null;
  let itemCount = prev?.last_item_count ?? null;

  if (obs.needsBrowser) {
    status = 'NEEDS_BROWSER';
  } else if (obs.ok && obs.structureIntact !== false) {
    failures = 0;
    lastOk = now;
    const newHash = obs.structureHash ?? null;
    const hashChanged = Boolean(newHash && structureHash && newHash !== structureHash);
    if (newHash && newHash !== structureHash) {
      previousHash = structureHash;
      structureHash = newHash;
    }
    if (hashChanged) status = 'STRUCTURE_CHANGED';
    else if (obs.itemCount > 0) status = 'OK';
    else status = (prev?.last_item_count ?? 0) > 0 ? 'EMPTY_AFTER_ITEMS' : 'OK_EMPTY';
    itemCount = obs.itemCount;
  } else if (obs.ok && obs.structureIntact === false) {
    // Reached the page, but the listing structure is gone: count as a failure too.
    failures += 1;
    status = 'STRUCTURE_CHANGED';
  } else {
    failures += 1;
    status = failures >= BACKOFF_AFTER_FAILURES ? 'FAILING' : 'DEGRADED';
  }

  if (tier === 3 && failures >= BACKOFF_AFTER_FAILURES) {
    const multiplier = Math.min(MAX_BACKOFF_MULTIPLIER, 2 ** (failures - BACKOFF_AFTER_FAILURES + 1));
    backoffUntil = new Date(Date.parse(now) + multiplier * pollMinutes * 60_000).toISOString();
  } else if (tier !== 3 && failures >= 6) {
    // Sustained outage backoff for core / tier 1-2 sources (e.g. geo-blocked RRB boards) capped at 6h.
    const capMs = 360 * 60_000;
    const backoffMs = Math.min(capMs, 2 ** Math.min(4, failures - 6) * 30 * 60_000);
    backoffUntil = new Date(Date.parse(now) + backoffMs).toISOString();
  }

  db.prepare(
    `INSERT INTO source_health (source_id, tier, status, last_ok_at, last_checked_at, last_error, last_http_status,
       consecutive_failures, last_item_count, structure_hash, previous_structure_hash, backoff_until, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(source_id) DO UPDATE SET
       tier = excluded.tier, status = excluded.status, last_ok_at = excluded.last_ok_at,
       last_checked_at = excluded.last_checked_at, last_error = excluded.last_error,
       last_http_status = excluded.last_http_status, consecutive_failures = excluded.consecutive_failures,
       last_item_count = excluded.last_item_count, structure_hash = excluded.structure_hash,
       previous_structure_hash = excluded.previous_structure_hash, backoff_until = excluded.backoff_until,
       updated_at = excluded.updated_at`
  ).run(
    obs.sourceId,
    tier,
    status,
    lastOk,
    now,
    obs.ok ? null : (obs.error ?? 'unknown error').slice(0, 500),
    obs.httpStatus ?? null,
    failures,
    itemCount,
    structureHash,
    previousHash,
    backoffUntil,
    now
  );
  return getSourceHealth(db, obs.sourceId)!;
}

/** Returns the ISO time until which the seeder should skip this source, or null. */
export function getBackoffUntil(db: DatabaseSync, sourceId: string, nowMs: number): string | null {
  try {
    const row = getSourceHealth(db, sourceId);
    if (!row?.backoff_until) return null;
    return Date.parse(row.backoff_until) > nowMs ? row.backoff_until : null;
  } catch {
    return null;
  }
}

export interface SourceHealthSummary {
  tracked: number;
  by_status: Record<string, number>;
  failing: Array<{ source_id: string; status: string; consecutive_failures: number; last_ok_at: string | null; backoff_until: string | null }>;
  structure_changed: string[];
  last_checked_at: string | null;
}

export function summarizeSourceHealth(db: DatabaseSync): SourceHealthSummary {
  const rows = listSourceHealth(db);
  const by: Record<string, number> = {};
  for (const r of rows) by[r.status] = (by[r.status] ?? 0) + 1;
  return {
    tracked: rows.length,
    by_status: by,
    failing: rows
      .filter((r) => r.status === 'FAILING' || r.status === 'DEGRADED')
      .map((r) => ({
        source_id: r.source_id,
        status: r.status,
        consecutive_failures: r.consecutive_failures,
        last_ok_at: r.last_ok_at,
        backoff_until: r.backoff_until,
      })),
    structure_changed: rows.filter((r) => r.status === 'STRUCTURE_CHANGED').map((r) => r.source_id),
    last_checked_at: rows.reduce<string | null>((acc, r) => (!acc || (r.last_checked_at ?? '') > acc ? r.last_checked_at : acc), null),
  };
}
