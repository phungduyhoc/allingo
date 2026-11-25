#!/usr/bin/env bash
# =============================================================================
# Build image Allingo ngay trên máy chủ (ADR-0057) – khi CI chưa đẩy image lên GHCR (-ImageSource build) hoặc image web chưa có
# bản build cho đúng tên miền (web nhúng NEXT_PUBLIC_* lúc build). Chạy bằng người dùng trong nhóm docker:
#   build-images.sh --repo https://github.com/<chủ>/<repo>.git --git-tag v1.0.0 [--commit <sha>] --prefix ghcr.io/<chủ> \
#                   --tag <tag image> --domain <tên miền> [--only all|web] [--web-suffix -local] [--ui-locales vi,en] \
#                   [--google-client-id <id>] [--workdir /var/lib/allingo-build]
# - Lấy mã nguồn bằng `git clone --depth 1 --branch <tag>` và (nếu có --commit) kiểm đúng commit của release.json.
# - Cần RAM trống ~6 GB (next build của web/cms) và 15–25 phút cho cả 4 image (web riêng ~8–12 phút) trên máy 4 nhân.
# - cms: `next build` của Payload cần Postgres có schema cms → container Postgres tạm trên 127.0.0.1:55433 (xoá sau build).
# =============================================================================
set -euo pipefail
repo="" git_tag="" commit="" prefix="" tag="" domain="" only=all web_suffix=-local ui_locales=vi,en google_client_id=""
workdir=/var/lib/allingo-build
while [ "$#" -gt 0 ]; do
  case "$1" in
    --repo) repo="${2:?}"; shift 2 ;;
    --git-tag) git_tag="${2:?}"; shift 2 ;;
    --commit) commit="${2:?}"; shift 2 ;;
    --prefix) prefix="${2:?}"; shift 2 ;;
    --tag) tag="${2:?}"; shift 2 ;;
    --domain) domain="${2:?}"; shift 2 ;;
    --only) only="${2:?}"; shift 2 ;;
    --web-suffix) web_suffix="${2-}"; shift 2 ;;
    --ui-locales) ui_locales="${2:?}"; shift 2 ;;
    --google-client-id) google_client_id="${2-}"; shift 2 ;;
    --workdir) workdir="${2:?}"; shift 2 ;;
    *) echo "Tham số lạ: $1" >&2; exit 64 ;;
  esac
done
for v in repo git_tag prefix tag domain; do
  [ -n "${!v}" ] || { echo "Thiếu --${v//_/-}" >&2; exit 64; }
done
case "$only" in all | web) ;; *) echo "--only all|web" >&2; exit 64 ;; esac
log() { printf '[build %s] %s\n' "$(date '+%H:%M:%S')" "$*"; }

src="$workdir/src-$git_tag"
sudo install -d -m 0775 -o "$(id -u)" -g "$(id -g)" "$workdir" 2>/dev/null || mkdir -p "$workdir"
if [ ! -d "$src/.git" ]; then
  log "Lấy mã nguồn $git_tag ($repo)"
  rm -rf "$src.tmp"
  git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$git_tag" "$repo" "$src.tmp"
  mv "$src.tmp" "$src"
fi
head="$(git -C "$src" rev-parse HEAD)"
if [ -n "$commit" ] && [ "$head" != "$commit" ]; then
  echo "Mã nguồn $git_tag ở commit $head, release.json ghi $commit – dừng (tag bị đổi?)" >&2
  exit 2
fi
log "Mã nguồn: $git_tag @ $head"
export DOCKER_BUILDKIT=1

build() {
  local name="$1"
  shift
  log "docker build $name"
  docker build --progress=plain "$@" "$src" >"$workdir/build-$name.log" 2>&1 || {
    tail -n 40 "$workdir/build-$name.log" >&2
    echo "Build $name lỗi – log đầy đủ: $workdir/build-$name.log" >&2
    exit 1
  }
  log "  xong $name"
}

if [ "$only" = all ]; then
  build api -f "$src/apps/api/Dockerfile" -t "$prefix/allingo-api:$tag"
  build tools -f "$src/infra/vps/tools.Dockerfile" -t "$prefix/allingo-tools:$tag"
  pg=allingo-build-pg
  docker rm -f "$pg" >/dev/null 2>&1 || true
  docker run -d --rm --name "$pg" -e POSTGRES_USER=allingo -e POSTGRES_PASSWORD=allingo -e POSTGRES_DB=allingo \
    -p 127.0.0.1:55433:5432 pgvector/pgvector:pg16 >/dev/null
  trap 'docker rm -f "$pg" >/dev/null 2>&1 || true' EXIT
  for _ in $(seq 1 60); do docker exec "$pg" pg_isready -U allingo -d allingo >/dev/null 2>&1 && break; sleep 2; done
  sleep 3
  docker exec "$pg" psql -U allingo -d allingo -v ON_ERROR_STOP=1 -c 'CREATE SCHEMA IF NOT EXISTS cms' >/dev/null
  build cms -f "$src/apps/cms/Dockerfile" --network host \
    --build-arg DATABASE_URL=postgres://allingo:allingo@127.0.0.1:55433/allingo \
    --build-arg "CMS_PUBLIC_URL=https://cms.$domain" -t "$prefix/allingo-cms:$tag"
  docker rm -f "$pg" >/dev/null 2>&1 || true
fi
build web -f "$src/apps/web/Dockerfile" \
  --build-arg "NEXT_PUBLIC_API_URL=https://api.$domain/v1" --build-arg "NEXT_PUBLIC_APP_URL=https://app.$domain" \
  --build-arg NEXT_PUBLIC_DEFAULT_LOCALE=vi --build-arg "NEXT_PUBLIC_UI_LOCALES=$ui_locales" \
  --build-arg "NEXT_PUBLIC_GOOGLE_CLIENT_ID=$google_client_id" --build-arg NEXT_PUBLIC_SENTRY_ENVIRONMENT=production \
  --build-arg "NEXT_PUBLIC_GIT_SHA=$head" --build-arg "SW_BUILD_ID=$head" \
  -t "$prefix/allingo-web:$tag$web_suffix"
log "Xong: $(docker images --format '{{.Repository}}:{{.Tag}}' | grep -c ":$tag") image tag $tag"
