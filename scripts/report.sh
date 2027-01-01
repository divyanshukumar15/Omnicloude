#!/usr/bin/env bash
# Read-only production report for the omnihub container. Changes nothing.
set -u
cd "$(dirname "$0")/.."
redact() { sed -E -e 's/(Bearer|Basic)[[:space:]]+[A-Za-z0-9._~+\/=-]+/\1 [REDACTED]/g' \
  -e 's/(([A-Za-z0-9_]*(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)[A-Za-z0-9_]*)[[:space:]]*[=:][[:space:]]*)[^[:space:],"]+/\1[REDACTED]/Ig' \
  -e 's#(https?://)[^/@[:space:]]+:[^/@[:space:]]+@#\1[REDACTED]@#g'; }
echo "=== report $(date -Is) commit $(git log -1 --oneline) ==="
docker ps --filter name=omnihub --format '{{.Names}} {{.Image}} {{.Status}}'
echo "image: $(docker inspect -f '{{.Image}}' omnihub 2>/dev/null | cut -c8-19)"
curl -fsS --max-time 5 http://127.0.0.1:3000/api/health >/dev/null && echo "HEALTH: OK" || echo "HEALTH: FAIL"
echo "--- /api/status (trimmed) ---"
docker exec omnihub node -e '
  const port = process.env.PORT || 3000;
  const tok = process.env.CONTROL_APP_AUTH_TOKEN || process.env.CONTROL_APP_READONLY_TOKEN || "";
  const headers = tok ? { Authorization: `Bearer ${tok}` } : {};
  fetch(`http://127.0.0.1:${port}/api/status`, { headers, signal: AbortSignal.timeout(15000) })
    .then(async (r) => {
      const s = await r.text();
      const j = JSON.parse(s);
      const pick = {
        version: j.version,
        system_status: j.system_status,
        readiness: j.readiness,
        blockers: j.blockers,
        jobs_summary: j.jobs_summary,
        source_health: j.source_health,
        scheduler: j.scheduler && {
          status: j.scheduler.status,
          running: j.scheduler.running,
          automationMode: j.scheduler.automationMode,
          lastPollAt: j.scheduler.lastPollAt,
          error: j.scheduler.error,
          seeder: j.scheduler.seeder,
        },
        wordpress: j.wordpress || j.wordpress_publishing || null,
      };
      console.log(JSON.stringify(pick, null, 1).slice(0, 12000));
    })
    .catch((e) => console.log("status fetch failed:", e.message));
' 2>&1 | redact
echo "--- DB report (read-only) ---"
docker exec -i omnihub node --no-warnings --input-type=module - < scripts/report-db.mjs 2>&1 | redact
echo "--- WP / publish env flags (names + non-secret values) ---"
docker exec omnihub env 2>/dev/null | grep -E '^(WORDPRESS|WP_|PUBLISH|AUTOMATION|SCHEDULER|AUTO_)' | grep -viE 'key|token|secret|password|pass|auth' || true
echo "--- last log lines matching error|warn|fail (from last 2000) ---"
docker logs --tail 2000 omnihub 2>&1 | grep -iE 'error|warn|fail' | tail -80 | cut -c1-400 | redact | grep -viE 'key=|token=|secret=|password='
echo "REPORT: DONE"
