/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Operator CLI: re-run notices stuck at the publishing gate because of the parser, not the notice.
 *
 *   docker exec -it omnihub node src/backend/jobs/requeue-gate-blocked-cli.ts --dry-run
 *   docker exec -it omnihub node src/backend/jobs/requeue-gate-blocked-cli.ts --limit=300
 *
 * Flags:
 *   --dry-run                 report what would be requeued; writes nothing (default ON unless --apply)
 *   --apply                   actually requeue
 *   --limit=N                 max jobs per run (default 500)
 *   --rewind=TEXT_EXTRACTION|STRUCTURED_EXTRACTION   stage to restart from (default TEXT_EXTRACTION)
 *   --max-attempts=N          fresh retry budget (default 3)
 *   --include-exhausted       also pick up PENDING jobs with an exhausted retry budget
 *   --json                    machine-readable output only
 */

import { initDatabase, closeDatabase } from '../database/index.ts';
import { getJobService } from './index.ts';
import { getAuditService } from '../audit/index.ts';
import { requeueGateStuckJobs, type RequeueGateStuckOptions } from './gate-requeue.ts';
import { logger } from '../config/logger.ts';

interface CliOptions {
  apply: boolean;
  limit?: number;
  rewindTo?: RequeueGateStuckOptions['rewindTo'];
  maxAttempts?: number;
  sinceDays?: number;
  includeExhaustedPending: boolean;
  json: boolean;
  invalidReason?: string;
}

export function parseRequeueCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = { apply: false, includeExhaustedPending: false, json: false };
  for (const arg of argv) {
    if (arg === '--apply') opts.apply = true;
    else if (arg === '--dry-run') opts.apply = false;
    else if (arg === '--include-exhausted') opts.includeExhaustedPending = true;
    else if (arg === '--json') opts.json = true;
    else if (arg.startsWith('--limit=')) {
      const n = Number(arg.slice('--limit='.length));
      if (!Number.isInteger(n) || n < 1) return { ...opts, invalidReason: `Invalid --limit: ${arg}` };
      opts.limit = n;
    } else if (arg.startsWith('--max-attempts=')) {
      const n = Number(arg.slice('--max-attempts='.length));
      if (!Number.isInteger(n) || n < 1) return { ...opts, invalidReason: `Invalid --max-attempts: ${arg}` };
      opts.maxAttempts = n;
    } else if (arg.startsWith('--since-days=')) {
      const n = Number(arg.slice('--since-days='.length));
      if (!Number.isInteger(n) || n < 1) return { ...opts, invalidReason: `Invalid --since-days: ${arg}` };
      opts.sinceDays = n;
    } else if (arg.startsWith('--rewind=')) {
      const value = arg.slice('--rewind='.length);
      if (value !== 'TEXT_EXTRACTION' && value !== 'STRUCTURED_EXTRACTION') {
        return { ...opts, invalidReason: `Invalid --rewind: ${arg}` };
      }
      opts.rewindTo = value;
    } else if (arg === '--help' || arg === '-h') {
      return { ...opts, invalidReason: 'help' };
    }
  }
  return opts;
}

const USAGE = `Requeue gate-stuck notices for re-parsing.

  --dry-run            report only (default)
  --apply              requeue for real
  --limit=N            max jobs per run (default 500)
  --since-days=N       only jobs updated in the last N days (skip old archives)
  --rewind=STAGE       TEXT_EXTRACTION (default) | STRUCTURED_EXTRACTION
  --max-attempts=N     fresh retry budget (default 3)
  --include-exhausted  also PENDING jobs whose retry budget is spent
  --json               machine-readable output`;

async function main(): Promise<number> {
  const opts = parseRequeueCliArgs(process.argv.slice(2));
  if (opts.invalidReason) {
    if (opts.invalidReason === 'help') {
      console.log(USAGE);
      return 0;
    }
    console.error(opts.invalidReason);
    console.error(USAGE);
    return 2;
  }

  initDatabase();
  try {
    const sinceUpdatedAt = opts.sinceDays
      ? new Date(Date.now() - opts.sinceDays * 86400_000).toISOString()
      : undefined;
    const report = requeueGateStuckJobs(getJobService(), getAuditService(), {
      dryRun: !opts.apply,
      limit: opts.limit,
      rewindTo: opts.rewindTo,
      maxAttempts: opts.maxAttempts,
      includeExhaustedPending: opts.includeExhaustedPending,
      sinceUpdatedAt,
      actor: 'GATE_REQUEUE_CLI',
    });

    if (opts.json) {
      console.log(JSON.stringify(report));
    } else {
      console.log(
        `Gate requeue (${report.dryRun ? 'DRY RUN' : 'APPLIED'}): ${report.candidates} candidate(s), ` +
          `${report.requeued} requeued, ${report.skipped} skipped -> restarts at ${report.rewoundTo}`
      );
      const preview = report.items.slice(0, 25);
      for (const item of preview) {
        console.log(
          `  ${item.requeued ? 'REQUEUED' : 'pending '} ${item.jobId} status=${item.status} ` +
            `code=${item.errorCode ?? '-'} target=${item.targetEntityId.slice(0, 40)}` +
            (item.skipReason ? ` (${item.skipReason})` : '')
        );
      }
      if (report.items.length > preview.length) {
        console.log(`  ... ${report.items.length - preview.length} more (use --json for the full list)`);
      }
      if (report.dryRun && report.candidates > 0) {
        console.log('Nothing was changed. Re-run with --apply to requeue these jobs.');
      }
    }
    return 0;
  } catch (err) {
    logger.error('Gate requeue CLI failed', err);
    console.error(`FAILED: ${(err as Error).message}`);
    return 1;
  } finally {
    closeDatabase();
  }
}

if (
  process.argv[1] &&
  (process.argv[1].endsWith('requeue-gate-blocked-cli.ts') ||
    process.argv[1].endsWith('requeue-gate-blocked-cli.js'))
) {
  main()
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
