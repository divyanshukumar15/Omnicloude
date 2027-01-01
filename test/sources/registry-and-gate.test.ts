/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Registry consistency (one file feeds adapters, endpoints, domains, bootstrap), strict host
 * allowlist, source_health bookkeeping, and the DOCUMENT_HOST_NOT_ALLOWED / LISTING_PDF_MISMATCH
 * publishing-gate rules.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  getBiharSources,
  parseBiharRegistry,
  loadBiharRegistry,
} from '../../src/backend/sources/bihar-registry.ts';
import { sourceRegistry } from '../../src/backend/ingestion/adapters/registry.ts';
import { sourceEndpointRegistry } from '../../src/backend/ingestion/discovery/endpoint-registry.ts';
import {
  OFFICIAL_SOURCE_DOMAINS,
  classifyDomainTrust,
  isHostAllowedForSource,
} from '../../src/backend/ingestion/discovery/official-domains.ts';
import { OFFICIAL_BOOTSTRAP_SOURCES, bootstrapOfficialSources } from '../../src/backend/database/source-bootstrap.ts';
import { getExtraCaIdForHost } from '../../src/backend/sources/tls-trust.ts';
import { checkDocumentHostPolicy } from '../../src/backend/ingestion/downloader/document-downloader.ts';
import {
  recordSourceHealth,
  getBackoffUntil,
  computeStructureHash,
  summarizeSourceHealth,
} from '../../src/backend/sources/source-health.ts';
import { GateRules, normalizeAdvtNo } from '../../src/backend/publishing-gate/gate-rules.ts';
import { createDefaultStructuredFields } from '../../src/backend/extraction/index.ts';
import { initDatabase, closeDatabase, getRepositories, getDatabase } from '../../src/backend/database/index.ts';
import { listingEvidenceFromContext } from '../../src/backend/pipeline/publishing-gate-handler.ts';

describe('Bihar source registry: single source of truth', () => {
  it('loads and validates; covers T1 commissions, all 38 districts and 37 civil courts', () => {
    const reg = loadBiharRegistry();
    assert.equal(reg.state, 'Bihar');
    const ids = reg.sources.map((s) => s.id);
    for (const id of ['IN-BIHAR-BPSC', 'IN-BIHAR-BSSC', 'IN-BIHAR-CSBC', 'IN-BIHAR-BPSSC', 'IN-BIHAR-BTSC', 'IN-BIHAR-SHSB']) {
      assert.ok(ids.includes(id), id);
      assert.equal(reg.sources.find((s) => s.id === id)!.tier, 1);
    }
    assert.equal(reg.sources.filter((s) => s.id.startsWith('IN-BIHAR-DIST-')).length, 38);
    assert.equal(reg.sources.filter((s) => s.id.startsWith('IN-BIHAR-DCOURT-')).length, 37);
  });

  it('every source feeds adapter registry, endpoint registry, official domains and bootstrap', () => {
    const bootIds = new Set(OFFICIAL_BOOTSTRAP_SOURCES.map((b) => b.id));
    for (const src of getBiharSources()) {
      const adapter = sourceRegistry.get(src.id);
      assert.ok(adapter, `adapter for ${src.id}`);
      assert.ok(OFFICIAL_SOURCE_DOMAINS[src.id]?.exactHostsOnly, `strict domains for ${src.id}`);
      assert.ok(bootIds.has(src.id), `bootstrap row for ${src.id}`);
      const boot = OFFICIAL_BOOTSTRAP_SOURCES.find((b) => b.id === src.id)!;
      assert.equal(boot.checkIntervalMinutes, src.pollMinutes);
      assert.equal(boot.isActive, src.active ? 1 : 0);
      for (const l of src.listings) {
        const ep = sourceEndpointRegistry.getEndpoint(l.id);
        assert.ok(ep, `endpoint ${l.id}`);
        assert.equal(ep!.sourceId, src.id);
        // No hardcoded "VERIFIED at startup": only real runs verify an endpoint.
        assert.equal(ep!.lastVerifiedAt, null);
        assert.equal(ep!.endpointVerificationStatus, 'UNVERIFIED');
      }
    }
  });

  it('poll intervals follow tiers; postback/js sources are inactive', () => {
    for (const s of getBiharSources()) {
      if (s.tier === 1) assert.ok(s.pollMinutes >= 15 && s.pollMinutes <= 30, s.id);
      if (s.tier === 2) assert.ok(s.pollMinutes >= 180 && s.pollMinutes <= 360, s.id);
      if (s.id.startsWith('IN-BIHAR-DIST-')) assert.equal(s.pollMinutes, 180, s.id);
      if (s.listings.some((l) => l.parser === 'postback' || l.parser === 'js')) assert.equal(s.active, false, s.id);
    }
    const bsphcl = getBiharSources().find((s) => s.id === 'IN-BIHAR-BSPHCL')!;
    assert.equal(bsphcl.status, 'needs_browser');
  });

  it('zod rejects wildcard hosts, raw IPs, bare suffixes, bad tier intervals and active postback sources', () => {
    const good = loadBiharRegistry();
    const mutate = (fn: (s: Record<string, unknown>) => void) => {
      const copy = JSON.parse(JSON.stringify(good));
      fn(copy.sources.find((s: { id: string }) => s.id === 'IN-BIHAR-CSBC'));
      return copy;
    };
    assert.throws(() => parseBiharRegistry(mutate((s) => ((s.allowedHosts as string[]).push('*.gov.in')))));
    assert.throws(() => parseBiharRegistry(mutate((s) => ((s.allowedHosts as string[]).push('.bihar.gov.in')))));
    assert.throws(() => parseBiharRegistry(mutate((s) => ((s.allowedHosts as string[]).push('164.100.130.11')))));
    assert.throws(() => parseBiharRegistry(mutate((s) => ((s.allowedHosts as string[]).push('gov.in')))));
    assert.throws(() => parseBiharRegistry(mutate((s) => (s.pollMinutes = 60))));
    assert.throws(() =>
      parseBiharRegistry(mutate((s) => ((s.listings as Array<Record<string, unknown>>)[0].parser = 'postback')))
    );
    assert.throws(() => parseBiharRegistry(mutate((s) => (s.applicationHosts = ['csbc.bihar.gov.in']))));
  });

  it('bundled intermediate CA is scoped to the hosts with broken chains only', () => {
    for (const h of ['bssc.bihar.gov.in', 'shs.bihar.gov.in', 'patnahighcourt.gov.in', 'vidhanparishad.bihar.gov.in']) {
      assert.equal(getExtraCaIdForHost(h), 'sectigo-dv-r36', h);
    }
    for (const h of ['bpsc.bihar.gov.in', 'csbc.bihar.gov.in', 'araria.nic.in', 'example.com']) {
      assert.equal(getExtraCaIdForHost(h), null, h);
    }
  });
});

