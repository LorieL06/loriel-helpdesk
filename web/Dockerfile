# syntax=docker/dockerfile:1
# Build context: repository root.

# 1) Build the static React app
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --workspace web
COPY web/ web/
RUN npm run build --workspace web

# 2) Serve it with nginx as a non-root user (listens on 8080)
FROM nginxinc/nginx-unprivileged:1.30-alpine AS runtime
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
