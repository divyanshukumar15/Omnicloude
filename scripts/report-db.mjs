// Read-only production report. Runs INSIDE the omnihub container:
//   docker exec -i omnihub node --no-warnings --input-type=module - < scripts/report-db.mjs
// Opens the SQLite database read-only; never writes.
import { DatabaseSync } from 'node:sqlite';
const path = process.env.DATABASE_PATH || '/var/lib/omnihub/govjobs.db';
const db = new DatabaseSync(path, { readOnly: true });
const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
const q = (sql, ...a) => { try { return db.prepare(sql).all(...a); } catch (e) { return [{ error: String(e.message) }]; } };
const red = (s) => String(s ?? '').replace(/(key|token|secret|password|authorization)[^\s,;]*/gi, '[REDACTED]');
const t = (title, rows, cols) => {
  console.log(`\n== ${title} (${rows.length}) ==`);
  if (!rows.length) return;
  cols = cols || Object.keys(rows[0]);
  console.log(cols.join(' | '));
  for (const r of rows) console.log(cols.map((c) => red(r[c]).replace(/\s+/g, ' ').slice(0, 160)).join(' | '));
};
console.log(`db=${path} now=${new Date().toISOString()}`);
t('sources (registry rows in DB)', q(`SELECT id, is_active, type, substr(base_url,1,60) AS base_url FROM sources ORDER BY id`));
t('source_health', q(`SELECT source_id, tier, status, last_ok_at, last_checked_at, consecutive_failures, last_item_count, last_http_status, substr(last_error,1,140) AS last_error, backoff_until FROM source_health ORDER BY status, source_id`));
t('source_health status counts', q(`SELECT status, COUNT(*) n FROM source_health GROUP BY status`));
t('discovery runs last 24h by source/status', q(`SELECT source_id, adapter_status, COUNT(*) n, MAX(started_at) last, SUM(records_found) recs, SUM(documents_found) docs FROM source_discovery_runs WHERE started_at >= ? GROUP BY source_id, adapter_status ORDER BY source_id`, since));
t('discovery runs last 24h overall', q(`SELECT adapter_status, COUNT(*) n FROM source_discovery_runs WHERE started_at >= ? GROUP BY adapter_status`, since));
t('latest discovery error per failing source (24h)', q(`SELECT source_id, adapter_status, http_status, error_code, substr(error_message,1,160) AS err, started_at FROM source_discovery_runs r WHERE started_at >= ? AND adapter_status NOT IN ('PASS','SUCCESS','SUCCESS_WITH_VALID_DOCUMENT','SUCCESS_WITH_NOTICES','SUCCESS_NO_RELEVANT_NOTICES') AND started_at = (SELECT MAX(started_at) FROM source_discovery_runs r2 WHERE r2.source_id = r.source_id AND r2.adapter_status = r.adapter_status) ORDER BY source_id`, since));
t('source_documents by source/status', q(`SELECT source_id, status, COUNT(*) n, MAX(discovered_at) last FROM source_documents GROUP BY source_id, status ORDER BY source_id`));
t('source_documents discovered last 24h', q(`SELECT source_id, COUNT(*) n FROM source_documents WHERE discovered_at >= ? GROUP BY source_id`, since));
t('documents by validation/extraction', q(`SELECT validation_status, extraction_status, COUNT(*) n FROM documents GROUP BY 1,2`));
t('processing_jobs by stage/status', q(`SELECT stage, status, COUNT(*) n, MAX(updated_at) last FROM processing_jobs GROUP BY stage, status ORDER BY stage, status`));
t('processing_jobs errors (top)', q(`SELECT stage, status, error_code, substr(error_message,1,140) AS msg, COUNT(*) n FROM processing_jobs WHERE status IN ('FAILED','PARTIAL_FAILED') OR error_code IS NOT NULL GROUP BY 1,2,3,4 ORDER BY n DESC LIMIT 25`));
t('recruitments by source/status', q(`SELECT source_id, status, COUNT(*) n FROM recruitments GROUP BY 1,2 ORDER BY 1`));
t('gate decisions (latest per recruitment)', q(`SELECT decision, gate_state, COUNT(*) n FROM publishing_gate_evaluations g WHERE evaluated_at = (SELECT MAX(evaluated_at) FROM publishing_gate_evaluations g2 WHERE g2.recruitment_id = g.recruitment_id) GROUP BY 1,2`));
t('gate critical failure codes (latest per recruitment)', q(`SELECT j.value AS code, COUNT(*) n FROM publishing_gate_evaluations g, json_each(g.critical_failures_json) j WHERE g.evaluated_at = (SELECT MAX(evaluated_at) FROM publishing_gate_evaluations g2 WHERE g2.recruitment_id = g.recruitment_id) GROUP BY 1 ORDER BY n DESC`));
t('blocked recruitments detail (latest 25)', q(`SELECT r.source_id, substr(r.title,1,70) AS title, g.critical_failures_json AS codes, substr(g.reasons_json,1,220) AS reasons, g.evaluated_at FROM publishing_gate_evaluations g JOIN recruitments r ON r.id = g.recruitment_id WHERE g.decision='BLOCKED' AND g.evaluated_at = (SELECT MAX(evaluated_at) FROM publishing_gate_evaluations g2 WHERE g2.recruitment_id = g.recruitment_id) ORDER BY g.evaluated_at DESC LIMIT 25`));
t('publishing_records by status', q(`SELECT platform, publish_status, post_status, COUNT(*) n, MAX(updated_at) last FROM publishing_records GROUP BY 1,2,3`));
t('last 10 WordPress posts', q(`SELECT p.external_post_id AS wp_id, p.post_status, p.publish_status, r.source_id, substr(r.title,1,80) AS title, p.published_at, p.permalink, substr(p.error_message,1,100) AS err FROM publishing_records p LEFT JOIN recruitments r ON r.id = p.recruitment_id ORDER BY COALESCE(p.published_at, p.updated_at) DESC LIMIT 10`));
t('audit errors last 24h', q(`SELECT action, stage, status, COUNT(*) n FROM audit_logs WHERE created_at >= ? AND status NOT IN ('SUCCESS','COMPLETED','OK','INFO') GROUP BY 1,2,3 ORDER BY n DESC LIMIT 20`, since));
// --- queue diagnostics ---
const nowIso = new Date().toISOString();
t('PENDING jobs claimability', q(`SELECT stage, (attempts >= max_attempts) AS exhausted, (claimed_by IS NOT NULL) AS claimed, (next_retry_at > ?) AS waiting_retry, COUNT(*) n, MIN(next_retry_at) min_retry, MAX(next_retry_at) max_retry, MIN(created_at) oldest FROM processing_jobs WHERE status='PENDING' GROUP BY 1,2,3,4`, nowIso));
t('PENDING sample (10)', q(`SELECT job_id, stage, target_entity_type AS tt, substr(target_entity_id,1,40) AS target, attempts, max_attempts, next_retry_at, error_code, substr(error_message,1,120) AS err, substr(metadata_json,1,200) AS meta FROM processing_jobs WHERE status='PENDING' ORDER BY created_at LIMIT 10`));
t('PAUSED SOURCE_DISCOVERY parents', q(`SELECT job_id, target_entity_id, created_at, updated_at, substr(metadata_json,1,260) AS meta FROM processing_jobs WHERE status='PAUSED' AND stage='SOURCE_DISCOVERY'`));
t('children of paused discovery parents by stage/status', q(`SELECT c.stage, c.status, COUNT(*) n FROM processing_jobs c WHERE c.parent_job_id IN (SELECT job_id FROM processing_jobs WHERE status='PAUSED') GROUP BY 1,2`));
t('DOCUMENT_DISCOVERY/DOWNLOAD FAILED error codes', q(`SELECT stage, error_code, substr(error_message,1,150) AS msg, COUNT(*) n, MAX(updated_at) last FROM processing_jobs WHERE stage IN ('DOCUMENT_DISCOVERY','DOCUMENT_DOWNLOAD') AND status='FAILED' GROUP BY 1,2,3 ORDER BY n DESC LIMIT 15`));
t('discovery run metrics (latest per source, 24h)', q(`SELECT source_id, adapter_status, records_found, documents_found, substr(metrics_json,1,300) AS metrics FROM source_discovery_runs r WHERE started_at >= ? AND started_at = (SELECT MAX(started_at) FROM source_discovery_runs r2 WHERE r2.source_id=r.source_id)`, since));