describe('strict per-source host allowlist', () => {
  it('no cross-source, no generic *.gov.in / *.nic.in fallback', () => {
    assert.equal(classifyDomainTrust('https://bssc.bihar.gov.in/a.pdf', 'IN-BIHAR-BSSC').isOfficial, true);
    assert.equal(classifyDomainTrust('https://bssc.bihar.gov.in/a.pdf', 'IN-BIHAR-BPSC').isOfficial, false);
    assert.equal(classifyDomainTrust('https://random-dept.bihar.gov.in/a.pdf', 'IN-BIHAR-BPSC').isOfficial, false);
    assert.equal(classifyDomainTrust('https://anything.nic.in/a.pdf').isOfficial, false);
    assert.equal(classifyDomainTrust('https://bpsc.bihar.gov.in/a.pdf', 'IN-BIHAR-UNKNOWN').isOfficial, false);
  });

  it('exact hosts only for registry sources (no implicit subdomains)', () => {
    assert.equal(isHostAllowedForSource('https://csbc.bihar.gov.in/Advt/x.pdf', 'IN-BIHAR-CSBC'), true);
    assert.equal(isHostAllowedForSource('https://evil.csbc.bihar.gov.in/Advt/x.pdf', 'IN-BIHAR-CSBC'), false);
  });

  it('application portals are never document hosts (onlinebssc.com, onlinebpsc)', () => {
    assert.equal(isHostAllowedForSource('https://www.onlinebssc.com/x.pdf', 'IN-BIHAR-BSSC'), false);
    assert.equal(isHostAllowedForSource('https://onlinebssc.com/x.pdf', 'IN-BIHAR-BSSC'), false);
    assert.equal(isHostAllowedForSource('https://onlinebpsc.bihar.gov.in/x.pdf', 'IN-BIHAR-BPSC'), false);
  });

  it('shared S3WaaS CDN is restricted to the district site hash', () => {
    const own = 'https://cdn.s3waas.gov.in/s368ce199ec2c5517597ce0a4d89620f55/uploads/2026/12/a.pdf';
    const other = 'https://cdn.s3waas.gov.in/s3c52f1bd66cc19d05628bd8bf27af3ad6/uploads/2026/12/a.pdf';
    assert.equal(isHostAllowedForSource(own, 'IN-BIHAR-DIST-ARARIA'), true);
    assert.equal(isHostAllowedForSource(other, 'IN-BIHAR-DIST-ARARIA'), false);
    assert.equal(isHostAllowedForSource(other, 'IN-BIHAR-DIST-BHAGALPUR'), true);
    assert.equal(isHostAllowedForSource('https://cdn.s3waas.gov.in/s368ce199ec2c5517597ce0a4d89620f55/../s3c52f/a.pdf', 'IN-BIHAR-DIST-ARARIA'), false);
  });

  it('downloader host policy: registered source => strict allowlist on every hop', () => {
    assert.equal(checkDocumentHostPolicy('https://csbc.bihar.gov.in/Advt/a.pdf', { sourceId: 'IN-BIHAR-CSBC' }), null);
    assert.match(String(checkDocumentHostPolicy('https://bssc.bihar.gov.in/a.pdf', { sourceId: 'IN-BIHAR-CSBC' })), /not on the allowlist/);
    assert.match(String(checkDocumentHostPolicy('https://x.example.org/a.pdf', { allowedOfficialDomains: ['ssc.gov.in'] })), /not in allowedOfficialDomains/);
    assert.equal(checkDocumentHostPolicy('https://ssc.gov.in/a.pdf', { allowedOfficialDomains: ['ssc.gov.in'] }), null);
  });
});

