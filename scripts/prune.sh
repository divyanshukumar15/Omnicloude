#!/usr/bin/env bash
# Free disk on the VPS without touching omnihub:latest, omnihub:prev, volumes or /opt/omnihub.env.
set -u
echo "== BEFORE =="; df -h / | tail -1
docker system df || true
KEEP_LATEST=$(docker image inspect -f '{{.Id}}' omnihub:latest 2>/dev/null || true)
KEEP_PREV=$(docker image inspect -f '{{.Id}}' omnihub:prev 2>/dev/null || true)
RUNNING=$(docker inspect -f '{{.Image}}' omnihub 2>/dev/null || true)
echo "keep: latest=${KEEP_LATEST:0:19} prev=${KEEP_PREV:0:19} running=${RUNNING:0:19}"
# stopped containers
docker container prune -f || true
# untagged / dangling images
docker image prune -f || true
# old omnihub images other than latest/prev/running
for id in $(docker images omnihub --format '{{.ID}}' | sort -u); do
  full=$(docker image inspect -f '{{.Id}}' "$id")
  if [ "$full" != "$KEEP_LATEST" ] && [ "$full" != "$KEEP_PREV" ] && [ "$full" != "$RUNNING" ]; then
    docker rmi "$id" 2>/dev/null && echo "removed $id" || echo "kept $id (in use)"
  fi
done
# build cache (safe: never touches running container, omnihub:latest/prev images, volumes, or env)
docker builder prune -af || true
# system logs and apt cache
journalctl --vacuum-size=200M 2>/dev/null || true
apt-get clean 2>/dev/null || true
find /var/log -name '*.gz' -mtime +7 -delete 2>/dev/null || true
echo "== AFTER =="; df -h / | tail -1
docker system df || true
curl -fsS --max-time 5 http://127.0.0.1:3000/health >/dev/null && echo "HEALTH: OK" || echo "HEALTH: FAIL"
