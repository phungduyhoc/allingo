#!/usr/bin/env bash
# =============================================================================
# Dựng bộ cài dùng thử Allingo cho Windows (ADR-0053).
#
# Kết quả: dist/windows/Allingo-Setup-<VERSION>.exe – bộ cài NSIS nhập một distro WSL2 tên "Allingo" (Alpine) chứa sẵn
# API + worker + web + PostgreSQL 18/pgvector + Valkey + Mailpit và dữ liệu demo đã seed. Mọi nhà cung cấp ở chế độ mock.
#
# Chạy trên Linux/WSL có Docker (BuildKit) + pnpm, tại repo đã `pnpm i`:
#   bash infra/windows/build.sh
# Biến tuỳ chọn:
#   VERSION=0.9.0-beta   phiên bản hiển thị trên bộ cài
#   SKIP_IMAGES=1        dùng lại image allingo-api:win-demo + web standalone đã build (chỉ dựng lại dữ liệu + rootfs + bộ cài)
#   SKIP_WEB=1           build lại image api nhưng dùng lại web standalone (dist/windows/work/web)
#   SKIP_SEED=1          dùng lại dist/windows/work/stage/allingo.dump + storage đã có
#   SKIP_ROOTFS=1        dùng lại dist/windows/work/rootfs.tar.gz (chỉ biên dịch lại bộ cài NSIS)
#
# Cổng trong distro (tránh trùng stack dev 3000/4000/5432/6379… vì mọi distro WSL2 dùng chung mạng của VM):
#   web 3100, API 4100, Mailpit 8125 (mở ra Windows qua localhost) · Postgres 55432, Valkey 56379, SMTP 1125 (chỉ 127.0.0.1)
# =============================================================================
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
HERE="$ROOT/infra/windows"
OUT="$ROOT/dist/windows"
WORK="$OUT/work"
STAGE="$WORK/stage"
VERSION="${VERSION:-0.9.0-beta}"
TAG=win-demo
WEB_PORT=3100
API_PORT=4100
SEED_PG_PORT=55439
SEED_REDIS_PORT=56389
SEED_PG=allingo-win-seed-pg
SEED_REDIS=allingo-win-seed-redis

log() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
cleanup_seed() { docker rm -f "$SEED_PG" "$SEED_REDIS" >/dev/null 2>&1 || true; }
trap cleanup_seed EXIT

mkdir -p "$OUT" "$WORK"
cd "$ROOT"

# ---------------------------------------------------------------------------
# 1. Image api (+ worker) và web production – web nhúng URL API của bản cài lúc build (NEXT_PUBLIC_*)
# ---------------------------------------------------------------------------
WEB_OUT="$WORK/web"
if [ "${SKIP_IMAGES:-}" != 1 ] && [ "${SKIP_ROOTFS:-}" != 1 ]; then
  log "Build image allingo-api:$TAG"
  docker build -f apps/api/Dockerfile -t "allingo-api:$TAG" .
  # Web: stage `deps` của apps/web/Dockerfile (node_modules musl khớp lockfile), còn `next build` chạy bằng `docker run` – trên máy
  # WSL2 dev, `next build` trong bước RUN của BuildKit chết ngay "Bus error" (cùng layer, cùng lệnh chạy bằng docker run thì đạt).
  # Kết quả giống stage runtime của Dockerfile: .next/standalone + .next/static + public.
