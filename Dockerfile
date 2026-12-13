# CINEFORGE AI — one image for the web app, the worker and database migrations (Phase 14).
# Build:  docker compose build        Run: docker compose up -d        (see DEPLOYMENT.md)

FROM node:24-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app

# ── Dependencies (incl. dev tools needed at runtime: prisma CLI for migrations, tsx for the worker) ──
FROM base AS deps
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
# `postinstall` runs `prisma generate`, which only needs a syntactically valid URL (no connection).
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build"
RUN npm ci

# ── Build ──
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Placeholder values for the build only (no database is contacted, nothing secret is baked in).
# Real values come from .env.production at runtime.
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build" \
    ENCRYPTION_KEY="AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" \
    NODE_ENV=production
RUN npx prisma generate && npx next build

# ── Runtime ──
FROM base AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    LOCAL_STORAGE_DIR=/app/storage \
    FFMPEG_PATH=/usr/bin/ffmpeg \
    RENDER_FONT_FILE=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
# ffmpeg for movie export (Phase 8); DejaVu fonts for on-screen text (covers Latin, Greek, Cyrillic).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core espeak-ng ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build --chown=node:node /app ./
RUN mkdir -p /app/storage && chown node:node /app/storage
USER node
EXPOSE 3000
CMD ["npx", "next", "start", "-H", "0.0.0.0", "-p", "3000"]
