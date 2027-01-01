#!/usr/bin/env bash
# One-shot: enable Google Indexing on the OmniHub VPS container, with backups,
# health check and automatic rollback. Safe to run more than once.
# Usage (as root on the VPS):  bash /opt/omnihub/scripts/enable-indexing.sh
set -u
ENV=/opt/omnihub.env
BAK=/opt/omnihub.env.bak-indexing
DATA_BAK=/opt/omnihub-data-backup-$(date +%Y%m%d)
LOG=/opt/omnihub-indexing.log
exec > >(tee -a "$LOG") 2>&1
echo "=== enable-indexing $(date -Is) ==="

fail() { echo "STOP: $*"; exit 1; }

# 0. Pre-checks
[ -f "$ENV" ] || fail "$ENV missing"
[ -x /opt/omnihub-recreate.sh ] || fail "/opt/omnihub-recreate.sh missing"
docker image inspect omnihub:prev >/dev/null 2>&1 || fail "omnihub:prev image missing (no rollback target)"
docker image inspect omnihub:latest >/dev/null 2>&1 || fail "omnihub:latest image missing"
echo "images: latest=$(docker image inspect -f '{{.Id}}' omnihub:latest | cut -c8-19) prev=$(docker image inspect -f '{{.Id}}' omnihub:prev | cut -c8-19)"

# 1. Backups (env backup only if it does not exist yet, so the pre-change copy is kept)
if [ ! -f "$BAK" ]; then cp -a "$ENV" "$BAK" || fail "env backup failed"; fi
echo "env backup: $(ls -l "$BAK")"
if [ ! -d "$DATA_BAK" ]; then
  mkdir -p "$DATA_BAK" || fail "mkdir $DATA_BAK failed"
  DB_PATH=$(docker exec omnihub printenv DATABASE_PATH 2>/dev/null || true)
  [ -n "$DB_PATH" ] || DB_PATH="/var/lib/omnihub/govjobs.db"
  DOCS_DIR=$(docker exec omnihub printenv DOCUMENT_STORAGE_DIR 2>/dev/null || true)
  [ -n "$DOCS_DIR" ] || DOCS_DIR="/var/lib/omnihub/documents"
  TMP_DB="/tmp/omnihub-backup-$(date +%s).db"
  echo "backing up SQLite database via VACUUM INTO from $DB_PATH"
  docker exec -e DB_PATH="$DB_PATH" -e TMP_DB="$TMP_DB" omnihub node -e "
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(process.env.DB_PATH, { readOnly: true });
    db.exec(\"VACUUM INTO '\" + process.env.TMP_DB.replace(/'/g, \"''\") + \"'\");
    db.close();
  " || fail "online SQLite backup failed"
  docker cp "omnihub:$TMP_DB" "$DATA_BAK/govjobs.db" || fail "copying SQLite backup failed"
  docker exec omnihub rm -f "$TMP_DB" || true
  if docker exec omnihub test -d "$DOCS_DIR" 2>/dev/null; then
    docker cp "omnihub:$DOCS_DIR" "$DATA_BAK/documents" || fail "documents backup failed"
  fi
fi
echo "data backup: $DATA_BAK ($(du -sh "$DATA_BAK" | cut -f1))"

# 2. Env lines, idempotent
sed -i '/^GOOGLE_INDEXING_ENABLED=/d;/^GOOGLE_INDEXING_SA_FROM_WP=/d;/^GOOGLE_INDEXING_DAILY_CAP=/d' "$ENV"
cat >> "$ENV" <<'EOF'
GOOGLE_INDEXING_ENABLED=true
GOOGLE_INDEXING_SA_FROM_WP=true
GOOGLE_INDEXING_DAILY_CAP=100
EOF
echo "env now:"; grep '^GOOGLE_INDEXING' "$ENV"
[ "$(grep -c '^GOOGLE_INDEXING' "$ENV")" = 3 ] || fail "env lines not exactly 3"

# 3. Recreate and health check (up to ~3 min)
/opt/omnihub-recreate.sh
ok=0
for i in $(seq 1 18); do
  sleep 10
  if curl -fsS --max-time 5 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then ok=1; break; fi
done
docker ps --filter name=omnihub --format '{{.Names}} {{.Image}} {{.Status}}'
docker logs --tail 30 omnihub 2>&1 | grep -viE 'key|token|secret|password'

if [ "$ok" = 1 ]; then
  echo "RESULT: OK, health passed, indexing enabled."
  exit 0
fi

# 4. Rollback
echo "Health failed, rolling back..."
cp -a "$BAK" "$ENV"
docker tag omnihub:prev omnihub:latest
/opt/omnihub-recreate.sh
sleep 60
docker ps --filter name=omnihub --format '{{.Names}} {{.Image}} {{.Status}}'
curl -fsS --max-time 5 http://127.0.0.1:3000/api/health >/dev/null 2>&1 && echo "RESULT: ROLLED BACK, old app healthy." || echo "RESULT: ROLLED BACK, old app health check also failing."
exit 2
