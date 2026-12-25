#!/usr/bin/env bash
# =============================================================================
# Khởi tạo lần đầu trên VPS mới (sau gen-secrets.sh + điền env). Mỗi bước idempotent; lỗi giữa chừng → sửa rồi chạy tiếp:
#   scripts/first-run.sh <tag>                     # tất cả các bước
#   scripts/first-run.sh <tag> --from seed-media   # chạy từ một bước
#   scripts/first-run.sh <tag> --to roles          # dừng sau một bước
# Bước: postgres-image → infra → garage → migrate → roles → seed → app (deploy.sh: payload migrate, api/worker/web/cms, smoke,
#       ops:check) → seed-media (âm thanh/ảnh mẫu lên S3) → reindex (Meilisearch).
# Thứ tự vai trò: migration trước (tạo schema) rồi mới cấp quyền allingo_app – grant/default privileges cần schema tồn tại.
# =============================================================================
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

tag="${1:-}"
[ -n "$tag" ] && [ "${tag:0:1}" != "-" ] || die "Cách dùng: scripts/first-run.sh <tag> [--from <bước>] [--to <bước>] [--no-pull] [--skip-opscheck]"
shift
from="" to="" deploy_args=()
while [ "$#" -gt 0 ]; do
  case "$1" in
    --from) from="${2:?}"; shift 2 ;;
    --to) to="${2:?}"; shift 2 ;;
    --no-pull) deploy_args+=(--no-pull); shift ;;
    --skip-opscheck) deploy_args+=(--skip-opscheck); shift ;;
    *) die "Tham số lạ: $1" ;;
  esac
done
export IMAGE_TAG="$tag"
STEPS=(postgres-image infra garage migrate roles seed app seed-media reindex)
for s in "$from" "$to"; do
  [ -z "$s" ] || printf '%s\n' "${STEPS[@]}" | grep -qx "$s" || die "Bước không có: $s (${STEPS[*]})"
done
active=0
[ -z "$from" ] && active=1

run_step() {
  local step="$1"
  [ "$active" = 1 ] || [ "$step" = "$from" ] || return 0
  active=1
  log "==== $step"
  case "$step" in
    postgres-image)
      if docker image inspect "$(dc config --images postgres | head -n 1)" >/dev/null 2>&1; then
        log "Image postgres đã có"
      else
        dc build postgres
      fi
      ;;
    infra)
      if [[ " ${deploy_args[*]:-} " != *" --no-pull "* ]]; then
        ghcr_login
        dc --profile tools pull --quiet api tools
      fi
      dc up -d --no-deps postgres valkey meilisearch garage
      for s in postgres valkey meilisearch garage; do wait_healthy "$s" 180; done
      ;;
    garage) "$KIT_DIR/scripts/garage-init.sh" ;;
    migrate) dc run --rm --no-deps migrate ;;
    roles) dc run --rm --no-deps dbtools psql -X -q -v ON_ERROR_STOP=1 -f /opt/allingo/sql/bootstrap-db-roles.sql ;;
    seed) dc run --rm --no-deps tools db-seed core ;;
    app)
      # Đánh dấu đã khởi tạo dữ liệu (deploy.sh từ chối chạy trên máy chưa khởi tạo)
      date -Iseconds >"$STATE_DIR/first_run_done"
      "$KIT_DIR/scripts/deploy.sh" "$tag" "${deploy_args[@]}"
      ;;
    seed-media)
      # Cần S3 qua https://s3.<DOMAIN> (Caddy đã có chứng chỉ) – lỗi chứng chỉ: chờ Caddy lấy xong rồi chạy lại --from seed-media
      dc run --rm --no-deps seedmedia
      ;;
    reindex) dc run --rm --no-deps tools search-reindex ;;
  esac
}

for s in "${STEPS[@]}"; do
  run_step "$s"
  if [ -n "$to" ] && [ "$s" = "$to" ]; then
    log "Dừng sau bước $to (--to)"
    exit 0
  fi
done
log "Khởi tạo xong. Tiếp theo: cài systemd timer (docs/runbooks/deploy-vps.md §9), tạo tài khoản admin, kiểm tra backup."