describe('source_health', () => {
  it('tracks ok/empty/structure change and backs off failing tier-3 sources', () => {
    const db = new DatabaseSync(':memory:');
    const t0 = new Date('2026-12-10T00:00:00Z');
    let row = recordSourceHealth(db, { sourceId: 'IN-BIHAR-DIST-ARARIA', ok: true, itemCount: 3, structureHash: 'h1', at: t0 });
    assert.equal(row.status, 'OK');
    assert.equal(row.tier, 3);
    assert.equal(row.last_ok_at, t0.toISOString());
    row = recordSourceHealth(db, { sourceId: 'IN-BIHAR-DIST-ARARIA', ok: true, itemCount: 0, structureHash: 'h1', at: t0 });
    assert.equal(row.status, 'EMPTY_AFTER_ITEMS');
    row = recordSourceHealth(db, { sourceId: 'IN-BIHAR-DIST-ARARIA', ok: true, itemCount: 2, structureHash: 'h2', at: t0 });
    assert.equal(row.status, 'STRUCTURE_CHANGED');
    assert.equal(row.previous_structure_hash, 'h1');
    for (let i = 1; i <= 3; i++) {
      row = recordSourceHealth(db, { sourceId: 'IN-BIHAR-DIST-ARARIA', ok: false, itemCount: 0, error: 'timeout', at: t0 });
    }
    assert.equal(row.status, 'FAILING');
    assert.equal(row.consecutive_failures, 3);
    assert.ok(row.backoff_until && Date.parse(row.backoff_until) > t0.getTime());
    assert.equal(row.last_ok_at, t0.toISOString(), 'last_ok_at survives failures');
    assert.ok(getBackoffUntil(db, 'IN-BIHAR-DIST-ARARIA', t0.getTime()));
    // Tier-1 sources are never backed off during short blips (<=5 failures).
    for (let i = 0; i < 5; i++) recordSourceHealth(db, { sourceId: 'IN-BIHAR-BPSC', ok: false, itemCount: 0, at: t0 });
    assert.equal(getBackoffUntil(db, 'IN-BIHAR-BPSC', t0.getTime()), null);
    // Sustained outage (>=6 failures) on core/non-tier-3 sources (e.g. geo-blocked RRB) applies capped backoff.
    for (let i = 0; i < 6; i++) recordSourceHealth(db, { sourceId: 'IN-CENTRAL-RRB', ok: false, itemCount: 0, at: t0 });
    assert.ok(getBackoffUntil(db, 'IN-CENTRAL-RRB', t0.getTime()));
    // Recovery clears the backoff.
    row = recordSourceHealth(db, { sourceId: 'IN-BIHAR-DIST-ARARIA', ok: true, itemCount: 1, structureHash: 'h2', at: t0 });
    assert.equal(row.consecutive_failures, 0);
    assert.equal(row.backoff_until, null);
    const summary = summarizeSourceHealth(db);
    assert.equal(summary.tracked, 3);
    db.close();
  });

  it('structure hash ignores row contents but changes with table headers', () => {
    const a = computeStructureHash('<table class="x"><tr><th>Title</th><th>End Date</th></tr><tr><td>A</td></tr></table>');
    const b = computeStructureHash('<table class="x"><tr><th>Title</th><th>End Date</th></tr><tr><td>B</td><td>C</td></tr></table>');
    const c = computeStructureHash('<table class="y"><tr><th>Subject</th></tr></table>');
    assert.equal(a, b);
    assert.notEqual(a, c);
  });
});

