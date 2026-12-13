/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initDatabase, closeDatabase, getRepositories, getDatabase } from '../../src/backend/database/index.ts';
import { getJobService } from '../../src/backend/jobs/index.ts';
import { getAuditService } from '../../src/backend/audit/index.ts';
import {
  requeueGateStuckJobs,
  isEarlierStage,
  DEFAULT_GATE_FAILURE_CODES,
} from '../../src/backend/jobs/gate-requeue.ts';

function seedJob(params: {
  stage: 'PUBLISHING_GATE' | 'TEXT_EXTRACTION';
  status: 'FAILED' | 'PENDING' | 'RUNNING' | 'COMPLETED';
  errorCode?: string | null;
  errorMessage?: string | null;
  attempts?: number;
  maxAttempts?: number;
  id?: string;
}): string {
  const repos = getRepositories();
  const job = repos.processingJobs.create({
    job_id: params.id,
    target_entity_type: 'DOCUMENT',
    target_entity_id: `doc-${Math.random().toString(36).slice(2, 10)}`,
    stage: params.stage,
    max_attempts: params.maxAttempts ?? 3,
  });
  const attempts = params.attempts ?? 0;
  if (attempts > 0 || params.status !== 'PENDING') {
    for (let i = 0; i < attempts; i++) {
      repos.processingJobs.updateStatus(job.job_id, { status: 'RUNNING', attemptsIncrement: true });
    }
  }
  if (params.status === 'RUNNING' || params.status === 'PENDING') {
    repos.processingJobs.updateStatus(job.job_id, {
      status: params.status,
      error_code: params.errorCode ?? null,
      error_message: params.errorMessage ?? null,
    });
  } else {
    repos.processingJobs.updateStatus(job.job_id, {
      status: params.status,
      error_code: params.errorCode ?? null,
      error_message: params.errorMessage ?? null,
      completed_at: new Date().toISOString(),
    });
  }
  return job.job_id;
}

