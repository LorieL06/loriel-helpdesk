# syntax=docker/dockerfile:1
# Build context: repository root (needed for the npm workspace lockfile).

# 1) Install all dependencies and compile TypeScript
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --workspace api
COPY api/ api/
RUN npm run build --workspace api

# 2) Production dependencies only
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --workspace api --omit=dev && npm cache clean --force

# 3) Small runtime image, runs as the unprivileged "node" user.
#    Files stay owned by root, so the app cannot modify its own code.
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/api/dist ./api/dist
COPY api/migrations ./api/migrations
COPY api/package.json ./api/package.json
WORKDIR /app/api
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Apply pending migrations, then start the server.
CMD ["sh", "-c", "node dist/db/migrate-cli.js && exec node dist/server.js"]
