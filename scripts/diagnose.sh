#!/usr/bin/env bash
# Read-only diagnostic probe for failing sources, OCR model readiness, and gate blockers.
# Never prints secrets or API keys.
set -euo pipefail

echo "=== 0. VPS HEALTH, READY JSON & SECURITY UPDATES ==="
uptime || true
free -h | head -n 2 || true
df -h / /var/lib/docker 2>/dev/null | head -n 3 || true
systemctl --failed --no-pager --no-legend 2>/dev/null | head -n 10 || true
if [ -x /usr/lib/update-notifier/apt-check ]; then
  echo "APT_CHECK=$(/usr/lib/update-notifier/apt-check 2>&1 || true) (total;security)"
fi
echo "-- docker container --"
docker ps --filter name=omnihub --format '{{.Names}} | {{.Image}} | {{.Status}}' || true
echo "-- GET /api/ready exact body --"
curl -sS -w "\n__READY_HTTP__=%{http_code} time=%{time_total}s\n" --max-time 15 http://127.0.0.1:3000/api/ready || true
echo ""

echo "=== 1. LIVE SOURCE HTTP/TLS/STRUCTURE PROBES (from VPS) ==="
probe() {
  local id="$1"
  local url="$2"
  local tmp="/tmp/ohd_probe_$$.html"
  local res
  res=$(curl -sS -L -A "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 OmniHub-GovJobs/1.1" \
    --connect-timeout 8 --max-time 15 -D - -o "$tmp" -w "\n__META__ code=%{http_code} time=%{time_total}s size=%{size_download} final=%{url_effective}" "$url" 2>&1 || true)
  local meta
  meta=$(echo "$res" | grep '__META__' | tail -1 || echo "curl_failed: $(echo "$res" | tail -1)")
  local title=""
  local hints=""
  if [ -f "$tmp" ]; then
    title=$(grep -oiE '<title[^>]*>[^<]{0,120}</title>' "$tmp" | head -1 | tr '\r\n' ' ' | sed 's/<[^>]*>//g' || true)
    hints="table=$(grep -ci '<table' "$tmp" || true) tr=$(grep -ci '<tr' "$tmp" || true) pdf=$(grep -ci '\.pdf' "$tmp" || true) tender-panel=$(grep -ci 'tender-panel' "$tmp" || true) s3waas=$(grep -ci 's3waas\|data-table\|notice' "$tmp" || true) app-root=$(grep -ci 'app-root' "$tmp" || true)"
    rm -f "$tmp"
  fi
  echo "[$id] $url"
  echo "  $meta"
  echo "  title=${title:0:110} | $hints"
}

probe "IN-CENTRAL-RRB-CDG" "https://rrbcdg.gov.in/"
probe "IN-CENTRAL-RRB-WWW" "https://www.rrbcdg.gov.in/"
probe "IN-CENTRAL-RRB-MUM" "https://rrbmumbai.gov.in/"
probe "IN-CENTRAL-RRB-CHN" "https://rrbchennai.gov.in/"
probe "IN-CENTRAL-RRB-KOL" "https://rrbkolkata.gov.in/"
probe "IN-CENTRAL-RRB-SEC" "https://rrbsecunderabad.gov.in/"
probe "IN-CENTRAL-RRB-PAT" "https://rrbpatna.gov.in/"
probe "IN-CENTRAL-RRB-MFP" "https://rrbmuzaffarpur.gov.in/"
probe "IN-BIHAR-JEEVIKA" "https://brlps.in/Career"
probe "IN-BIHAR-DCOURT-DARBHANGA" "https://darbhanga.dcourts.gov.in/notice-category/recruitments/"
probe "IN-BIHAR-DCOURT-ARARIA" "https://araria.dcourts.gov.in/notice-category/recruitments/"
probe "IN-BIHAR-CSBC" "https://csbc.bihar.gov.in/"
probe "IN-BIHAR-CUSB" "https://www.cusb.ac.in/"
probe "IN-BIHAR-DIST-JEHANABAD" "https://jehanabad.nic.in/notice_category/recruitment/"
probe "IN-BIHAR-DIST-KHAGARIA" "https://khagaria.nic.in/notice_category/recruitment/"
probe "IN-BIHAR-DIST-LAKHISARAI" "https://lakhisarai.nic.in/notice_category/recruitment/"

echo ""
echo "=== 2. OCR ENV FLAGS (NON-SECRET PRESENCE ONLY) ==="
docker exec omnihub node -e '
const names = [
  "OCR_PROVIDER", "OCR_ENGINE", "OCR_MODEL", "OCR_FALLBACK_MODEL",
  "TESS_LANG", "OCR_DPI", "AUTOMATION_MODE", "RUNNER_MODE",
  "TRUST_PROXY", "GOOGLE_INDEXING_SA_FROM_WP", "ALLOW_SOURCE_ORG_FALLBACK"
];
for (const n of names) console.log(`${n}=${process.env[n] ?? "(unset)"}`);
const secrets = ["GEMINI_API_KEY", "GROQ_API_KEY", "ZAI_API_KEY", "GOOGLE_INDEXING_SA_JSON", "GOOGLE_INDEXING_SA_FILE"];
for (const n of secrets) console.log(`${n}=${process.env[n]?.trim() ? "SET" : "UNSET"}`);
'