describe('bootstrap sync never re-enables a human-deactivated source', () => {
  before(() => initDatabase({ path: ':memory:', forceNew: true }));
  after(() => closeDatabase());

  it('updates bootstrapped rows, deactivates by registry, keeps human deactivation', () => {
    const first = bootstrapOfficialSources();
    assert.equal(first.insertedCount, OFFICIAL_BOOTSTRAP_SOURCES.length);
    const repos = getRepositories();
    const db = getDatabase();
    // Human deactivates CSBC.
    repos.sources.setActive('IN-BIHAR-CSBC', false);
    // Simulate an old row with a stale interval/domains (pre-registry bootstrap of BSSC).
    db.prepare("UPDATE sources SET check_interval_minutes = 60, config_json = ? WHERE id = 'IN-BIHAR-BSSC'").run(
      JSON.stringify({ officialDomains: ['bssc.bihar.gov.in', 'onlinebssc.com'], bootstrapped: true })
    );
    // Registry-inactive source that was (wrongly) active.
    db.prepare("UPDATE sources SET is_active = 1 WHERE id = 'IN-BIHAR-BSPHCL'").run();
    const second = bootstrapOfficialSources();
    assert.equal(second.insertedCount, 0);
    assert.ok(second.updatedIds.includes('IN-BIHAR-BSSC'));
    const bssc = repos.sources.findById('IN-BIHAR-BSSC')!;
    assert.equal(bssc.check_interval_minutes, 15);
    assert.deepEqual(JSON.parse(bssc.config_json).officialDomains, ['bssc.bihar.gov.in', 'bssc.bih.nic.in']);
    assert.equal(repos.sources.findById('IN-BIHAR-CSBC')!.is_active, 0, 'human deactivation preserved');
    const bsphcl = repos.sources.findById('IN-BIHAR-BSPHCL')!;
    assert.equal(bsphcl.is_active, 0);
    assert.equal(JSON.parse(bsphcl.config_json).deactivatedBy, 'registry');
  });
});

