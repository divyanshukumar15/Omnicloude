# Security Policy

## Reporting a Vulnerability

If you discover a security issue in OmniHub GovJobs Automation AI (credentials exposure, SSRF, auth bypass, WordPress REST exposure, or pipeline integrity issues), **do not open a public issue** containing secrets or exploit payloads.

Instead, report it privately to the repository maintainer via GitHub Security Advisories (`Security` -> `Report a vulnerability`).

## Mandatory Secret Rotation Checklist

If this repository was previously deployed with hardcoded VPS IPs, root SSH passwords, or REST-exposed Google service-account keys:

1. **VPS Access**
   - Create a dedicated non-root deploy user (with narrowly scoped Docker permissions).
   - Switch to SSH deploy keys and disable root SSH login & password authentication in `/etc/ssh/sshd_config`.
   - Rotate the VPS root password and any existing `VPS_PASSWORD` secret.
   - Configure GitHub Actions secrets: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, and optional `VPS_PORT`.
2. **WordPress**
   - Revoke and regenerate the WordPress Application Password used by `OMNIHUB_WP_APP_PASSWORD`.
   - Keep `/wp-json/omnihub/v1/indexing-key` **disabled** (the default in `omnihub-govjobs-meta.php`).
3. **Google Cloud Indexing API**
   - If the Google service-account JSON key was ever returned over HTTP, logged, or stored in a public place, revoke it in Google Cloud IAM and issue a new least-privilege key.
   - Supply it directly to the server via `GOOGLE_INDEXING_SA_FILE` (outside the git repo) or `GOOGLE_INDEXING_SA_JSON`.
4. **Application Tokens**
   - Rotate `CONTROL_APP_AUTH_TOKEN`, `CONTROL_APP_READONLY_TOKEN`, `INTERNAL_TRUSTED_TOKEN`, `OFFICIAL_ACQUISITION_WORKER_TOKEN`, `GEMINI_API_KEY`, `GROQ_API_KEY`, and `ZAI_API_KEY`.
5. **Backups & Repository**
   - Never commit `.env`, SQLite `.db` files, backups, or private keys.
   - Verify `deploy-vps.yml` only deploys commits whose `CI` jobs (`validate`, `docker`) succeeded.
