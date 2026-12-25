#!/usr/bin/env bash
# =============================================================================
# Triển khai một tag image lên VPS (ADR-0056). Tag = tag GHCR do deploy-vps.yml đẩy (vd 1.0.0 hoặc sha-<commit>).
#   scripts/deploy.sh <tag> [--no-pull] [--skip-opscheck] [--with-seed] [--skip-cms-migrate]
#   scripts/deploy.sh <tag> --rollback      (rollback.sh dùng: không migrate/seed/opscheck)
#
# Trình tự: kiểm env → đăng nhập GHCR (env/ghcr.token) → pull → bật hạ tầng (postgres, valkey, meilisearch, garage, caddy)
# → ops:check bằng image MỚI (chặn nếu lỗi) → migrate (admin) → cấp quyền allingo_app → [seed core] → payload migrate
# → api → worker → web → cms (chờ healthy từng cái) → smoke qua Caddy (ready db+redis, /vi, /admin/login)
# → ghi state/deployed_tag (+ previous_tag cho rollback). Smoke lỗi → tự rollback về tag trước (migration không lùi).
# Downtime: mỗi service được tạo lại một lần (vài giây – một replica).
# =============================================================================
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

tag="${1:-}"
[ -n "$tag" ] && [ "${tag:0:1}" != "-" ] || die "Cách dùng: scripts/deploy.sh <tag> [--no-pull] [--skip-opscheck] [--with-seed] [--skip-cms-migrate]"
shift
[[ $tag =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]] || die "Tag không hợp lệ: $tag"

pull=1 opscheck=1 seed=0 cms_migrate=1 rollback=0
for a in "$@"; do
  case "$a" in
    --no-pull) pull=0 ;;
    --skip-opscheck) opscheck=0 ;;
    --with-seed) seed=1 ;;
    --skip-cms-migrate) cms_migrate=0 ;;
    --rollback) rollback=1 opscheck=0 cms_migrate=0 seed=0 ;;
    *) die "Tham số lạ: $a" ;;
  esac
done

[ -f "$STATE_DIR/first_run_done" ] || die "Máy chưa khởi tạo (garage, migrate, quyền DB, seed): chạy scripts/first-run.sh $tag trước"
with_lock deploy
started="$(date +%s)"
prev="$(cat "$STATE_DIR/deployed_tag" 2>/dev/null || true)"
export IMAGE_TAG="$tag"
log "Triển khai $tag (đang chạy: ${prev:-chưa có}) – dự án $PROJECT, miền $DOMAIN"

# ---- 1. env đã điền đủ --------------------------------------------------------------------------------------------
missing="$(unfilled_keys "$ENV_DIR"/{compose,api,web,cms,postgres,valkey,meili,garage}.env)"
if [ -n "$missing" ] && [ -z "${ALLOW_UNFILLED:-}" ]; then
  printf '%s\n' "$missing" >&2
  die "Còn biến chưa điền (__FILL_ME__) – sửa env/*.env rồi chạy lại"
fi

# ---- 2. image ---------------------------------------------------------------------------------------------------
if [ "$pull" = 1 ]; then
  ghcr_login
  services=(api web cms)
  [ "$rollback" = 0 ] && services+=(tools)
  log "Kéo image: ${services[*]} ($tag)"
  dc --profile tools pull --quiet "${services[@]}"
fi

# ---- 3. hạ tầng ----------------------------------------------------------------------------------------------------
log "Bật hạ tầng"
dc up -d --no-deps postgres valkey meilisearch garage caddy
for s in postgres valkey meilisearch garage caddy; do wait_healthy "$s" 180; done
prepare_backup_dirs
# Dry run (CA nội bộ của Caddy): chép root CA cho container Node tin chứng chỉ s3./api. (compose.local.yml mount tệp này)
if [ "$CADDY_TLS_MODE" = "internal" ]; then
  for _ in $(seq 1 20); do
    if dc exec -T caddy cat /data/caddy/pki/authorities/local/root.crt >"$STATE_DIR/caddy-root.crt.tmp" 2>/dev/null && [ -s "$STATE_DIR/caddy-root.crt.tmp" ]; then break; fi
    sleep 1
  done
  mv "$STATE_DIR/caddy-root.crt.tmp" "$STATE_DIR/caddy-root.crt"
  chmod 0644 "$STATE_DIR/caddy-root.crt"
fi

