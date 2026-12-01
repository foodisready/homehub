# Node pinned to a release better-sqlite3 has prebuilt binaries for (24.23.0 had none on musl, so the
# release build tried to compile it and failed, 2026-12-01). Move it up once they exist.
FROM node:24.22.3-alpine AS dev
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
CMD ["npm", "run", "dev"]

# ── Build stage ─────────────────────────────────────────────────
FROM node:24.22.3-alpine AS builder
WORKDIR /app
# better-sqlite3 downloads a prebuilt binary; when that download fails (as it did on GitHub's builders,
# 2026-12-01), it compiles itself, which needs these. Only in this stage: the image doesn't keep them.
RUN apk add --no-cache python3 make g++
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
RUN npm prune --production

# ── Production stage ─────────────────────────────────────────────
FROM node:24.22.3-alpine AS production

RUN addgroup -S appgroup && adduser -S -G appgroup appuser
# A new named volume inherits this ownership, which lets appuser write the DB.
RUN mkdir -p /data && chown appuser:appgroup /data

WORKDIR /app

COPY --from=builder --chown=appuser:appgroup /app/dist ./dist
COPY --from=builder --chown=appuser:appgroup /app/node_modules ./node_modules
COPY --from=builder --chown=appuser:appgroup /app/package*.json ./

USER appuser

ENV NODE_ENV=production

CMD ["node", "dist/index.js"]
