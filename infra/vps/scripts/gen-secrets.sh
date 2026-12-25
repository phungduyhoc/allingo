#!/usr/bin/env bash
# =============================================================================
# Tạo env/*.env từ env/*.env.example với secret ngẫu nhiên (ADR-0056). KHÔNG in giá trị secret.
#   scripts/gen-secrets.sh --domain allingo.vn            (lần đầu – DOMAIN bắt buộc)
#   scripts/gen-secrets.sh                                (tạo tệp còn thiếu, giữ nguyên tệp đã có)
# - Mỗi chỗ @@TÊN@@ nhận một giá trị sinh MỘT lần, lưu ở env/.secrets (chmod 600) → cùng tên = cùng giá trị ở mọi tệp
#   (vd INTERNAL_API_TOKEN ở api.env và cms.env, khoá S3 ở api.env và garage.env). Tệp đã tồn tại không bị ghi đè.
# - Secret dạng hex (0-9a-f): không bao giờ chứa từ mà ops:check coi là yếu (dev/test/secret…) và an toàn trong URL.
# - VAPID (Web Push): cặp khoá P-256 bằng openssl, mã base64url như `web-push generate-vapid-keys`.
# - Sau khi chạy: điền các chỗ __FILL_ME__ (script liệt kê tên khoá) rồi mới deploy.
# =============================================================================
set -euo pipefail
LIB_NO_COMPOSE=1
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"
shopt -u patsub_replacement 2>/dev/null || true

domain=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --domain) domain="${2:?--domain cần giá trị}"; shift 2 ;;
    --domain=*) domain="${1#*=}"; shift ;;
    -h | --help) sed -n '2,12p' "$0"; exit 0 ;;
    *) die "Tham số lạ: $1" ;;
  esac
done

command -v openssl >/dev/null || die "Cần openssl"
command -v perl >/dev/null || die "Cần perl (chuyển hex → nhị phân cho VAPID)"
umask 077
mkdir -p "$ENV_DIR"
SECRETS="$ENV_DIR/.secrets"
touch "$SECRETS"
chmod 600 "$SECRETS"

if [ -z "$domain" ]; then domain="$(env_get "$SECRETS" DOMAIN)"; fi
[ -n "$domain" ] || die "Lần đầu phải có --domain <tên miền gốc> (vd allingo.vn; dry run: localtest.me)"
[[ $domain =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || die "Tên miền không hợp lệ: $domain"

hex() { openssl rand -hex "$1"; }
b64url_from_hex() { perl -e 'print pack("H*", $ARGV[0])' "$1" | basenc --base64url | tr -d '=\n'; }

# Cặp khoá VAPID: private = số vô hướng 32 byte, public = điểm không nén 65 byte (04‖X‖Y)
gen_vapid() {
  local pem text priv pub
  pem="$(openssl ecparam -name prime256v1 -genkey -noout 2>/dev/null)"
  text="$(printf '%s\n' "$pem" | openssl ec -text -noout 2>/dev/null)"
  priv="$(printf '%s\n' "$text" | awk '/^priv:/{f=1;next} /^pub:/{f=0} f' | tr -d ' :\n')"
  pub="$(printf '%s\n' "$text" | awk '/^pub:/{f=1;next} /^ASN1 OID/{f=0} f' | tr -d ' :\n')"
  # openssl có thể thêm 00 đầu (33 byte) hoặc bỏ số 0 đầu → chuẩn hoá đúng 32 byte
  priv="$(printf '%064s' "$priv" | tr ' ' '0')"
  priv="${priv: -64}"
  [ "${#pub}" -eq 130 ] && [ "${pub:0:2}" = "04" ] || die "Sinh khoá VAPID lỗi (openssl)"
  set_secret VAPID_PRIVATE_KEY "$(b64url_from_hex "$priv")"
  set_secret VAPID_PUBLIC_KEY "$(b64url_from_hex "$pub")"
}

get_secret() { env_get "$SECRETS" "$1"; }
set_secret() { printf '%s=%s\n' "$1" "$2" >>"$SECRETS"; }

# Giá trị cho một tên placeholder (sinh nếu chưa có)
secret_for() {
  local name="$1" v
  if [ "$name" = "DOMAIN" ]; then
    printf '%s' "$domain"
    return
  fi
  v="$(get_secret "$name")"
  if [ -z "$v" ]; then
    case "$name" in
      VAPID_PUBLIC_KEY | VAPID_PRIVATE_KEY) gen_vapid ;;
      # Garage: access key id = "GK" + 12 byte hex, secret = 32 byte hex
      S3_ACCESS_KEY_ID) set_secret "$name" "GK$(hex 12)" ;;
      S3_SECRET_ACCESS_KEY | GARAGE_RPC_SECRET | WALG_LIBSODIUM_KEY) set_secret "$name" "$(hex 32)" ;;
      PG_ADMIN_PASSWORD | PG_APP_PASSWORD | VALKEY_PASSWORD | GRAFANA_ADMIN_PASSWORD) set_secret "$name" "$(hex 24)" ;;
      *) set_secret "$name" "$(hex 32)" ;;
    esac
    v="$(get_secret "$name")"
  fi
  printf '%s' "$v"
}

[ -n "$(get_secret DOMAIN)" ] || set_secret DOMAIN "$domain"

created=()
kept=()
for example in "$KIT_DIR"/env/*.env.example; do
  base="$(basename "$example" .example)"
  target="$ENV_DIR/$base"
  if [ -f "$target" ]; then
    kept+=("$base")
    continue
  fi
  tmp="$(mktemp "$ENV_DIR/.$base.XXXXXX")"
  while IFS= read -r line || [ -n "$line" ]; do
    while [[ $line =~ @@([A-Z0-9_]+)@@ ]]; do
      name="${BASH_REMATCH[1]}"
      value="$(secret_for "$name")"
      line="${line//"@@${name}@@"/$value}"
    done
    printf '%s\n' "$line"
  done <"$example" >"$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$target"
  created+=("$base")
done

log "Thư mục env: $ENV_DIR"
[ "${#created[@]}" -gt 0 ] && log "Đã tạo: ${created[*]}"
[ "${#kept[@]}" -gt 0 ] && log "Giữ nguyên (đã có): ${kept[*]}"
missing="$(unfilled_keys "$ENV_DIR"/*.env)"
if [ -n "$missing" ]; then
  log "Còn phải điền tay (tệp:dòng KHOÁ):"
  printf '  %s\n' "$missing" | sed 's/^  //; s/^/  /'
fi
log "Giữ bản sao env/.secrets (hoặc cả thư mục env/) trong trình quản lý mật khẩu – RESTIC_PASSWORD/WALG_LIBSODIUM_KEY cần để khôi phục."
