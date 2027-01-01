/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { run } from 'node:test';
import { spec } from 'node:test/reporters';
import path from 'node:path';

const testFiles = [
  path.resolve(import.meta.dirname, 'config.test.ts'),
  path.resolve(import.meta.dirname, 'security.test.ts'),
  path.resolve(import.meta.dirname, 'database.test.ts'),
  path.resolve(import.meta.dirname, 'database/schema-migration.test.ts'),
  path.resolve(import.meta.dirname, 'pipeline-and-jobs.test.ts'),
  path.resolve(import.meta.dirname, 'pipeline-fanout.test.ts'),
  path.resolve(import.meta.dirname, 'jobs/gate-requeue.test.ts'),
  path.resolve(import.meta.dirname, 'ingestion/ingestion-pipeline.test.ts'),
  path.resolve(import.meta.dirname, 'extraction/extraction.test.ts'),
  path.resolve(import.meta.dirname, 'extraction/bihar-field-patterns.test.ts'),
  path.resolve(import.meta.dirname, 'ingestion/ocr.test.ts'),
  path.resolve(import.meta.dirname, 'deduplication/deduplication.test.ts'),
  path.resolve(import.meta.dirname, 'publishing-gate/publishing-gate.test.ts'),
  path.resolve(import.meta.dirname, 'discovery/source-adapters.test.ts'),
  path.resolve(import.meta.dirname, 'sources/registry-parsers.test.ts'),
  path.resolve(import.meta.dirname, 'sources/registry-and-gate.test.ts'),
  path.resolve(import.meta.dirname, 'worker/official-acquisition-worker.test.ts'),
  path.resolve(import.meta.dirname, 'wordpress/wordpress-publish.test.ts'),
  path.resolve(import.meta.dirname, 'wordpress/ocr-fallback-idempotent-publish.test.ts'),
  path.resolve(import.meta.dirname, 'wordpress/job-posting-indexing.test.ts'),
  path.resolve(import.meta.dirname, 'wordpress/trust-box.test.ts'),
  path.resolve(import.meta.dirname, 'wordpress/social-alert-builder.test.ts'),
  path.resolve(import.meta.dirname, 'wordpress/notice-template.test.ts'),
  path.resolve(import.meta.dirname, 'api/security-layer.test.ts'),
  path.resolve(import.meta.dirname, 'api/operations.test.ts'),
  path.resolve(import.meta.dirname, 'scheduler/scheduler-claim.test.ts'),
  path.resolve(import.meta.dirname, 'scheduler/scheduler-reliability.test.ts'),
  path.resolve(import.meta.dirname, 'scheduler/scheduler-runtime.test.ts'),
  path.resolve(import.meta.dirname, 'scheduler/source-discovery-seeder.test.ts'),
  path.resolve(import.meta.dirname, 'production-hardening/bootstrap-storage-readiness.test.ts'),
  path.resolve(import.meta.dirname, 'production-hardening/extraction-dedup-concurrency.test.ts'),
  path.resolve(import.meta.dirname, 'production-hardening/remote-reconciliation-wp.test.ts'),
  path.resolve(import.meta.dirname, 'production-hardening/hardening-pipeline-db-wp.test.ts'),
  path.resolve(import.meta.dirname, 'production-hardening/hardening-evidence-ocr-docker-readiness.test.ts'),
  path.resolve(import.meta.dirname, 'production-hardening/production-integration-guards.test.ts'),
  path.resolve(import.meta.dirname, 'production-hardening/hardening-public-probes-guards-maintenance.test.ts'),
];


// Fixtures use fixed 2026 calendar dates; disable the wall-clock freshness gate for the suite
// (dedicated freshness tests pin GATE_REFERENCE_DATE / re-enable it explicitly).
process.env.GATE_FRESHNESS ??= 'off';
// The OCR re-extraction fallback is exercised with an injected mock provider in its own tests; keep the
// default engine out of unrelated pipeline tests (no API spend, deterministic results).
process.env.OCR_FALLBACK_REEXTRACTION ??= 'off';

console.log('--- Running OmniHub GovJobs Automation AI Foundation Tests ---');

const testStream = run({
  files: testFiles,
});

const formatted = testStream.compose(spec);
formatted.pipe(process.stdout);

testStream.on('test:fail', () => {
  process.exitCode = 1;
});

formatted.on('end', () => {
  process.exit(process.exitCode || 0);
});

testStream.on('end', () => {
  setTimeout(() => {
    process.exit(process.exitCode || 0);
  }, 300);
});

testStream.on('close', () => {
  setTimeout(() => {
    process.exit(process.exitCode || 0);
  }, 300);
});
