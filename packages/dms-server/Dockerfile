# DMS Server — Docker image with DAMA/GIS support
# Includes GDAL for GIS dataset processing, Sharp for image processing,
# and all native build dependencies.
#
# Build:  docker build -t dms-server .
# Run:    docker run -d --env-file .env -p 5555:5555 -v dms-data:/app/var --name dms-server dms-server
#
# Environment variables (see documentation for full list):
#   PORT                        Server port (default: 5555)
#   DMS_DB_ENV                  DMS database config name
#   DMS_AUTH_DB_ENV             Auth database config name
#   DMS_PUBLIC_URL              Public URL for tile metadata (e.g., https://dmsserver.availabs.org).
#                               Falls back to https://dmsserver.availabs.org if unset; non-AVAIL
#                               deploys MUST set this so absolute tile URLs are written correctly.
#   DAMA_SERVER_URL             Deprecated alias for DMS_PUBLIC_URL; honoured for back-compat with
#                               existing deploys but the worker logs a warning when read from it.
#   DMS_STORAGE_TYPE            Storage backend: 'local' (default) or 's3'
#   AWS_*                       S3 credentials (when DMS_STORAGE_TYPE=s3)

# Node 24 LTS on Debian 13 (ITS #1, 2026-12-20; was node:22-bookworm-slim)
FROM node:24-trixie-slim

WORKDIR /app

# Native dependencies:
#   gdal-bin + libgdal-dev  — ogr2ogr CLI + gdal-async Node bindings
#   build-essential + python3 — native addon compilation (gdal-async, sharp, better-sqlite3)
#   zip — download file creation
#   chromium + fonts — PDF export renders site pages headless (src/pdf, puppeteer-core); same
#                      packages and env as dms-template's deploy image
RUN apt-get update && apt-get install -y \
      gdal-bin \
      libgdal-dev \
      build-essential \
      python3 \
      zip \
      chromium \
      fonts-liberation \
      --no-install-recommends && \
    apt-get clean && \
    rm -rf /var/lib/apt/lists/*

# Copy package files first for layer caching
COPY package*.json ./
RUN PUPPETEER_SKIP_DOWNLOAD=true npm install --omit=dev
# The opt-in features (GIS uploads, PDF export, the perf runner) are optional peer dependencies: npm installs
# them only when named. npm 11 (Node 24) answers "up to date" and installs nothing when the named packages are
# the project's own optional peers, so their entries are taken out for this install and package.json is put
# back as committed afterwards (2026-12-20; npm 10 installed them either way).
RUN cp package.json /tmp/package.json && npm pkg delete peerDependencies peerDependenciesMeta && \
    PUPPETEER_SKIP_DOWNLOAD=true npm install --omit=dev --no-save gdal-async@^3.9.0 puppeteer-core@^24.43.1 pdf-lib@^1.17.1 playwright-core@^1.62.1 && \
    cp /tmp/package.json package.json

# Copy server source (includes db configs)
COPY src/ ./src/

# Persistent storage: host ID, upload temp files, local file storage
VOLUME /app/var

ENV NODE_ENV=production
# PDF export uses the image's Chromium, never a bundled download
ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
ENV PORT=5555

EXPOSE 5555

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://localhost:' + (process.env.PORT || 5555) + '/graph', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({method:'get',paths:[['dms','data','_ping+_ping','length']]})}).then(r=>r.ok?process.exit(0):process.exit(1)).catch(()=>process.exit(1))"

CMD ["node", "--max-http-header-size=1048576", "src/index.js"]
