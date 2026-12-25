#!/usr/bin/env bash
# =============================================================================
# Canh máy mỗi 15 phút (systemd allingo-healthwatch.timer) → email khi có vấn đề MỚI (không gửi lặp mỗi lần chạy):
#   - đĩa (/ và thư mục Docker) dùng > HEALTH_DISK_PCT (mặc định 80 %)
#   - bản sao lưu thành công gần nhất cũ hơn HEALTH_BACKUP_MAX_AGE_HOURS (26 h)
#   - container khởi động lại (RestartCount tăng) / unhealthy / không chạy
#   - Postgres: archive_command lỗi (pg_stat_archiver) – WAL dồn có thể làm đầy đĩa
#   - smoke /v1/health/ready qua Caddy
# Hết vấn đề → một email "đã ổn". Trạng thái ở state/healthwatch.*
# =============================================================================
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

BENV="$ENV_DIR/backup.env"
disk_pct="$(env_get "$BENV" HEALTH_DISK_PCT 80)"
max_age_h="$(env_get "$BENV" HEALTH_BACKUP_MAX_AGE_HOURS 26)"
problems=()

# ---- đĩa ---------------------------------------------------------------------------------------------------------
docker_root="$(docker info -f '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)"
for mnt in / "$docker_root"; do
  [ -e "$mnt" ] || continue
  used="$(df -P "$mnt" | awk 'NR==2 {gsub("%","",$5); print $5}')"
  if [ "${used:-0}" -gt "$disk_pct" ]; then problems+=("Đĩa $mnt dùng ${used}% (> ${disk_pct}%) – dọn: docker system df; docker image prune -a --filter until=336h"); fi
done

# ---- sao lưu -------------------------------------------------------------------------------------------------------
if [ -s "$STATE_DIR/last_backup_ok" ]; then
  last="$(cut -f1 "$STATE_DIR/last_backup_ok")"
  age_h=$((($(date +%s) - last) / 3600))
  if [ "$age_h" -ge "$max_age_h" ]; then problems+=("Sao lưu thành công gần nhất cách đây ${age_h} giờ (ngưỡng ${max_age_h} h) – journalctl -u allingo-backup"); fi
else
  problems+=("Chưa có lần sao lưu thành công nào (state/last_backup_ok) – chạy scripts/backup.sh và bật allingo-backup.timer")
fi

# ---- container -----------------------------------------------------------------------------------------------------
restarts_file="$STATE_DIR/healthwatch.restarts"
touch "$restarts_file"
new_restarts=""
for svc in postgres valkey meilisearch garage api worker web cms caddy; do
  cid="$(container_of "$svc")"
  if [ -z "$cid" ]; then
    problems+=("Container $svc không chạy")
    continue
  fi
  read -r state health count < <(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}-{{end}} {{.RestartCount}}' "$cid")
  prev_count="$(awk -v s="$svc" -v c="$cid" '$1==s && $2==c {print $3}' "$restarts_file")"
  if [ -n "$prev_count" ] && [ "$count" -gt "$prev_count" ]; then problems+=("$svc khởi động lại $((count - prev_count)) lần từ lần kiểm trước (OOM? lỗi?) – scripts/dc.sh logs --tail 200 $svc"); fi
  new_restarts+="$svc $cid $count"$'\n'
  [ "$state" = running ] || problems+=("$svc trạng thái $state")
  [ "$health" = unhealthy ] && problems+=("$svc unhealthy – scripts/dc.sh logs --tail 200 $svc")
done
printf '%s' "$new_restarts" >"$restarts_file"

# ---- lưu WAL --------------------------------------------------------------------------------------------------------
if [ -n "$(env_get "$BENV" WALG_S3_PREFIX)$(env_get "$BENV" WALG_FILE_PREFIX)" ]; then
  arch="$(dc exec -T -u postgres postgres psql -X -A -t -U "$(env_get "$ENV_DIR/postgres.env" POSTGRES_USER allingo_admin)" -d "$(env_get "$ENV_DIR/postgres.env" POSTGRES_DB allingo)" \
    -c "SELECT CASE WHEN last_failed_time IS NOT NULL AND (last_archived_time IS NULL OR last_failed_time > last_archived_time) THEN 'fail ' || failed_count ELSE 'ok' END FROM pg_stat_archiver" 2>/dev/null || echo '?')"
  case "$arch" in ok | '?') ;; *) problems+=("Đẩy WAL (wal-g) đang lỗi: $arch – kiểm khoá B2/R2, scripts/dc.sh logs postgres") ;; esac
fi

# ---- smoke -----------------------------------------------------------------------------------------------------------
body="$(mktemp)"
code="$(site_curl api /v1/health/ready "$body")"
if [ "$code" != 200 ] || ! grep -q '"db":true' "$body" || ! grep -q '"redis":true' "$body"; then
  problems+=("api /v1/health/ready → $code $(head -c 160 "$body")")
fi
rm -f "$body"

# ---- báo -------------------------------------------------------------------------------------------------------------
state_file="$STATE_DIR/healthwatch.last"
now_digest="$(printf '%s\n' "${problems[@]:-}" | sed -E 's/[0-9]+//g' | sha256sum | cut -c1-16)"
last_digest="$(cat "$state_file" 2>/dev/null || true)"
if [ "${#problems[@]}" -gt 0 ]; then
  if [ "$now_digest" != "$last_digest" ]; then
    send_mail "Cảnh báo VPS (${#problems[@]} vấn đề)" "$(printf -- '- %s\n' "${problems[@]}")"
    printf '%s' "$now_digest" >"$state_file"
  fi
  printf -- '- %s\n' "${problems[@]}" >&2
  exit 1
fi
if [ -n "$last_digest" ] && [ "$last_digest" != ok ]; then
  send_mail "VPS đã ổn" "Mọi kiểm tra của healthwatch đạt lúc $(date -Iseconds)."
fi
printf 'ok' >"$state_file"
log "healthwatch: ổn"
