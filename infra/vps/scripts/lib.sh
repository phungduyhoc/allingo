#!/usr/bin/env bash
# Hàm dùng chung cho scripts/*.sh của bộ triển khai VPS (ADR-0056). Được `source`, không chạy trực tiếp.
# Biến có thể ghi đè: ENV_DIR (mặc định <kit>/env), STATE_DIR (<kit>/state), BACKUP_DIR (<kit>/backups), IMAGE_TAG.
# Không bao giờ `source` tệp env (giá trị có dấu cách/<>): đọc từng khoá bằng env_get.

KIT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_DIR="${ENV_DIR:-$KIT_DIR/env}"
STATE_DIR="${STATE_DIR:-$KIT_DIR/state}"
BACKUP_DIR="${BACKUP_DIR:-$KIT_DIR/backups}"
export ENV_DIR BACKUP_DIR

log() { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
warn() { printf '[%s] CẢNH BÁO: %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >&2; }
die() {
  printf '[%s] LỖI: %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >&2
  exit 1
}

# env_get <tệp> <KHOÁ> [mặc định] – giá trị của dòng KHOÁ=… cuối cùng (bỏ ngoặc kép bao ngoài)
env_get() {
  local file="$1" key="$2" def="${3-}" line val
  line="$(grep -E "^${key}=" "$file" 2>/dev/null | tail -n 1 || true)"
  if [ -z "$line" ]; then
    printf '%s' "$def"
    return 0
  fi
  val="${line#*=}"
  if [[ ${#val} -ge 2 && ${val:0:1} == '"' && ${val: -1} == '"' ]]; then
    val="${val:1:${#val}-2}"
  elif [[ ${#val} -ge 2 && ${val:0:1} == "'" && ${val: -1} == "'" ]]; then
    val="${val:1:${#val}-2}"
  fi
  printf '%s' "$val"
}

compose_env() { env_get "$ENV_DIR/compose.env" "$1" "${2-}"; }

# Tệp env còn chỗ chưa điền (__FILL_ME__ hoặc @@…@@)? In "tệp:dòng KHOÁ", không in giá trị
unfilled_keys() {
  local f base
  for f in "$@"; do
    base="$(basename "$f")"
    if [ ! -f "$f" ]; then
      echo "$base: THIẾU TỆP"
      continue
    fi
    grep -nE '__FILL_ME__|@@[A-Z0-9_]+@@' "$f" | sed -E "s/^([0-9]+):([A-Za-z0-9_]+)=.*/${base}:\\1 \\2/" || true
  done
}

# Khoá đơn giản bằng flock để deploy/backup không chạy chồng nhau
with_lock() {
  local name="$1"
  exec 9>"$STATE_DIR/$name.lock"
  flock -n 9 || die "Đang có tiến trình $name khác chạy ($STATE_DIR/$name.lock)"
}

dc() {
  docker compose -p "$PROJECT" --project-directory "$KIT_DIR" --env-file "$ENV_DIR/compose.env" "${COMPOSE_FILES[@]}" "$@"
}

# Đăng nhập GHCR bằng token chỉ đọc (env/ghcr.token, quyền read:packages) khi package private
ghcr_login() {
  local user
  user="$(compose_env GHCR_USER)"
  if [ -n "$user" ] && [ -s "$ENV_DIR/ghcr.token" ]; then
    docker login ghcr.io -u "$user" --password-stdin <"$ENV_DIR/ghcr.token" >/dev/null
  fi
}

# Thư mục sao lưu trong container postgres (bind mount BACKUP_DIR thuộc người dùng máy) → tạo với chủ postgres để pg_dump
# (dump-with-counts) và wal-g kho tệp (WALG_FILE_PREFIX=/backups/walg – dry run / ổ gắn thêm) ghi được
prepare_backup_dirs() {
  dc exec -T postgres install -d -o postgres -g postgres -m 0750 /backups/pg /backups/walg
}

# Container id của service (rỗng nếu chưa chạy)
container_of() { dc ps -q "$1" 2>/dev/null | head -n 1; }

# wait_healthy <service> [giây] – chờ healthcheck "healthy" (service không có healthcheck: chờ running)
wait_healthy() {
  local svc="$1" timeout="${2:-180}" waited=0 cid status=""
  while :; do
    cid="$(container_of "$svc")"
    if [ -n "$cid" ]; then
      status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || echo unknown)"
      case "$status" in
        healthy) return 0 ;;
        exited | dead) die "$svc đã dừng (xem: scripts/dc.sh logs --tail 100 $svc)" ;;
      esac
    fi
    if [ "$waited" -ge "$timeout" ]; then
      die "$svc chưa healthy sau ${timeout}s (trạng thái: ${status:-không có container}) – xem: scripts/dc.sh logs --tail 100 $svc"
    fi
    sleep 3
    waited=$((waited + 3))
  done
}

# send_mail <tiêu đề> <nội dung> – email cảnh báo qua SMTP (Gmail 587 STARTTLS) bằng curl; thiếu cấu hình → chỉ ghi log
send_mail() {
  local subject="$1" body="$2" f="$ENV_DIR/backup.env"
  local to from url tls user pass msg cfg
  to="$(env_get "$f" ALERT_EMAIL_TO)"
  from="$(env_get "$f" ALERT_EMAIL_FROM "$to")"
  url="$(env_get "$f" ALERT_SMTP_URL smtp://smtp.gmail.com:587)"
  tls="$(env_get "$f" ALERT_SMTP_TLS required)"
  user="$(env_get "$f" ALERT_SMTP_USER)"
  pass="$(env_get "$f" ALERT_SMTP_PASS)"
  if [ -z "$to" ] || [ "$to" = "__FILL_ME__" ]; then
    warn "Chưa cấu hình ALERT_EMAIL_TO (env/backup.env) – không gửi email: $subject"
    return 0
  fi
  msg="$(mktemp)"
  cfg="$(mktemp)"
  chmod 600 "$msg" "$cfg"
  {
    printf 'From: Allingo VPS <%s>\r\n' "$from"
    printf 'To: %s\r\n' "$to"
    printf 'Subject: =?UTF-8?B?%s?=\r\n' "$(printf '[%s] %s' "${DOMAIN:-allingo}" "$subject" | base64 -w0)"
    printf 'Date: %s\r\n' "$(date -R)"
    printf 'MIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n'
    printf '%s\n\n-- \nMáy: %s\n' "$body" "$(hostname)"
  } >"$msg"
  local args=(--silent --show-error --max-time 30 --url "$url" --mail-from "$from" --mail-rcpt "$to" --upload-file "$msg")
  [ "$tls" = "required" ] && args+=(--ssl-reqd)
  if [ -n "$user" ] && [ "$user" != "__FILL_ME__" ]; then
    # Mật khẩu qua tệp cấu hình curl (không lộ trên dòng lệnh / ps)
    printf 'user = "%s:%s"\n' "$user" "$pass" >"$cfg"
    args+=(--config "$cfg")
  fi
  if curl "${args[@]}"; then log "Đã gửi email: $subject"; else warn "Gửi email thất bại: $subject"; fi
  rm -f "$msg" "$cfg"
}

# curl tới Caddy trên chính máy này theo tên host thật (kiểm cả TLS + định tuyến); CA nội bộ (dry run) → -k
# site_curl <host con> <đường dẫn> <tệp body> → in mã HTTP. Cổng: SMOKE_HTTPS_PORT (compose.env, mặc định 443; Windows Server/WSL:
# Caddy trong compose chỉ định tuyến nội bộ trên 127.0.0.1:9443 – ADR-0057)
site_curl() {
  local host="$1.$DOMAIN" path="$2" out="$3"
  local args=(-sS --max-time 20 --resolve "$host:$SMOKE_HTTPS_PORT:127.0.0.1" -o "$out" -w '%{http_code}')
  [ "$CADDY_TLS_MODE" = "internal" ] && args+=(-k)
  curl "${args[@]}" "https://$host:$SMOKE_HTTPS_PORT$path" || true
}

# ------------------------------------------------------------------ khởi tạo (cần env/compose.env)
# gen-secrets.sh chỉ cần các hàm ở trên (compose.env chưa tồn tại)
if [ -n "${LIB_NO_COMPOSE:-}" ]; then return 0; fi

[ -f "$ENV_DIR/compose.env" ] || die "Chưa có $ENV_DIR/compose.env – chạy scripts/gen-secrets.sh --domain <tên miền> trước"

PROJECT="$(compose_env COMPOSE_PROJECT_NAME allingo)"
DOMAIN="$(compose_env DOMAIN)"
CADDY_TLS_MODE="$(compose_env CADDY_TLS)"
SMOKE_HTTPS_PORT="$(compose_env SMOKE_HTTPS_PORT 443)"
mkdir -p "$STATE_DIR" "$BACKUP_DIR"

# Tag image đang chạy (deploy.sh ghi); IMAGE_TAG trong môi trường thắng
if [ -z "${IMAGE_TAG:-}" ] && [ -s "$STATE_DIR/deployed_tag" ]; then
  IMAGE_TAG="$(cat "$STATE_DIR/deployed_tag")"
fi
export IMAGE_TAG="${IMAGE_TAG:-}"

COMPOSE_FILES=(-f "$KIT_DIR/compose.prod.yml")
if [ "$(compose_env VPS_RAM_GB 12)" = "8" ]; then COMPOSE_FILES+=(-f "$KIT_DIR/compose.8gb.yml"); fi
for extra in $(compose_env COMPOSE_EXTRA_FILES); do COMPOSE_FILES+=(-f "$KIT_DIR/$extra"); done
