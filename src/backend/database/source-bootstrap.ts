/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from './connection.ts';
import { SqliteSourceRepository } from './repositories/sqlite-repositories.ts';
import type { SourceEntity, SourceType } from './types.ts';
import { logger } from '../config/logger.ts';
import { getBiharSources, splitAllowedHosts } from '../sources/bihar-registry.ts';

export interface OfficialSourceBootstrapDefinition {
  id: string;
  name: string;
  authority: string;
  jurisdiction: 'CENTRAL' | 'STATE';
  state?: string;
  type: SourceType;
  baseUrl: string;
  officialDomains: string[];
  adapterType: string;
  isActive: number;
  checkIntervalMinutes: number;
  discoveryConfig: {
    listingPath: string;
    supportsDirectPdf: boolean;
    supportsDetailFollow: boolean;
  };
  tier?: number;
  registryStatus?: string;
  applicationHosts?: string[];
}

/**
 * Authoritative registry of the 7 official Indian government recruitment portals
 * bootstrapped idempotently on fresh databases so SourceDiscoverySeeder never sits idle.
 */
const LEGACY_BOOTSTRAP_SOURCES: readonly OfficialSourceBootstrapDefinition[] = [
  {
    id: 'IN-CENTRAL-SSC',
    name: 'Staff Selection Commission (SSC)',
    authority: 'Staff Selection Commission, Government of India',
    jurisdiction: 'CENTRAL',
    type: 'PORTAL',
    baseUrl: 'https://ssc.gov.in',
    officialDomains: ['ssc.gov.in', 'ssc.nic.in'],
    adapterType: 'SscSourceAdapter',
    isActive: 1,
    checkIntervalMinutes: 60,
    discoveryConfig: {
      listingPath: '/api/general-website/portal/notice-boards',
      supportsDirectPdf: true,
      supportsDetailFollow: true,
    },
  },
  {
    id: 'IN-CENTRAL-UPSC',
    name: 'Union Public Service Commission (UPSC)',
    authority: 'Union Public Service Commission, Government of India',
    jurisdiction: 'CENTRAL',
    type: 'PORTAL',
    baseUrl: 'https://upsc.gov.in',
    officialDomains: ['upsc.gov.in', 'upsconline.nic.in', 'upsconline.gov.in'],
    adapterType: 'UpscSourceAdapter',
    isActive: 1,
    checkIntervalMinutes: 60,
    discoveryConfig: {
      listingPath: '/examinations/active-exams',
      supportsDirectPdf: true,
      supportsDetailFollow: true,
    },
  },
  {
    id: 'IN-CENTRAL-RRB',
    name: 'Railway Recruitment Boards (RRB)',
    authority: 'Ministry of Railways, Government of India',
    jurisdiction: 'CENTRAL',
    type: 'PORTAL',
    baseUrl: 'https://www.rrbcdg.gov.in',
    officialDomains: ['rrbcdg.gov.in', 'indianrailways.gov.in', 'rrbapply.gov.in'],
    adapterType: 'RrbSourceAdapter',
    isActive: 1,
    checkIntervalMinutes: 60,
    discoveryConfig: {
      listingPath: '/',
      supportsDirectPdf: true,
      supportsDetailFollow: true,
    },
  },
  {
    id: 'IN-UP-UPPSC',
    name: 'Uttar Pradesh Public Service Commission (UPPSC)',
    authority: 'Uttar Pradesh Public Service Commission, Government of Uttar Pradesh',
    jurisdiction: 'STATE',
    state: 'Uttar Pradesh',
    type: 'PORTAL',
    baseUrl: 'https://uppsc.up.nic.in',
    officialDomains: ['uppsc.up.nic.in'],
    adapterType: 'UppscSourceAdapter',
    isActive: 1,
    checkIntervalMinutes: 60,
    discoveryConfig: {
      listingPath: '/AllNotifications.aspx',
      supportsDirectPdf: true,
      supportsDetailFollow: true,
    },
  },
  {
    id: 'IN-UP-UPSSSC',
    name: 'Uttar Pradesh Subordinate Services Selection Commission (UPSSSC)',
    authority: 'UPSSSC, Government of Uttar Pradesh',
    jurisdiction: 'STATE',
    state: 'Uttar Pradesh',
    type: 'PORTAL',
    baseUrl: 'https://upsssc.gov.in',
    officialDomains: ['upsssc.gov.in'],
    adapterType: 'UpssscSourceAdapter',
    isActive: 1,
    checkIntervalMinutes: 60,
    discoveryConfig: {
      listingPath: '/Default.aspx',
      supportsDirectPdf: true,
      supportsDetailFollow: true,
    },
  },
];

/** Bihar sources derived from the data-driven registry (src/backend/sources/bihar-sources.json). */
export function buildBiharBootstrapSources(): OfficialSourceBootstrapDefinition[] {
  return getBiharSources().map((src) => {
    const primary = src.listings[0];
    const u = new URL(primary.url);
    return {
      id: src.id,
      name: src.name,
      authority: src.authority,
      jurisdiction: 'STATE' as const,
      state: 'Bihar',
      type: (primary.parser === 'json' || primary.parser === 'wp_ajax' ? 'API' : 'PORTAL') as SourceType,
      baseUrl: u.origin,
      officialDomains: splitAllowedHosts(src.allowedHosts).hosts,
      adapterType: src.adapter.startsWith('custom:') ? src.adapter.slice('custom:'.length) : 'ConfigDrivenSourceAdapter',
      isActive: src.active ? 1 : 0,
      checkIntervalMinutes: src.pollMinutes,
      discoveryConfig: {
        listingPath: `${u.pathname}${u.search}`,
        supportsDirectPdf: true,
        supportsDetailFollow: false,
      },
      tier: src.tier,
      registryStatus: src.status,
      applicationHosts: src.applicationHosts ?? [],
    };
  });
}

