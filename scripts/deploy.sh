#!/usr/bin/env bash
# Deploy latest main to the OmniHub VPS: pull, build a new image, swap it in,
# health-check, and roll back to the previous image on failure.
# Safe to run more than once. Only touches OMNIHUB_WP_DEFAULT_STATUS in /opt/omnihub.env.
# Usage (as root on the VPS):  bash /opt/omnihub/scripts/deploy.sh
# Prints exactly one of: "RESULT: OK", "RESULT: ROLLED BACK", "STOP: <reason>".
set -u
REPO=/opt/omnihub
LOG=/opt/omnihub-deploy.log
RECREATE=/opt/omnihub-recreate.sh
HEALTH_URL=http://127.0.0.1:3000/api/health

# Redact anything that looks like a secret before it reaches the console or the log.
redact() {
  sed -u -E \
    -e 's/(Bearer|Basic)[[:space:]]+[A-Za-z0-9._~+\/=-]+/\1 [REDACTED]/g' \
    -e 's/(([A-Za-z0-9_]*(KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASS|CREDENTIAL|AUTH)[A-Za-z0-9_]*)[[:space:]]*[=:][[:space:]]*)[^[:space:],"]+/\1[REDACTED]/Ig' \
    -e 's#(https?://)[^/@[:space:]]+:[^/@[:space:]]+@#\1[REDACTED]@#g' \
    -e 's/gh[pousr]_[A-Za-z0-9]{20,}/[REDACTED]/g' \
    -e 's/-----BEGIN [A-Z ]*PRIVATE KEY-----.*/[REDACTED PRIVATE KEY]/'
}
exec > >(redact | tee -a "$LOG") 2>&1
trap 'exec >&- 2>&-; wait' EXIT
echo "=== deploy $(date -Is) ==="

img_id() { docker image inspect -f '{{.Id}}' "$1" 2>/dev/null | cut -c8-19; }
stop() { echo "STOP: $*"; echo "state: nothing changed; container still on omnihub:latest=$(img_id omnihub:latest)"; exit 1; }
show_state() {
  docker ps --filter name=omnihub --format '{{.Names}} {{.Image}} {{.Status}}'
  echo "--- last 30 log lines ---"
  docker logs --tail 30 omnihub 2>&1 | redact
  echo "images: latest=$(img_id omnihub:latest) prev=$(img_id omnihub:prev) new=$(img_id omnihub:new)"
}
wait_health() {
  # up to 3 min
  for _ in $(seq 1 18); do
    sleep 10
    if curl -fsS --max-time 5 "$HEALTH_URL" >/dev/null 2>&1; then return 0; fi
  done
  return 1
}

# 0. Pre-checks
[ -d "$REPO/.git" ] || stop "$REPO is not a git checkout"
[ -x "$RECREATE" ] || stop "$RECREATE missing or not executable"
command -v docker >/dev/null || stop "docker not found"
echo "before: latest=$(img_id omnihub:latest) prev=$(img_id omnihub:prev)"

# 1. Code
cd "$REPO" || stop "cannot cd $REPO"
git pull --ff-only || stop "git pull --ff-only failed"
echo "commit: $(git log -1 --oneline)"

# 1b. Auto-publish gate-approved posts (blocked items never reach WordPress), idempotent
ENVF=/opt/omnihub.env
if [ -f "$ENVF" ]; then
  if ! grep -q '^OMNIHUB_WP_DEFAULT_STATUS="\?publish"\?$' "$ENVF"; then
    cp "$ENVF" "$ENVF.bak-wpstatus"
    sed -i '/^OMNIHUB_WP_DEFAULT_STATUS=/d' "$ENVF"
    echo 'OMNIHUB_WP_DEFAULT_STATUS=publish' >> "$ENVF"
  fi
  echo "env: $(grep '^OMNIHUB_WP_DEFAULT_STATUS=' "$ENVF")"
fi

# 2. Swap (only if none exists at all), idempotent
if [ -z "$(swapon --show --noheadings 2>/dev/null)" ]; then
  echo "no swap active; enabling 2G /swapfile"
  if [ ! -f /swapfile ]; then
    (fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048) && chmod 600 /swapfile && mkswap /swapfile >/dev/null
  fi
  swapon /swapfile || echo "WARN: swapon /swapfile failed"
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
free -m
df -h / | tail -1

# 3. Build (failure = nothing changed)
echo "--- docker build ---"
if ! docker build -t omnihub:new . ; then
  stop "docker build failed"
fi
echo "built omnihub:new=$(img_id omnihub:new)"

# 4. Swap images in
if docker image inspect omnihub:latest >/dev/null 2>&1; then
  docker tag omnihub:latest omnihub:prev || stop "could not tag omnihub:prev"
fi
docker tag omnihub:new omnihub:latest || stop "could not tag omnihub:new as latest"
echo "tagged: latest=$(img_id omnihub:latest) prev=$(img_id omnihub:prev)"

# 5. Recreate and health-check
"$RECREATE"
if wait_health; then
  echo "HEALTH: OK"
  if curl -fsS --max-time 5 http://127.0.0.1:3000/api/ready >/dev/null 2>&1; then
    echo "READY: OK"
  else
    echo "READY: NOT_READY (check /api/ready blockers)"
  fi
  show_state
  echo "RESULT: OK"
  exit 0
fi

# 6. Roll back
echo "HEALTH: FAIL after 3 min; logs of failed container:"
show_state
echo "--- rolling back to omnihub:prev ---"
docker tag omnihub:prev omnihub:latest
"$RECREATE"
if wait_health; then echo "rollback HEALTH: OK"; else echo "rollback HEALTH: FAIL"; fi
show_state
echo "RESULT: ROLLED BACK"
exit 1
