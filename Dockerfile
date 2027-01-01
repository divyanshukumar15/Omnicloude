# Control app (API + UI + scheduler)
FROM node:22-slim AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim AS runtime
WORKDIR /app
# Local OCR stack: poppler (page render), ImageMagick (cleanup), Tesseract with tessdata_best hin+eng
# Pin tessdata_best to release tag 4.1.0 for reproducible builds.
ARG TESSDATA_BEST_REF=4.1.0
RUN apt-get update && apt-get install -y --no-install-recommends \
      tesseract-ocr poppler-utils imagemagick ca-certificates curl \
 && TD=$(dirname $(find /usr/share/tesseract-ocr -name eng.traineddata | head -1)) \
 && for l in hin eng; do curl -fsSL --retry 3 --retry-delay 2 -o "$TD/$l.traineddata" "https://github.com/tesseract-ocr/tessdata_best/raw/${TESSDATA_BEST_REF}/$l.traineddata"; done \
 && apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 \
    DATABASE_PATH=/var/lib/omnihub/govjobs.db \
    DOCUMENT_STORAGE_DIR=/var/lib/omnihub/documents
COPY --from=builder /app /app
RUN mkdir -p /var/lib/omnihub/documents && chown -R node:node /var/lib/omnihub /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.ts"]