fi
if [ "${SKIP_IMAGES:-}" != 1 ] && [ "${SKIP_WEB:-}" != 1 ] && [ "${SKIP_ROOTFS:-}" != 1 ]; then
  log "Build web standalone (API http://localhost:$API_PORT/v1)"
  docker build -f apps/web/Dockerfile --target deps -t "allingo-web-deps:$TAG" .
  rm -rf "$WEB_OUT" && mkdir -p "$WEB_OUT"
  docker run --rm -v "$ROOT:/src:ro" -v "$WEB_OUT:/out" \
    -e NODE_ENV=production -e NEXT_TELEMETRY_DISABLED=1 \
    -e NEXT_PUBLIC_API_URL="http://localhost:$API_PORT/v1" -e NEXT_PUBLIC_APP_URL="http://localhost:$WEB_PORT" \
    -e NEXT_PUBLIC_DEFAULT_LOCALE=vi -e SW_BUILD_ID="win-$VERSION" -e HOST_IDS="$(id -u):$(id -g)" \
    "allingo-web-deps:$TAG" sh -c '
      set -e
      # Như các lệnh COPY của stage build (bỏ node_modules/.next/dist/.env* như .dockerignore)
      cd /src && tar cf - --exclude=node_modules --exclude=.next --exclude=dist --exclude=.turbo --exclude=out \
        --exclude=coverage --exclude=test-results --exclude=playwright-report --exclude=".env*" --exclude="*.tsbuildinfo" \
        docs/spec/allingo-openapi.yaml packages/config packages/schemas packages/scoring packages/i18n packages/ui \
        packages/api-client apps/web | (cd /repo && tar xf -)
      cd /repo && pnpm --filter "@allingo/web..." run build
      test -f apps/web/.next/standalone/apps/web/server.js
      cp -a apps/web/.next/standalone/. /out/
      mkdir -p /out/apps/web/.next && cp -a apps/web/.next/static /out/apps/web/.next/static
      cp -a apps/web/public /out/apps/web/public
      chown -R "$HOST_IDS" /out'
  du -sh "$WEB_OUT"
fi

# ---------------------------------------------------------------------------
# 2. Dữ liệu demo: Postgres + Valkey tạm → migrate → seed core,demo → seed:media (driver fs) → pg_dump
#    Chạy bằng toolchain dev của repo (tsx/swc) vì image runtime không có script seed.
# ---------------------------------------------------------------------------
if [ "${SKIP_SEED:-}" != 1 ] && [ "${SKIP_ROOTFS:-}" != 1 ]; then
  log "Dựng dữ liệu demo (Postgres tạm cổng $SEED_PG_PORT)"
  cleanup_seed
  rm -rf "$STAGE" && mkdir -p "$STAGE/storage"
  docker run -d --name "$SEED_PG" \
    -e POSTGRES_USER=allingo -e POSTGRES_PASSWORD=allingo -e POSTGRES_DB=allingo -e TZ=Asia/Ho_Chi_Minh \
    -p "127.0.0.1:$SEED_PG_PORT:5432" \
    -v "$ROOT/infra/docker/init/postgres:/docker-entrypoint-initdb.d:ro" \
    pgvector/pgvector:pg16 >/dev/null
  docker run -d --name "$SEED_REDIS" -p "127.0.0.1:$SEED_REDIS_PORT:6379" \
    valkey/valkey:8-alpine valkey-server --save '' --appendonly no --maxmemory-policy noeviction >/dev/null
  # -h 127.0.0.1: server tạm của entrypoint (lúc chạy init script) không nghe TCP → chỉ sẵn sàng khi server thật lên
  for _ in $(seq 1 60); do
    docker exec "$SEED_PG" pg_isready -h 127.0.0.1 -U allingo -d allingo >/dev/null 2>&1 && break
    sleep 1
  done
  docker exec "$SEED_PG" pg_isready -h 127.0.0.1 -U allingo -d allingo >/dev/null

  # Biến đặt tường minh ở đây thắng .env của máy dev (process.loadEnvFile không ghi đè biến đã có)
  export APP_ENV=development LOG_FORMAT=json LOG_LEVEL=warn TZ=Asia/Ho_Chi_Minh
  export DATABASE_URL="postgres://allingo:allingo@127.0.0.1:$SEED_PG_PORT/allingo"
  export DATABASE_URL_MIGRATE="$DATABASE_URL"
  export REDIS_URL="redis://127.0.0.1:$SEED_REDIS_PORT"
  export QUEUE_PREFIX=allingo-win-seed
  export STORAGE_DRIVER=fs STORAGE_FS_DIR="$STAGE/storage"
  export AI_PROVIDER=mock SPEECH_PROVIDER=mock SEARCH_PROVIDER=pg
  export AUTH_SECRET=build-only-seed-secret-not-shipped-0123456789
  export ALLOW_UNEVALUATED_ACTIVATION=true

  log "Build @allingo/db (dist dùng cho seed)"
  pnpm --filter "@allingo/db..." run build
  log "Migrate + seed core,demo"
  pnpm db:migrate
  pnpm db:seed --set core,demo
  log "Sinh media demo (TTS mock + ảnh SVG)"
  pnpm --filter @allingo/api seed:media

  log "pg_dump → $STAGE/allingo.dump"
  docker exec "$SEED_PG" pg_dump -U allingo -d allingo -Fc -Z 6 > "$STAGE/allingo.dump"
  cleanup_seed