describe('publishing gate: DOCUMENT_HOST_NOT_ALLOWED and LISTING_PDF_MISMATCH', () => {
  const pages = [{ pageNumber: 1, extractedText: 'Bihar Technical Service Commission Advt. No. 30/2026 Last date 24/10/2026' }];
  const ctx = (over: { sourceId?: string; docUrl?: string; listing?: Record<string, unknown> | null; advt?: string; last?: string }) => {
    const fields = createDefaultStructuredFields(over.sourceId ?? 'IN-BIHAR-BTSC', 'doc-1');
    if (over.advt !== undefined) fields.advertisement_number.value = over.advt;
    if (over.last !== undefined) fields.application_last_date.value = over.last;
    return {
      target: {
        recruitmentId: 'rec-1',
        sourceId: over.sourceId ?? 'IN-BIHAR-BTSC',
        document: {
          id: 'doc-1',
          sourceUrl: over.docUrl ?? 'https://btsc.bihar.gov.in/sites/default/files/Advertisement/30_2026.pdf',
          canonicalUrl: over.docUrl ?? 'https://btsc.bihar.gov.in/sites/default/files/Advertisement/30_2026.pdf',
          checksumSha256: 'a'.repeat(64),
        } as never,
      },
      fields,
      documentId: 'doc-1',
      sourceId: over.sourceId ?? 'IN-BIHAR-BTSC',
      pages,
      listing: (over.listing ?? null) as never,
    };
  };

  it('blocks a document whose host is not on the source allowlist', () => {
    const r = GateRules.evaluateAll(ctx({ docUrl: 'https://www.onlinebssc.com/x.pdf', sourceId: 'IN-BIHAR-BSSC' }));
    assert.ok(r.criticalFailures.includes('DOCUMENT_HOST_NOT_ALLOWED'));
    const r2 = GateRules.evaluateAll(ctx({ docUrl: 'https://bssc.bihar.gov.in/Advertisement/x.pdf', sourceId: 'IN-BIHAR-BSSC' }));
    assert.ok(!r2.criticalFailures.includes('DOCUMENT_HOST_NOT_ALLOWED'));
    const r3 = GateRules.evaluateAll(
      ctx({ docUrl: 'https://cdn.s3waas.gov.in/s3c52f1bd66cc19d05628bd8bf27af3ad6/uploads/x.pdf', sourceId: 'IN-BIHAR-DIST-ARARIA' })
    );
    assert.ok(r3.criticalFailures.includes('DOCUMENT_HOST_NOT_ALLOWED'), 'other district CDN hash is not allowed');
  });

  it('advertisement number mismatch blocks; match, or listing number present in the PDF text, passes', () => {
    const bad = GateRules.evaluateAll(ctx({ advt: '31/2026', listing: { advertisementNumber: '29/2026' } }));
    assert.ok(bad.criticalFailures.includes('LISTING_PDF_MISMATCH'));
    const same = GateRules.evaluateAll(ctx({ advt: 'Advt. No. 30/2026', listing: { advertisementNumber: '30/26' } }));
    assert.ok(!same.criticalFailures.includes('LISTING_PDF_MISMATCH'));
    const inText = GateRules.evaluateAll(ctx({ advt: '31/2026', listing: { advertisementNumber: '30/2026' } }));
    assert.ok(!inText.criticalFailures.includes('LISTING_PDF_MISMATCH'), 'listing advt appears verbatim in the PDF');
  });

  it('application last date is compared only for explicit listing last dates; corrigendum downgrades to warning', () => {
    const bad = GateRules.evaluateAll(
      ctx({ last: '2026-10-30', listing: { closingDate: '2026-10-24', closingDateKind: 'APPLICATION_LAST_DATE' } })
    );
    assert.ok(bad.criticalFailures.includes('LISTING_PDF_MISMATCH'));
    const display = GateRules.evaluateAll(ctx({ last: '2026-10-30', listing: { closingDate: '2026-12-31', closingDateKind: 'DISPLAY_END' } }));
    assert.ok(!display.criticalFailures.includes('LISTING_PDF_MISMATCH'));
    const corr = GateRules.evaluateAll(
      ctx({ last: '2026-10-30', listing: { closingDate: '2026-10-24', closingDateKind: 'APPLICATION_LAST_DATE', category: 'CORRIGENDUM' } })
    );
    assert.ok(!corr.criticalFailures.includes('LISTING_PDF_MISMATCH'));
    assert.ok(corr.warnings.some((w) => w.startsWith('LISTING_PDF_DATE_DIFFERS_CORRIGENDUM')));
  });

  it('unregistered IN-BIHAR-* ids are no longer accepted by prefix', () => {
    initDatabase({ path: ':memory:', forceNew: true });
    try {
      const c = { ...ctx({ sourceId: 'IN-BIHAR-FAKE-PORTAL' }), repos: getRepositories() };
      const r = GateRules.evaluateAll(c);
      assert.ok(r.criticalFailures.includes('OFFICIAL_SOURCE_NOT_IDENTIFIED'));
    } finally {
      closeDatabase();
    }
  });

  it('normalizeAdvtNo and listing evidence from the job context', () => {
    assert.equal(normalizeAdvtNo('Advt. No.-05/2025'), '5/2025');
    assert.equal(normalizeAdvtNo('03/25'), '3/2025');
    assert.equal(normalizeAdvtNo('विज्ञापन संख्या ०२/२०२५'), '2/2025');
    assert.equal(normalizeAdvtNo('CEN 01/2026'), '1/2026');
    assert.equal(normalizeAdvtNo('no number'), null);
    const ev = listingEvidenceFromContext({
      metadata: {
        notice: {
          category: 'NOTIFICATION',
          rawMetadata: { listingAdvtNo: '30/2026', listingClosingDate: '2026-10-24', listingClosingDateKind: 'APPLICATION_LAST_DATE' },
        },
      },
    } as never);
    assert.deepEqual(ev, {
      advertisementNumber: '30/2026',
      closingDate: '2026-10-24',
      closingDateKind: 'APPLICATION_LAST_DATE',
      category: 'NOTIFICATION',
      listingUrl: null,
    });
    assert.equal(listingEvidenceFromContext({ metadata: {} } as never), null);
  });
});
