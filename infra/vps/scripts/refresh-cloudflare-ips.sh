#!/usr/bin/env bash
# Làm mới danh sách dải IP Cloudflare cho trusted_proxies của Caddy (caddy/cloudflare-trusted.caddy) rồi nạp lại Caddy.
#   scripts/refresh-cloudflare-ips.sh [--no-reload]
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

out="$KIT_DIR/caddy/cloudflare-trusted.caddy"
v4="$(curl -fsS --max-time 20 https://www.cloudflare.com/ips-v4)"
v6="$(curl -fsS --max-time 20 https://www.cloudflare.com/ips-v6)"
ranges="$(printf '%s\n%s\n' "$v4" "$v6" | grep -E '^[0-9a-f.:]+/[0-9]+$' | tr '\n' ' ' | sed 's/ $//')"
[ "$(printf '%s' "$ranges" | wc -w)" -ge 10 ] || die "Danh sách IP Cloudflare bất thường – giữ tệp cũ"
{
  echo "# Dải IP Cloudflare (https://www.cloudflare.com/ips/) – cập nhật lần cuối $(date +%F) bởi refresh-cloudflare-ips.sh."
  echo "# Làm mới định kỳ (Cloudflare hiếm khi đổi): scripts/refresh-cloudflare-ips.sh"
  echo "trusted_proxies static $ranges"
} >"$out.tmp"
mv "$out.tmp" "$out"
log "Đã ghi $(printf '%s' "$ranges" | wc -w) dải vào $out"
if [ "${1:-}" != "--no-reload" ] && [ -n "$(container_of caddy)" ]; then
  dc exec -T caddy caddy reload --config /etc/caddy/Caddyfile
  log "Caddy đã nạp lại"
fi
