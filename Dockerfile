# Multi-Stage Production Container for GoWa Studio
# Combines:
# 1. Vite / React Frontend SPA
# 2. Node.js Express Backend Server & 24/7 WAHA Automation Daemon

# ==================== STAGE 1: FRONTEND & SERVER BUILD ====================
FROM node:22-alpine AS builder

WORKDIR /build

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

# ==================== STAGE 2: PRODUCTION RUNTIME ====================
FROM node:22-alpine

WORKDIR /app

RUN apk add --no-cache curl ca-certificates

# Copy built frontend, server bundle, static assets & production dependencies from builder
COPY --from=builder /build/dist ./dist
COPY --from=builder /build/public ./public
COPY --from=builder /build/package.json ./package.json
COPY --from=builder /build/node_modules ./node_modules

RUN mkdir -p /app/.data

# Environment Defaults
ENV NODE_ENV=production
ENV PORT=3030
ENV GOWA_STUDIO_DATA_DIR=/app/.data

EXPOSE 3030

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -f http://localhost:${PORT}/api/health || exit 1

CMD ["node", "dist/server.cjs"]