describe('Publishing-gate requeue path (A1)', () => {
  before(() => {
    process.env.GATE_FRESHNESS ??= 'off';
    initDatabase({ path: ':memory:', forceNew: true });
  });

  after(() => {
    closeDatabase();
  });

  beforeEach(() => {
    getDatabase().exec('DELETE FROM processing_jobs');
  });

  it('recognises only strictly earlier rewind stages', () => {
    assert.equal(isEarlierStage('TEXT_EXTRACTION', 'PUBLISHING_GATE'), true);
    assert.equal(isEarlierStage('STRUCTURED_EXTRACTION', 'PUBLISHING_GATE'), true);
    assert.equal(isEarlierStage('PUBLISHING_GATE', 'PUBLISHING_GATE'), false);
    assert.equal(isEarlierStage('WORDPRESS_PUBLISH', 'PUBLISHING_GATE'), false);
  });

  it('dry run reports gate-stuck jobs without writing', () => {
    const stuck = seedJob({
      stage: 'PUBLISHING_GATE',
      status: 'FAILED',
      errorCode: 'PUBLISHING_GATE_BLOCKED',
      errorMessage: 'Publishing Gate blocked recruitment: TOTAL_VACANCIES_MISSING',
    });

    const report = requeueGateStuckJobs(getJobService(), getAuditService(), { dryRun: true });

    assert.equal(report.candidates, 1);
    assert.equal(report.requeued, 0);
    assert.equal(report.dryRun, true);
    const after = getRepositories().processingJobs.findById(stuck)!;
    assert.equal(after.status, 'FAILED');
    assert.equal(after.stage, 'PUBLISHING_GATE');
  });

  it('requeues a gate-blocked job to TEXT_EXTRACTION with a fresh retry budget', () => {
    const stuck = seedJob({
      stage: 'PUBLISHING_GATE',
      status: 'FAILED',
      errorCode: 'PUBLISHING_GATE_BLOCKED',
      errorMessage: 'Publishing Gate blocked recruitment: APPLICATION_LAST_DATE_MISSING',
      attempts: 3,
      maxAttempts: 3,
    });
    // Make it look stuck for days, as the production backlog is.
    getDatabase()
      .prepare('UPDATE processing_jobs SET updated_at = ? WHERE job_id = ?')
      .run(new Date(Date.now() - 20 * 86_400_000).toISOString(), stuck);

    const report = requeueGateStuckJobs(getJobService(), getAuditService(), {});
    assert.equal(report.requeued, 1);

    const after = getRepositories().processingJobs.findById(stuck)!;
    assert.equal(after.status, 'PENDING');
    assert.equal(after.stage, 'TEXT_EXTRACTION');
    assert.equal(after.attempts, 0);
    assert.equal(after.max_attempts, 3);
    assert.equal(after.error_code, null);
    assert.equal(after.error_message, null);
    assert.equal(after.completed_at, null);
    assert.equal(after.claimed_by, null);
  });

  it('is idempotent: a second run finds nothing to requeue', () => {
    seedJob({
      stage: 'PUBLISHING_GATE',
      status: 'FAILED',
      errorCode: 'GATE_EVALUATION_ERROR',
      errorMessage: 'gate exploded',
    });
    const first = requeueGateStuckJobs(getJobService(), getAuditService(), {});
    assert.equal(first.requeued, 1);
    const second = requeueGateStuckJobs(getJobService(), getAuditService(), {});
    assert.equal(second.candidates, 0);
    assert.equal(second.requeued, 0);
  });

  it('never touches jobs that are running, completed, or failed at another stage', () => {
    seedJob({ stage: 'PUBLISHING_GATE', status: 'RUNNING' });
    seedJob({ stage: 'PUBLISHING_GATE', status: 'COMPLETED' });
    seedJob({
      stage: 'TEXT_EXTRACTION',
      status: 'FAILED',
      errorCode: 'PUBLISHING_GATE_BLOCKED',
    });
    // A non-gate permanent failure at the gate stage (e.g. SSRF) is not re-parsed by default.
    seedJob({
      stage: 'PUBLISHING_GATE',
      status: 'FAILED',
      errorCode: 'SSRF_BLOCKED',
      errorMessage: 'blocked by SSRF policy',
    });

    const report = requeueGateStuckJobs(getJobService(), getAuditService(), {});
    assert.equal(report.candidates, 0);
  });

  it('includes PENDING jobs with an exhausted budget only when asked', () => {
    seedJob({
      stage: 'PUBLISHING_GATE',
      status: 'PENDING',
      errorCode: 'PUBLISHING_GATE_BLOCKED',
      attempts: 3,
      maxAttempts: 3,
    });

    const without = requeueGateStuckJobs(getJobService(), getAuditService(), {});
    assert.equal(without.candidates, 0);

    const withExhausted = requeueGateStuckJobs(getJobService(), getAuditService(), {
      includeExhaustedPending: true,
    });
    assert.equal(withExhausted.candidates, 1);
    assert.equal(withExhausted.requeued, 1);
  });

  it('honours the configured rewind stage and retry budget and writes audit entries', () => {
    const stuck = seedJob({
      stage: 'PUBLISHING_GATE',
      status: 'FAILED',
      errorCode: 'MISSING_STRUCTURED_FIELDS',
      errorMessage: 'Critical field x missing',
    });

    const report = requeueGateStuckJobs(getJobService(), getAuditService(), {
      rewindTo: 'STRUCTURED_EXTRACTION',
      maxAttempts: 5,
      limit: 1,
    });
    assert.equal(report.rewoundTo, 'STRUCTURED_EXTRACTION');
    assert.equal(report.requeued, 1);

    const after = getRepositories().processingJobs.findById(stuck)!;
    assert.equal(after.stage, 'STRUCTURED_EXTRACTION');
    assert.equal(after.max_attempts, 5);

    const audits = getRepositories().auditLogs.listByEntity('PROCESSING_JOB', stuck);
    assert.ok(audits.some((a) => a.action === 'JOB_GATE_REQUEUED_FOR_REPARSE'));
  });

  it('exposes the default gate failure codes the production backlog carries', () => {
    assert.ok(DEFAULT_GATE_FAILURE_CODES.includes('PUBLISHING_GATE_BLOCKED'));
    assert.ok(DEFAULT_GATE_FAILURE_CODES.includes('GATE_EVALUATION_ERROR'));
  });
});