fi

# ---------------------------------------------------------------------------
# 3. Rootfs WSL: image Alpine (infra/windows/rootfs/Dockerfile) → docker export → rootfs.tar.gz
# ---------------------------------------------------------------------------
if [ "${SKIP_ROOTFS:-}" != 1 ]; then
  log "Build rootfs allingo-wsl:$TAG"
  rm -rf "$STAGE/files" "$STAGE/web" && cp -R "$HERE/rootfs/files" "$STAGE/files"
  chmod 0755 "$STAGE/files/opt/allingo/bin/allingo"
  cp -a "$WEB_OUT" "$STAGE/web"
  docker build -f "$HERE/rootfs/Dockerfile" \
    --build-arg API_IMAGE="allingo-api:$TAG" \
    --build-arg ALLINGO_VERSION="$VERSION" \
    -t "allingo-wsl:$TAG" "$STAGE"

  log "docker export → rootfs.tar.gz"
  cid=$(docker create "allingo-wsl:$TAG")
  docker export "$cid" | gzip -6 > "$WORK/rootfs.tar.gz.part"
  docker rm "$cid" >/dev/null
  mv "$WORK/rootfs.tar.gz.part" "$WORK/rootfs.tar.gz"
fi
ls -lh "$WORK/rootfs.tar.gz"

# ---------------------------------------------------------------------------
# 4. Bộ cài NSIS (makensis 3.11 trong container Debian, đích amd64-unicode) + icon từ icon PWA
# ---------------------------------------------------------------------------
log "Biên dịch bộ cài NSIS"
docker build -q -t allingo-nsis:3.11 "$HERE/installer" >/dev/null
NSIS_DIR="$WORK/nsis"
rm -rf "$NSIS_DIR" && mkdir -p "$NSIS_DIR"
cp "$HERE"/installer/*.nsi "$HERE"/installer/*.txt "$HERE"/installer/allingo.env.template "$NSIS_DIR/"
cp "$ROOT/apps/web/public/icons/icon-512.png" "$NSIS_DIR/icon-512.png"
ln "$WORK/rootfs.tar.gz" "$NSIS_DIR/rootfs.tar.gz" 2>/dev/null || cp "$WORK/rootfs.tar.gz" "$NSIS_DIR/rootfs.tar.gz"
SETUP="Allingo-Setup-$VERSION.exe"
docker run --rm -u "$(id -u):$(id -g)" -v "$NSIS_DIR:/build" -w /build allingo-nsis:3.11 sh -c "
  set -e
  magick icon-512.png -define icon:auto-resize=256,64,48,32,16 allingo.ico
  makensis -V2 -DVERSION='$VERSION' -DOUTFILE=Allingo.exe launcher.nsi
  makensis -V2 -DVERSION='$VERSION' -DOUTFILE='$SETUP' setup.nsi
"
mv "$NSIS_DIR/$SETUP" "$OUT/$SETUP"
rm -f "$NSIS_DIR/rootfs.tar.gz"
( cd "$OUT" && sha256sum "$SETUP" > "$SETUP.sha256" )
log "Xong: $OUT/$SETUP"
ls -lh "$OUT/$SETUP"
