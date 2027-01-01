# Changelog

All notable changes to this project are documented in this file.

## Unreleased

### Security
- Removed hardcoded VPS IP, `root` SSH user, password authentication, and un-gated `ops/deploy-request` push-to-deploy from `.github/workflows/deploy-vps.yml`. Deploys now require non-root SSH key secrets (`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`) and passing `CI` (`validate` + `docker`) check-runs.
- Disabled `/wp-json/omnihub/v1/indexing-key` in `wordpress-plugin/omnihub-govjobs-meta.php` by default (requires explicit `OMNIHUB_ALLOW_INDEXING_KEY_ENDPOINT === true`, HTTPS, and `manage_options`).
- Pinned `tessdata_best` traineddata downloads in `Dockerfile` to release tag `4.1.0` instead of floating `main`.
- Added `SECURITY.md` with vulnerability reporting and secret rotation guidance.

### Fixed
- **Publishing gate:** Restricted source-derived `organization` fallback in `src/backend/publishing-gate/gate-rules.ts` to district/civil-court sources (or explicit `ALLOW_SOURCE_ORG_FALLBACK=true`), stopped fabricating `VERIFIED` document evidence, and restored CI failure in `test/publishing-gate/publishing-gate.test.ts`.
- **Job reconciliation:** Separated `inheritedFailedChildren` from `completedChildren` in `src/backend/jobs/job-service.ts` so old failures are never miscounted as completed jobs.
- **WordPress content:** Expanded org mapping, tightened OCR `orgLooksBroken` regex, clearly labeled expired-post PDF links as closed/archived, and wrapped long `How to Apply` and `FAQ` sections in accessible `<details>` accordions.
- **Ops scripts:** Fixed `/app/data` vs `/var/lib/omnihub` path mismatch and switched `scripts/enable-indexing.sh` from unsafe live `docker cp` to online SQLite `VACUUM INTO` backup; fixed `scripts/report.sh` auth header and temp-file cleanup; made `ops/featured-image/featured.py` env-driven, paginated, retry-safe, and resilient when optional fonts/logo are absent; added `/api/ready` logging to `scripts/deploy.sh`.
- **Tests:** Increased `SIGTERM` graceful shutdown wait margin in `test/scheduler/source-discovery-seeder.test.ts` to reduce CI flakiness.

### Documentation & Hygiene
- Removed stray `public/assets/aistudio/regenerate-lockfile_a7479384.yml`.
- Aligned `Dockerfile` `npm ci` command with CI.
- Documented undocumented environment variables in `.env.example`.
- Added `scripts/source-registry-report.mjs` (`npm run report:sources`) as the single source-of-truth report for registry counts.
- Updated `README.md` to schema v6 and accurate source counts (96 Bihar: 91 active / 5 disabled, 88 verified / 6 unverified / 2 needs_browser; plus 5 non-Bihar core sources).
- Added Apache-2.0 `LICENSE`.