echo ""
echo "=== 3. LIVE GEMINI MODEL METADATA PROBE (READ-ONLY, ZERO TOKENS) ==="
docker exec omnihub node --input-type=module -e '
const key = (process.env.GEMINI_API_KEY || "").trim();
if (!key) { console.log("GEMINI_API_KEY unset"); process.exit(0); }
const models = [process.env.OCR_MODEL || "gemini-2.5-flash", process.env.OCR_FALLBACK_MODEL || "", "gemini-2.5-flash", "gemini-2.0-flash"].filter((v, i, a) => v && a.indexOf(v) === i);
for (const m of models) {
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}`, {
      headers: { "x-goog-api-key": key },
      signal: AbortSignal.timeout(10000),
    });
    const text = await r.text();
    let msg = "";
    try { const j = JSON.parse(text); msg = j.name ? `OK display=${j.displayName} methods=${(j.supportedGenerationMethods||[]).join(",")}` : (j.error?.message || text.slice(0,120)); } catch { msg = text.slice(0,120); }
    console.log(`MODEL ${m} -> HTTP ${r.status} | ${msg}`);
  } catch (e) {
    console.log(`MODEL ${m} -> ERR ${e.message}`);
  }
}
'

echo ""
echo "=== 4. DB DIAGNOSTIC: PIPELINE FUNNEL, OCR & GATE BLOCKERS ==="
docker exec omnihub node --input-type=module -e '
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync("/app/data/govjobs.db", { readOnly: true });

console.log("-- Pipeline totals --");
for (const [label, sql] of [
  ["sources", "SELECT COUNT(*) AS c FROM sources"],
  ["sources_active", "SELECT COUNT(*) AS c FROM sources WHERE is_active = 1"],
  ["source_documents", "SELECT COUNT(*) AS c FROM source_documents"],
  ["documents", "SELECT COUNT(*) AS c FROM documents"],
  ["recruitments", "SELECT COUNT(*) AS c FROM recruitments"],
  ["publishing_records", "SELECT COUNT(*) AS c FROM publishing_records"],
]) {
  try { console.log(label, "=", db.prepare(sql).get().c); } catch (e) { console.log(label, "ERR:", e.message); }
}

console.log("-- documents by extraction_status --");
for (const r of db.prepare("SELECT extraction_status, COUNT(*) AS cnt FROM documents GROUP BY extraction_status ORDER BY cnt DESC").all())
  console.log(r.extraction_status, "|", r.cnt);

console.log("-- publishing_records by publish_status --");
try {
  for (const r of db.prepare("SELECT publish_status, COUNT(*) AS cnt FROM publishing_records GROUP BY publish_status ORDER BY cnt DESC").all())
    console.log(r.publish_status, "|", r.cnt);
} catch (e) { console.log("pub_rec ERR:", e.message); }

console.log("-- processing_jobs by status (top 10) --");
try {
  for (const r of db.prepare("SELECT stage, status, COUNT(*) AS cnt FROM processing_jobs GROUP BY stage, status ORDER BY cnt DESC LIMIT 12").all())
    console.log(r.stage, "|", r.status, "|", r.cnt);
} catch (e) { console.log("jobs ERR:", e.message); }

console.log("-- OCR_LOW_QUALITY by source (top 15) --");
for (const r of db.prepare(`
  SELECT sd.source_id, COUNT(*) AS cnt
  FROM documents d
  JOIN source_documents sd ON sd.id = d.source_document_id
  WHERE d.extraction_status = '\''OCR_LOW_QUALITY'\''
  GROUP BY sd.source_id ORDER BY cnt DESC LIMIT 15
`).all()) console.log(r.source_id, "|", r.cnt);

console.log("-- Latest ocr_page_cache status summary --");
try {
  for (const r of db.prepare("SELECT status, provider, model_version, COUNT(*) AS cnt FROM ocr_page_cache GROUP BY status, provider, model_version ORDER BY cnt DESC LIMIT 12").all())
    console.log(r.status, "|", r.provider, "|", r.model_version, "|", r.cnt);
} catch (e) { console.log("ocr_page_cache ERR:", e.message); }

console.log("-- Latest publishing_gate_evaluations by state --");
try {
  for (const r of db.prepare(`
    SELECT g.gate_state, COUNT(*) AS cnt
    FROM recruitments r
    JOIN (SELECT recruitment_id, gate_state, MAX(evaluated_at) AS mx FROM publishing_gate_evaluations GROUP BY recruitment_id) g
      ON g.recruitment_id = r.id
    GROUP BY g.gate_state ORDER BY cnt DESC
  `).all()) console.log(r.gate_state, "|", r.cnt);
} catch (e) { console.log("gate ERR:", e.message); }

console.log("-- Top blocked critical failure codes --");
try {
  const counts = {};
  for (const r of db.prepare(`
    SELECT g.critical_failures_json
    FROM (SELECT recruitment_id, gate_state, critical_failures_json, MAX(evaluated_at) AS mx FROM publishing_gate_evaluations GROUP BY recruitment_id) g
    WHERE g.gate_state = '\''PUBLISH_BLOCKED'\''
  `).all()) {
    try {
      const arr = JSON.parse(r.critical_failures_json || "[]");
      for (const item of arr) {
        const k = typeof item === "string" ? item : (item.code || item.rule || JSON.stringify(item).slice(0, 50));
        counts[k] = (counts[k] || 0) + 1;
      }
    } catch {}
  }
  for (const [k, v] of Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0, 15)) console.log(k, "|", v);
} catch (e) { console.log("blocked_codes ERR:", e.message); }

console.log("-- Unhealthy sources (consecutive_failures >= 3) --");
try {
  for (const r of db.prepare("SELECT source_id, consecutive_failures, status, last_http_status, backoff_until FROM source_health WHERE consecutive_failures >= 3 ORDER BY consecutive_failures DESC LIMIT 15").all())
    console.log(r.source_id, "| fails=", r.consecutive_failures, "| status=", r.status, "| http=", r.last_http_status, "| backoff=", r.backoff_until);
} catch (e) { console.log("source_health ERR:", e.message); }
'
echo "DIAGNOSE: DONE"
