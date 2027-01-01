# OmniHub Daily — Brand Differentiation Roadmap

Most Indian government job portals share the same weaknesses: copied unverified notices, spammy ad-like buttons, long unreadable HTML tables, dead/expired posts masquerading as active jobs, broken SEO schema, and missed district/court notifications.

This document maps each competitor weakness to what **OmniHub Daily** does differently — and its current implementation status.

## Competitor Gap → OmniHub Daily Moat

| Competitor Weakness | OmniHub Daily Standard | Status |
|---|---|---|
| Unverified / WhatsApp-forwarded posts | Official PDF URL + SHA-256 checksum + IST `Last verified` date + fail-closed `PublishingGate` | Implemented (`gate-rules.ts`, `content-builder.ts`) |
| Misleading active "Apply / Download" buttons on expired jobs | Amber archived top box (`omnihub-verified-box--closed`), `Applications Closed` banner, `Apply Online` & `How to Apply` removed, PDF labeled `View Archived Notice (Closed)` | Implemented (`content-builder.ts`) |
| 5-screen-long messy HTML tables | Quick Dates/Links summary card at top + collapsible `<details class="omnihub-accordion">` for `How to Apply` and `FAQ` + clean responsive table styling | Implemented (`content-builder.ts`, `omnihub-brand-ux.php`) |
| Weak `Related posts` / self-linking / "No related posts" | `[omnihub_related_jobs]` shortcode matching same `omnihub_source_id` / category, excluding current post, silent when empty | Implemented (`wordpress-plugin/omnihub-brand-ux.php`) |
| Missing `favicon.ico` (404) & raw empty categories | 301 `/favicon.ico` → configured Site Icon + clean empty-category guidance card | Implemented (`wordpress-plugin/omnihub-brand-ux.php`) |
| Missed Bihar district & civil-court jobs | Single source-of-truth registry (`npm run report:sources`): **96 Bihar sources** (91 active / 5 disabled; 88 verified / 6 unverified / 2 `needs_browser`) + **5 core central/UP sources** | Registry built; 8 Bihar gaps remaining |
| Corrigendum / extended-deadline blindness | Automatic `applyCorrigendumOverrides()` + dedicated `Corrigendum / Updates` comparison table | Implemented (`content-builder.ts`) |
| Spammy `JobPosting` schema on Admit Cards / Results | Strict `decideJobPosting()` gate + automatic removal after IST last date | Implemented (`job-posting-schema.ts`) |
| Insecure deployments & broken CI | Non-root SSH key deploy gated on passing CI (`validate` + `docker`); indexing-key endpoint off by default | Implemented (`deploy-vps.yml`, `omnihub-govjobs-meta.php`, `SECURITY.md`) |

## Next Live Actions (Requires WP Admin / VPS Access)

1. Upload `wordpress-plugin/omnihub-govjobs-meta.php` and `wordpress-plugin/omnihub-brand-ux.php` to `wp-content/mu-plugins/`.
2. Set a Site Icon in WordPress Customize (activates the `/favicon.ico` redirect).
3. Replace any theme/plugin "Related posts: No related posts" widget with `[omnihub_related_jobs limit="5"]`.
4. Audit existing WP content/snippets for `PDF-url=1` links and old+new duplicated post sections (neither is emitted by `Omnicloude`).
5. Run `npm run report:sources` before publishing any source-count claims; work down the 6 `unverified` and 2 `needs_browser` Bihar sources next.
6. Add Telegram/WhatsApp verified channel alerts (only gate-approved posts) and a clean "Today's Closing Soon" block once live WP UX is stable.
