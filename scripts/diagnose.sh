#!/usr/bin/env bash
# Read-only diagnostic probe for failing sources, OCR model readiness, and gate blockers.
# Never prints secrets or API keys.
set -euo pipefail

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
echo "=== 4. DB DIAGNOSTIC: OCR_LOW_QUALITY & BLOCKED RECRUITMENT TYPES ==="
docker exec omnihub node --input-type=module -e '
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync("/app/data/govjobs.db", { readOnly: true });
console.log("-- OCR_LOW_QUALITY by source (top 15) --");
for (const r of db.prepare(`
  SELECT sd.source_id, COUNT(*) AS cnt
  FROM documents d
  JOIN source_documents sd ON sd.id = d.source_document_id
  WHERE d.text_extraction_status = '\''OCR_LOW_QUALITY'\''
  GROUP BY sd.source_id ORDER BY cnt DESC LIMIT 15
`).all()) console.log(r.source_id, "|", r.cnt);

console.log("-- Latest OCR quality notes sample (8) --");
for (const r of db.prepare(`
  SELECT page_number, status, SUBSTR(COALESCE(quality_notes, ""), 1, 140) AS notes
  FROM ocr_pages WHERE status = '\''OCR_LOW_QUALITY'\'' ORDER BY created_at DESC LIMIT 8
`).all()) console.log(`p${r.page_number} | ${r.status} | ${r.notes}`);

console.log("-- Recent gate blocked by source (top 15) --");
for (const r of db.prepare(`
  SELECT r.source_id, g.gate_state, COUNT(*) AS cnt
  FROM recruitments r
  JOIN (SELECT recruitment_id, gate_state, MAX(evaluated_at) AS mx FROM publishing_gate_results GROUP BY recruitment_id) g
    ON g.recruitment_id = r.id
  WHERE g.gate_state != '\''PUBLISH_READY'\''
  GROUP BY r.source_id, g.gate_state ORDER BY cnt DESC LIMIT 15
`).all()) console.log(r.source_id, "|", r.gate_state, "|", r.cnt);

console.log("-- Recent blocked sample with notice_category / title (15) --");
for (const r of db.prepare(`
  SELECT r.source_id, g.gate_state, SUBSTR(COALESCE(r.recruitment_title,""),1,70) AS title, g.critical_failures_json
  FROM recruitments r
  JOIN (SELECT recruitment_id, gate_state, critical_failures_json, MAX(evaluated_at) AS mx FROM publishing_gate_results GROUP BY recruitment_id) g
    ON g.recruitment_id = r.id
  WHERE g.gate_state = '\''PUBLISH_BLOCKED'\''
  ORDER BY g.mx DESC LIMIT 15
`).all()) console.log(r.source_id, "|", r.title, "|", r.critical_failures_json);
'
echo "DIAGNOSE: DONE"
