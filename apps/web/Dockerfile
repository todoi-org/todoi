# syntax=docker/dockerfile:1
# Production image (README › Production): one Node process serves the API and the built client.
# The build context is the repository's root: docker build -f apps/web/Dockerfile .
# Build: all dependencies → `npm run build`. Runtime: production dependencies, dist/, dist-server/ (with fonts/,
# the only fonts SVG drawings use: src/server/fonts, and seed-assets/, the demo's photos), drizzle/.
# The Node version below is also .nvmrc's; move them together.

FROM node:22.23.5-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY . .
# Only its path matters here, for an app that isn't at the root of its site (README › Production).
ARG APP_URL=
RUN APP_URL="$APP_URL" npm run build

FROM node:22.23.5-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:22.23.5-bookworm-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee
# EMAIL_DIR: where emails are written while no mail service is set up (the operator console's outbox); /app isn't writable.
ENV NODE_ENV=production PORT=3000 UPLOAD_DIR=/data/uploads EMAIL_DIR=/data/emails
WORKDIR /app/apps/web
# The package.json files and node_modules; apps/web's carries "type": "module" for dist-server.
COPY --from=deps /app /app
# drizzle/ feeds MIGRATE_ON_START.
COPY apps/web/drizzle ./drizzle
COPY --from=build /app/apps/web/dist ./dist
COPY --from=build /app/apps/web/dist-server ./dist-server
# A named volume mounted at /data starts from this directory, so uploads and unsent emails stay writable for `node`.
RUN mkdir -p /data/uploads /data/emails && chown -R node:node /data
USER node
EXPOSE 3000
# Liveness only: a refused configuration or failed migration exits before the API ever answers.
HEALTHCHECK --interval=30s --timeout=3s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
# node directly (not npm start) so SIGTERM reaches the graceful shutdown in src/server/index.ts.
CMD ["node", "dist-server/index.js"]
