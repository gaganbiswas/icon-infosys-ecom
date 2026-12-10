# syntax=docker/dockerfile:1
# Icon Infosys API (CLAUDE.md §10): multi-stage, base image pinned by digest, non-root, no build step.
# Node 24 runs the TypeScript sources directly (type stripping), including the Prisma client, which
# is generated with .ts extensions. Build from the repo root:
#   docker build -f infra/docker/api.Dockerfile -t icon-infosys/api .

ARG NODE_IMAGE=node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54

# ── All dependencies from the lockfile. Manifests are copied first so this layer stays cached until
#    a package.json or the lockfile changes. No install scripts run (nothing here needs one).
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/config/package.json packages/config/
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/admin/package.json apps/admin/
RUN npm ci --ignore-scripts --no-audit --no-fund

# ── Generate the Prisma client (needs the Prisma CLI, a dev dependency).
FROM deps AS build
COPY apps/api/prisma apps/api/prisma
COPY apps/api/prisma.config.ts apps/api/
RUN npm run generate --workspace @icon/api

# ── Runtime dependencies only: the API's workspace closure, no dev, peer or tooling packages.
FROM deps AS prod-deps
COPY infra/docker/scripts/prod-workspaces.mjs /tmp/
RUN node /tmp/prod-workspaces.mjs apps/api > /tmp/drop \
 && xargs rm -rf < /tmp/drop \
 && npm prune --offline --omit=dev --omit=peer --ignore-scripts --no-audit --no-fund

# ── Runtime.
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4000 \
    MEDIA_DIR=/data/media
WORKDIR /app
# The only writable path: uploaded media for STORAGE_DRIVER=local. Mount a volume here (shared
# with Nginx read-only for public/) so images survive container replacement and are backed up.
RUN mkdir -p /data/media && chown node:node /data/media
VOLUME ["/data/media"]
# Root-owned and read-only to the app user. Workspace packages the API imports at runtime are
# copied as manifest + src (node_modules/@icon/* are symlinks to them); add new ones here.
COPY --from=prod-deps --chown=root:root /app/node_modules ./node_modules
COPY --from=prod-deps --chown=root:root /app/package.json ./
COPY --from=prod-deps --chown=root:root /app/packages/shared/package.json packages/shared/
COPY --chown=root:root packages/shared/src packages/shared/src
COPY --from=prod-deps --chown=root:root /app/apps/api/package.json apps/api/
COPY --chown=root:root apps/api/src apps/api/src
COPY --from=build --chown=root:root /app/apps/api/src/generated apps/api/src/generated
USER node
WORKDIR /app/apps/api
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# The same image runs the BullMQ worker with: node src/worker.ts
# Exec form makes node PID 1, so it receives SIGTERM directly; close-with-grace installs the handlers
# that drain in-flight requests and close Postgres/Redis before exiting.
CMD ["node", "src/server.ts"]