# ---- 4. ops:check bằng image mới (cấu hình + kết nối nhà cung cấp) -----------------------------------------------------
if [ "$opscheck" = 1 ]; then
  log "ops:check (image $tag)"
  if ! dc run --rm --no-deps opscheck; then
    die "ops:check báo LỖI – chưa thay đổi gì. Sửa cấu hình, hoặc chạy lại với --skip-opscheck nếu chấp nhận rủi ro"
  fi
fi

# ---- 5. dữ liệu ---------------------------------------------------------------------------------------------------
if [ "$rollback" = 0 ]; then
  log "Migration (Drizzle, vai trò admin)"
  dc run --rm --no-deps migrate
  log "Cấp quyền vai trò allingo_app"
  dc run --rm --no-deps dbtools psql -X -q -v ON_ERROR_STOP=1 -f /opt/allingo/sql/bootstrap-db-roles.sql >/dev/null
  if [ "$seed" = 1 ]; then
    log "Seed core (idempotent)"
    dc run --rm --no-deps tools db-seed core
  fi
  if [ "$cms_migrate" = 1 ]; then
    log "Payload migrate (schema cms)"
    dc run --rm --no-deps tools cms-migrate
  fi
fi

# ---- 6. ứng dụng --------------------------------------------------------------------------------------------------
[ "$prev" != "$tag" ] && [ -n "$prev" ] && printf '%s\n' "$prev" >"$STATE_DIR/previous_tag"
for s in api worker web cms; do
  log "Khởi động $s"
  dc up -d --no-deps "$s"
  wait_healthy "$s" 300
done
if [ "$(compose_env OBSERVABILITY 0)" = "1" ]; then
  "$KIT_DIR/scripts/render-observability.sh"
  dc --profile observability up -d --no-deps prometheus alertmanager grafana node-exporter postgres-exporter redis-exporter
fi

# ---- 7. smoke qua Caddy -------------------------------------------------------------------------------------------
smoke() {
  local body code i
  body="$(mktemp)"
  for i in $(seq 1 10); do
    code="$(site_curl api /v1/health/ready "$body")"
    if [ "$code" = 200 ] && grep -q '"db":true' "$body" && grep -q '"redis":true' "$body"; then break; fi
    [ "$i" = 10 ] && {
      warn "api /v1/health/ready → $code $(head -c 200 "$body")"
      rm -f "$body"
      return 1
    }
    sleep 5
  done
  code="$(site_curl app /vi "$body")"
  { [ "$code" = 200 ] && grep -qi '<html' "$body"; } || {
    warn "app /vi → $code"
    rm -f "$body"
    return 1
  }
  code="$(site_curl cms /admin/login "$body")"
  [ "$code" = 200 ] || {
    warn "cms /admin/login → $code"
    rm -f "$body"
    return 1
  }
  rm -f "$body"
  local apex=(-sS --max-time 10 --resolve "$DOMAIN:$SMOKE_HTTPS_PORT:127.0.0.1" -o /dev/null -w '%{http_code} %{redirect_url}')
  [ "$CADDY_TLS_MODE" = "internal" ] && apex+=(-k)
  log "Smoke OK: api ready (db, redis), app /vi 200, cms /admin/login 200; $DOMAIN → $(curl "${apex[@]}" "https://$DOMAIN:$SMOKE_HTTPS_PORT/" || true)"
}

if ! smoke; then
  if [ "$rollback" = 0 ] && [ -n "$prev" ] && [ "$prev" != "$tag" ]; then
    warn "Smoke lỗi – tự rollback về $prev"
    exec 9>&-
    "$KIT_DIR/scripts/deploy.sh" "$prev" --rollback --no-pull || true
    send_mail "Deploy $tag LỖI – đã rollback về $prev" "Smoke sau deploy $tag thất bại; đã chạy lại $prev. Xem scripts/dc.sh logs."
    die "Deploy $tag thất bại (đã rollback về $prev)"
  fi
  die "Smoke lỗi sau deploy $tag – xem scripts/dc.sh logs --tail 200 api web cms caddy"
fi

printf '%s\n' "$tag" >"$STATE_DIR/deployed_tag"
printf '%s\t%s\t%s\t%ss\n' "$(date -Iseconds)" "$([ "$rollback" = 1 ] && echo rollback || echo deploy)" "$tag" "$(($(date +%s) - started))" >>"$STATE_DIR/history.log"
docker image prune -f >/dev/null 2>&1 || true
log "Xong: $tag đang chạy ($(($(date +%s) - started)) s). Rollback: scripts/rollback.sh (về ${prev:-–})"
