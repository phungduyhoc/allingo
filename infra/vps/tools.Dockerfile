# syntax=docker/dockerfile:1.7
# hadolint global ignore=DL3018
# =============================================================================
# Allingo tools – image "việc một lần" cho VPS (ADR-0056): những lệnh KHÔNG chạy được từ image runtime của api/cms vì cần
# mã nguồn TypeScript + devDependencies (tsx, @swc-node, payload CLI):
#   db-seed [core]      pnpm db:seed --set core           (catalog, plans, quotas, prompts, model_routes, cờ – idempotent)
#   cms-migrate         payload migrate (apps/cms/migrations, schema cms)
#   search-reindex      pnpm --filter @allingo/api search:reindex (Meilisearch)
#   seed-media          pnpm --filter @allingo/api seed:media (dự phòng – image api đã có dist/seed-media.js)
#   <lệnh khác>         exec trực tiếp (vd `sh`)
#
# Build context = GỐC REPO:
#   docker build -f infra/vps/tools.Dockerfile -t ghcr.io/<owner>/allingo-tools:<tag> .
#
# Chọn image riêng thay vì thêm entry dist vào api/cms: seed core đọc YAML/JSON trong db/seed + docs/spec, payload migrate cần
# payload.config.ts + migration .ts; dựng lại các thứ đó ở dạng dist là thay đổi lớn ở phần mã của nhóm khác. Image này chỉ
# chạy bằng `docker compose run --rm tools …` (profile tools), không chạy thường trực. Không chứa secret.
# =============================================================================
ARG NODE_VERSION=22.23.4
ARG PNPM_VERSION=10.28.0

# ---------- base -------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS base
ARG PNPM_VERSION
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    npm_config_store_dir=/pnpm/store \
    CI=true \
    NEXT_TELEMETRY_DISABLED=1 \
    TZ=Asia/Ho_Chi_Minh
RUN npm install -g "pnpm@${PNPM_VERSION}" && pnpm --version
WORKDIR /repo

# ---------- deps -------------------------------------------------------------
FROM base AS deps
RUN apk add --no-cache python3 make g++ libc6-compat
COPY pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN --mount=type=cache,id=allingo-pnpm-store,target=/pnpm/store \
    pnpm fetch
COPY package.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/cms/package.json apps/cms/
COPY db/package.json db/
COPY packages/api-client/package.json packages/api-client/
COPY packages/config/package.json packages/config/
COPY packages/fsrs/package.json packages/fsrs/
COPY packages/planner/package.json packages/planner/
COPY packages/i18n/package.json packages/i18n/
COPY packages/schemas/package.json packages/schemas/
COPY packages/scoring/package.json packages/scoring/
COPY packages/ui/package.json packages/ui/
# Cả devDependencies (tsx, @swc-node/register, payload CLI) của api, cms, db – KHÔNG cài web/mobile
RUN --mount=type=cache,id=allingo-pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prefer-offline --filter "@allingo/api..." --filter "@allingo/cms..." --filter "@allingo/db..."

# ---------- build ------------------------------------------------------------
FROM deps AS build
COPY packages/config packages/config
COPY packages/schemas packages/schemas
COPY packages/fsrs packages/fsrs
COPY packages/planner packages/planner
COPY packages/scoring packages/scoring
COPY db db
COPY apps/api apps/api
COPY apps/cms apps/cms
# seed core đọc docs/spec/allingo-prompts.yaml (prompt registry)
COPY docs/spec docs/spec
COPY infra/vps/tools-entrypoint.sh /usr/local/bin/allingo-tools
# Chỉ build dist của các package được import (schemas → fsrs/planner/scoring → db); api/cms chạy từ nguồn TS
RUN pnpm --filter "@allingo/api^..." --filter "@allingo/cms^..." run build \
    && chmod 0755 /usr/local/bin/allingo-tools \
    && rm -rf apps/cms/media

# ---------- runtime ----------------------------------------------------------
FROM base AS runtime
RUN apk upgrade --no-cache && apk add --no-cache bash tini tzdata libc6-compat
COPY --from=build --chown=node:node /repo /repo
COPY --from=build /usr/local/bin/allingo-tools /usr/local/bin/allingo-tools
USER node
ENTRYPOINT ["/sbin/tini", "--", "/usr/local/bin/allingo-tools"]
CMD ["help"]
