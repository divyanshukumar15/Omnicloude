#!/usr/bin/env node
/**
 * Single source-of-truth source registry report.
 * Reads src/backend/sources/bihar-sources.json and src/backend/database/source-bootstrap.ts
 * directly so reported source counts never drift from the codebase.
 *
 * Usage:
 *   node scripts/source-registry-report.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const biharPath = path.join(root, 'src/backend/sources/bihar-sources.json');
const bootstrapPath = path.join(root, 'src/backend/database/source-bootstrap.ts');

const bihar = JSON.parse(fs.readFileSync(biharPath, 'utf8'));
const bootstrapText = fs.readFileSync(bootstrapPath, 'utf8');
const coreIds = [...bootstrapText.matchAll(/^\s+id:\s*'(IN-[A-Z0-9-]+)'/gm)].map((m) => m[1]);

const sources = Array.isArray(bihar.sources) ? bihar.sources : [];
const count = (pred) => sources.filter(pred).length;

const summary = {
  generatedFrom: {
    biharRegistry: 'src/backend/sources/bihar-sources.json',
    biharRegistryVersion: bihar.version ?? null,
    biharRegistryGeneratedAt: bihar.generatedAt ?? null,
    coreBootstrap: 'src/backend/database/source-bootstrap.ts',
  },
  bihar: {
    total: sources.length,
    active: count((s) => s.active === true),
    disabled: count((s) => s.active === false),
    verified: count((s) => s.status === 'verified'),
    unverified: count((s) => s.status === 'unverified'),
    needsBrowser: count((s) => s.status === 'needs_browser'),
    perSourceLastCheckedCount: count((s) => Boolean(s.lastChecked || s.lastVerifiedAt || s.verifiedAt)),
  },
  coreNonBihar: {
    total: coreIds.length,
    ids: coreIds,
  },
  combinedTotal: sources.length + coreIds.length,
  nonVerifiedOrDisabled: sources
    .filter((s) => s.status !== 'verified' || s.active !== true)
    .map((s) => ({
      id: s.id,
      name: s.name,
      active: Boolean(s.active),
      status: s.status || 'unknown',
      lastChecked: s.lastChecked || s.lastVerifiedAt || s.verifiedAt || bihar.generatedAt || null,
      failureReason: s.statusNote || '',
    })),
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  console.log(`# Source Registry Report (Single Source of Truth)`);
  console.log(`- Bihar registry generatedAt: ${summary.generatedFrom.biharRegistryGeneratedAt ?? 'unknown'}`);
  console.log(`- Total sources (combined): ${summary.combinedTotal} (${summary.bihar.total} Bihar + ${summary.coreNonBihar.total} core)`);
  console.log(`- Bihar active: ${summary.bihar.active} | disabled: ${summary.bihar.disabled}`);
  console.log(`- Bihar verified: ${summary.bihar.verified} | unverified: ${summary.bihar.unverified} | needs_browser: ${summary.bihar.needsBrowser}`);
  console.log(`- Core non-Bihar sources: ${summary.coreNonBihar.ids.join(', ')}`);
  console.log(`- Bihar entries with per-source lastChecked timestamp: ${summary.bihar.perSourceLastCheckedCount}/${summary.bihar.total}`);
  console.log(`\n## Non-verified or disabled Bihar sources`);
  for (const s of summary.nonVerifiedOrDisabled) {
    console.log(`- ${s.id} | active=${s.active} | status=${s.status} | refDate=${s.lastChecked} | reason=${s.failureReason}`);
  }
}
