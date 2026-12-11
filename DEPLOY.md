# Deploy Guide (Hinglish)

Ye app ek lagatar chalne wala server hai (SQLite database + PDF storage + scheduler).
Vercel/Netlify jaise serverless par ye NAHI chalega. Persistent disk wala host chahiye:
Render (Web Service + Disk), Railway (Volume), ya koi chhota VPS (Hostinger/DigitalOcean/AWS Lightsail).

## 1. GitHub par daalo
- Is folder ko GitHub repo me push karo (package-lock.json aur Dockerfile ZAROOR include karo).
- .env kabhi commit mat karna.

## 2. Render par (sabse aasaan)
1. render.com -> New -> Web Service -> apna repo chuno.
2. Runtime: Docker (root Dockerfile apne aap use hoga).
3. Disk add karo: Mount path `/app/data` (DATABASE_PATH=/app/data/govjobs.db, DOCUMENT_STORAGE_DIR=/app/data/documents), size 1 GB+ (disk ke liye paid instance chahiye).
4. Environment variables (.env.example dekh kar) daalo, kam se kam:
   - NODE_ENV=production
   - CONTROL_APP_AUTH_TOKEN=<lamba random password>
   - CORS_ALLOWED_ORIGINS=https://<aapka-render-url>
   - GEMINI_API_KEY=<AI Studio se API key>
   - OCR_PROVIDER=gemini, OCR_MODEL=gemini-2.5-flash
   - OMNIHUB_WP_URL, OMNIHUB_WP_USERNAME, OMNIHUB_WP_APP_PASSWORD (WordPress -> Users -> Application Passwords)
   - OMNIHUB_WP_DEFAULT_STATUS=publish (sirf gate-approved posts publish hote hain; blocked kabhi post nahi hote)
   - AUTOMATION_MODE=manual (sab theek chale to scheduled)
5. Deploy. Health check: `https://<url>/health`

## 3. VPS par (Docker)
```
docker build -t omnihub .
docker run -d --name omnihub -p 3000:3000 --env-file .env \
  -v omnihub-data:/app/data -v omnihub-docs:/app/documents omnihub
```

## 4. Sarkari sites block hon to
Kai govt portals India ke bahar ke server ko block/timeout karte hain.
Tab worker ko India region server (jaise AWS Mumbai / DigitalOcean Bangalore) par chalao:
```
docker build -f worker/Dockerfile.production -t omnihub-worker .
docker run -d -p 8080:8080 --env-file worker/.env omnihub-worker
```
Aur main app me: RUNNER_MODE=REMOTE, OFFICIAL_ACQUISITION_WORKER_URL=https://<worker-url>,
OFFICIAL_ACQUISITION_WORKER_TOKEN=<dono jagah same token>.

## Local check
```
npm ci --legacy-peer-deps
npm run lint && npm test && npm run build
npm run dev
```

## OCR engine (hybrid)
- `OCR_ENGINE=hybrid`: page text layer first, then local Tesseract (tessdata_best hin+eng), then Gemini for low-confidence pages.
- Optional tuning: `OCR_TESS_MIN_CONF` (80), `OCR_TESS_MIN_NUMERIC_CONF` (70), `OCR_TESS_DPI` (300), `OCR_TESS_CONCURRENCY`, `OCR_TESS_ACCEPT_ON_FALLBACK_FAILURE` (true).
- Gemini: `OCR_MODEL`, `OCR_FALLBACK_MODEL`, `OCR_TIMEOUT_MS`, `MAX_OCR_TIME`.

## Free OCR fallbacks (low-risk loop)

Order per page: PDF text layer → Tesseract → Gemini → Groq (`qwen/qwen3.8-27b`) → Z.ai (`glm-4.6v-flash`) → unverified Tesseract.

- `GROQ_API_KEY`, `ZAI_API_KEY`: optional; a backend without a key is skipped.
- A backend that returns 429/quota goes on cooldown and the next one takes over.
- Daily caps (persisted in `/app/data/ocr-daily-usage.json`, reset at midnight IST): `OCR_DAILY_CAP_GEMINI` (200), `OCR_DAILY_CAP_GROQ` (60), `OCR_DAILY_CAP_ZAI` (100).
- Cross-check: numbers/dates in the AI text must match Tesseract (`OCR_CROSSCHECK_MIN_AGREEMENT`, default 0.7). Mismatches and unverified Tesseract pages are logged to `/app/data/ocr-review.jsonl` for manual review. Posts stay drafts.
- `OCR_MAX_RETRIES=0` is recommended so a slow Gemini call leaves time for the fallbacks.

## Google Jobs: JobPosting schema + Indexing API

- JobPosting JSON-LD is added only to an open, single-job recruitment notification from a known state source (Bihar, Jharkhand, ...) that has a start and last date. Admit card, result, answer key, syllabus, exam notices, corrigenda and multi-post notifications never get it.
- After the last date (IST) the post stays live with an "Applications Closed" line, no apply link or steps, and no schema.
- Google Indexing API is called (URL_UPDATED) only for those JobPosting posts, and once more when one expires. Everything else is left to the sitemap + IndexNow (Rank Math Instant Indexing's own Google auto-submit is switched off).
- Env: `GOOGLE_INDEXING_ENABLED=true` (off by default), `GOOGLE_INDEXING_SA_JSON`, `GOOGLE_INDEXING_SA_FILE`, or `GOOGLE_INDEXING_SA_FROM_WP=true` (reads the key already saved in the site's Instant Indexing plugin through the OmniHub meta plugin v1.1.0 route `/wp-json/omnihub/v1/indexing-key`, using the OMNIHUB_WP_* admin app password) (service-account key; the account must be an Owner of the site in Search Console), `GOOGLE_INDEXING_DAILY_CAP` (default 100; Google's quota is 200/day).