/**
 * All bootstrap sources: hand-written central/UP portals + every Bihar registry source.
 */
export const OFFICIAL_BOOTSTRAP_SOURCES: readonly OfficialSourceBootstrapDefinition[] = [
  ...LEGACY_BOOTSTRAP_SOURCES,
  ...buildBiharBootstrapSources(),
];

export interface SourceBootstrapResult {
  totalDefined: number;
  insertedCount: number;
  preservedCount: number;
  insertedIds: string[];
  preservedIds: string[];
  /** Bootstrapped rows whose interval/domains/config were synced to the registry. */
  updatedIds: string[];
  activeSourceCount: number;
  totalSourceCount: number;
  sources: SourceEntity[];
}

function buildConfig(def: OfficialSourceBootstrapDefinition): Record<string, unknown> {
  return {
    authority: def.authority,
    jurisdiction: def.jurisdiction,
    state: def.state ?? null,
    officialDomains: def.officialDomains,
    adapterType: def.adapterType,
    discoveryConfig: def.discoveryConfig,
    ...(def.tier !== undefined ? { tier: def.tier, registryStatus: def.registryStatus ?? null } : {}),
    ...(def.applicationHosts && def.applicationHosts.length > 0 ? { applicationHosts: def.applicationHosts } : {}),
    bootstrapped: true,
  };
}

/**
 * Keeps a row that THIS bootstrap created in sync with its definition (interval, domains, config).
 * Rules for the active flag:
 *  - registry marks a source inactive -> deactivate it and record deactivatedBy='registry';
 *  - registry marks it active -> re-enable ONLY if the registry itself deactivated it earlier.
 *    A source a human deactivated (no deactivatedBy='registry') is never re-enabled.
 * Rows not created by bootstrap (config.bootstrapped !== true) are never touched.
 */
function syncBootstrappedSource(
  db: DatabaseSync,
  existing: SourceEntity,
  def: OfficialSourceBootstrapDefinition
): boolean {
  let current: Record<string, unknown> = {};
  try {
    current = JSON.parse(existing.config_json || '{}') as Record<string, unknown>;
  } catch {
    return false;
  }
  if (current.bootstrapped !== true) return false;
  // Only registry-driven (Bihar) sources are synced; the registry file is their source of truth.
  // Hand-written legacy sources stay insert-only so operator customisations are never overwritten.
  if (def.registryStatus === undefined) return false;

  const next: Record<string, unknown> = { ...current, ...buildConfig(def) };
  let isActive = existing.is_active;
  if (def.isActive === 0 && existing.is_active === 1) {
    isActive = 0;
    next.deactivatedBy = 'registry';
  } else if (def.isActive === 1 && existing.is_active === 0) {
    if (current.deactivatedBy === 'registry') {
      isActive = 1;
      delete next.deactivatedBy;
    }
  }
  if (!('applicationHosts' in buildConfig(def))) delete next.applicationHosts;

  const nextJson = JSON.stringify(next);
  const changed =
    nextJson !== existing.config_json ||
    isActive !== existing.is_active ||
    def.checkIntervalMinutes !== existing.check_interval_minutes ||
    def.baseUrl !== existing.base_url ||
    def.name !== existing.name;
  if (!changed) return false;
  db.prepare(
    'UPDATE sources SET name = ?, base_url = ?, is_active = ?, check_interval_minutes = ?, config_json = ?, updated_at = ? WHERE id = ?'
  ).run(def.name, def.baseUrl, isActive, def.checkIntervalMinutes, nextJson, new Date().toISOString(), def.id);
  return true;
}

/**
 * Idempotently bootstraps all official recruitment sources (legacy + Bihar registry) into the `sources` table.
 * - Inserts missing sources with canonical authority, domain, adapter, interval, and active flag.
 * - Legacy sources: NEVER overwrites existing configuration or re-enables manually disabled sources.
 * - Registry (Bihar) sources still marked `bootstrapped`: synced to the registry file (interval, domains,
 *   config); never re-enables a row an operator disabled (only rows the registry itself deactivated).
 */
export function bootstrapOfficialSources(db?: DatabaseSync): SourceBootstrapResult {
  const database = db ?? getDatabase();
  const repo = new SqliteSourceRepository(database);
  const insertedIds: string[] = [];
  const preservedIds: string[] = [];

  const updatedIds: string[] = [];

  for (const def of OFFICIAL_BOOTSTRAP_SOURCES) {
    const configJson = JSON.stringify(buildConfig(def));
    const existing = repo.findById(def.id);
    if (existing) {
      preservedIds.push(def.id);
      if (syncBootstrappedSource(database, existing, def)) updatedIds.push(def.id);
      continue;
    }

    repo.create({
      id: def.id,
      name: def.name,
      type: def.type,
      base_url: def.baseUrl,
      is_active: def.isActive,
      check_interval_minutes: def.checkIntervalMinutes,
      config_json: configJson,
    });
    insertedIds.push(def.id);
  }

  const allSources = repo.listAll();
  const activeSources = repo.listActive();

  if (insertedIds.length > 0 || updatedIds.length > 0) {
    logger.info('Bootstrapped official recruitment sources into database', {
      insertedCount: insertedIds.length,
      preservedCount: preservedIds.length,
      insertedIds,
      updatedIds,
      activeSourceCount: activeSources.length,
    });
  }

  return {
    totalDefined: OFFICIAL_BOOTSTRAP_SOURCES.length,
    insertedCount: insertedIds.length,
    preservedCount: preservedIds.length,
    insertedIds,
    preservedIds,
    updatedIds,
    activeSourceCount: activeSources.length,
    totalSourceCount: allSources.length,
    sources: allSources,
  };
}
