/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Requeue path for notices that are stuck at the publishing gate.
 *
 * A gate failure is classified PERMANENT (see scheduler/retry-policy.ts), so a notice that the gate
 * rejected once is never retried by the scheduler. When the failure was caused by the *parser* rather
 * than by the notice itself (garbled Kruti Dev text, weak OCR, a date pattern the extractor did not know
 * yet), the document is still perfectly publishable — it just has to be read again with the current
 * parser. This module moves those jobs back to an earlier stage with a fresh retry budget:
 *
 *     PUBLISHING_GATE (FAILED)  ->  PENDING @ TEXT_EXTRACTION (attempts reset)
 *
 * Nothing bypasses the gate: the job runs TEXT_EXTRACTION -> ... -> PUBLISHING_GATE again and is
 * evaluated from scratch. Jobs whose document is gone, or that are RUNNING/COMPLETED, are never touched.
 */

import crypto from 'node:crypto';
import type { JobService } from './job-service.ts';
import type { AuditService } from '../audit/audit-service.ts';
import type { PipelineStageName, ProcessingJobEntity } from '../database/types.ts';
import { ORDERED_PIPELINE_STAGES } from '../pipeline/stages.ts';

/** Error codes a gate failure writes when the notice itself failed verification (not a transport error). */
export const DEFAULT_GATE_FAILURE_CODES: readonly string[] = [
  'PUBLISHING_GATE_BLOCKED',
  'GATE_EVALUATION_ERROR',
  'MISSING_STRUCTURED_FIELDS',
  'EVIDENCE_VALIDATION_FAILED',
  'CRITICAL_EVIDENCE_MISSING',
  'EVIDENCE_SNIPPET_UNVERIFIED',
  'FIELD_RELATIONSHIP_CONFLICT',
  'INVALID_CALENDAR_DATE',
  'DATE_SEQUENCE_CONFLICT',
  'LISTING_PDF_MISMATCH',
  'APPLICATION_LAST_DATE_MISSING',
  'APPLICATION_START_DATE_MISSING',
  'TOTAL_VACANCIES_MISSING',
  'EDUCATIONAL_QUALIFICATION_MISSING',
  'AGE_INFORMATION_MISSING',
  'ADVERTISEMENT_NUMBER_MISSING',
  'NOT_APPLICABLE_WITHOUT_REASON',
  'OFFICIAL_NOTIFICATION_URL_MISSING',
];

/** Message fragments that identify a gate/parse failure even when a generic error code was stored. */
export const DEFAULT_GATE_MESSAGE_PATTERNS: readonly string[] = [
  'Publishing Gate blocked',
  'Critical field',
  'MISSING != VERIFIED',
];

export interface RequeueGateStuckOptions {
  /** Count and report only; writes nothing. */
  dryRun?: boolean;
  limit?: number;
  /** Stage the jobs restart from. Defaults to TEXT_EXTRACTION (re-read the PDF with the current parser). */
  rewindTo?: Extract<PipelineStageName, 'TEXT_EXTRACTION' | 'STRUCTURED_EXTRACTION'>;
  /** Fresh retry budget per requeued job. Defaults to 3. */
  maxAttempts?: number;
  errorCodes?: readonly string[];
  /** Also pick up PENDING jobs whose attempts are already exhausted (no worker would ever claim them). */
  includeExhaustedPending?: boolean;
  /** Optional ISO-8601 lower bound on updated_at so old archive jobs are skipped. */
  sinceUpdatedAt?: string;
  correlationId?: string;
  actor?: string;
}

export interface RequeueGateStuckItem {
  jobId: string;
  targetEntityId: string;
  stage: PipelineStageName;
  status: string;
  errorCode: string | null;
  errorMessage: string | null;
  requeued: boolean;
  skipReason?: string;
}

export interface RequeueGateStuckReport {
  dryRun: boolean;
  evaluatedAt: string;
  rewoundTo: PipelineStageName;
  candidates: number;
  requeued: number;
  skipped: number;
  items: RequeueGateStuckItem[];
}

/** True when `to` is strictly earlier than `from` in the pipeline order. */
export function isEarlierStage(to: PipelineStageName, from: PipelineStageName): boolean {
  return ORDERED_PIPELINE_STAGES.indexOf(to) < ORDERED_PIPELINE_STAGES.indexOf(from);
}

/**
 * Selects gate-stuck jobs and moves each one back to an earlier stage with a fresh retry budget.
 * Idempotent: a second run finds nothing to do because the job is no longer in a terminal state.
 */
export function requeueGateStuckJobs(
  jobService: JobService,
  auditService: AuditService,
  options: RequeueGateStuckOptions = {}
): RequeueGateStuckReport {
  const dryRun = options.dryRun === true;
  const rewoundTo: PipelineStageName = options.rewindTo ?? 'TEXT_EXTRACTION';
  const maxAttempts = options.maxAttempts ?? 3;
  const correlationId = options.correlationId ?? crypto.randomUUID();
  const actor = options.actor ?? 'GATE_REQUEUE_OPERATOR';

  if (!isEarlierStage(rewoundTo, 'PUBLISHING_GATE')) {
    throw new Error(`rewindTo must be an earlier stage than PUBLISHING_GATE (got ${rewoundTo})`);
  }

  const candidates = jobService.listRequeueCandidates({
    stage: 'PUBLISHING_GATE',
    errorCodes: [...(options.errorCodes ?? DEFAULT_GATE_FAILURE_CODES)],
    errorMessagePatterns: [...DEFAULT_GATE_MESSAGE_PATTERNS],
    limit: options.limit ?? 500,
    includeExhaustedPending: options.includeExhaustedPending === true,
    sinceUpdatedAt: options.sinceUpdatedAt,
  });

  const items: RequeueGateStuckItem[] = [];
  let requeued = 0;

  for (const job of candidates) {
    items.push({
      jobId: job.job_id,
      targetEntityId: job.target_entity_id,
      stage: job.stage,
      status: job.status,
      errorCode: job.error_code,
      errorMessage: job.error_message,
      requeued: false,
    });
  }

  if (dryRun) {
    return {
      dryRun,
      evaluatedAt: new Date().toISOString(),
      rewoundTo,
      candidates: candidates.length,
      requeued: 0,
      skipped: 0,
      items,
    };
  }

  let skipped = 0;
  for (let i = 0; i < candidates.length; i++) {
    const job: ProcessingJobEntity = candidates[i];
    try {
      const updated = jobService.requeueForReparse(job.job_id, {
        toStage: rewoundTo,
        maxAttempts,
        correlationId,
        actor,
      });
      if (!updated) {
        items[i].skipReason = 'STATE_CHANGED';
        skipped++;
        continue;
      }
      items[i].requeued = true;
      requeued++;
      auditService.record({
        correlationId,
        actor,
        action: 'JOB_GATE_REQUEUED_FOR_REPARSE',
        entityType: 'PROCESSING_JOB',
        entityId: job.job_id,
        stage: rewoundTo,
        status: 'INFO',
        details: {
          previousStage: job.stage,
          previousStatus: job.status,
          previousErrorCode: job.error_code,
          previousErrorMessage: job.error_message,
          targetEntityId: job.target_entity_id,
          maxAttempts,
        },
      });
    } catch (err) {
      items[i].skipReason = `ERROR: ${(err as Error).message}`;
      skipped++;
    }
  }

  if (requeued > 0) {
    auditService.record({
      correlationId,
      actor,
      action: 'JOB_GATE_REQUEUE_BATCH',
      entityType: 'PROCESSING_JOB',
      entityId: 'batch',
      stage: rewoundTo,
      status: 'SUCCESS',
      details: { requeued, skipped, candidates: candidates.length, rewoundTo, maxAttempts },
    });
  }

  return {
    dryRun,
    evaluatedAt: new Date().toISOString(),
    rewoundTo,
    candidates: candidates.length,
    requeued,
    skipped,
    items,
  };
}
