#!/usr/bin/env bash
# =============================================================================
# Khởi tạo Garage một nút (idempotent – chạy lại an toàn): layout → khoá S3 của ứng dụng → 3 bucket → website (đọc công khai)
# cho bucket media → CORS + lifecycle qua S3 API (scripts/s3-setup.mjs, chạy trong image api – có sẵn @aws-sdk/client-s3).
#   scripts/garage-init.sh
# Garage KHÔNG có bucket policy/ACL: đọc công khai media = website endpoint (Caddy chuyển GET/HEAD không ký ở
# s3.<DOMAIN>/allingo-media/* sang cổng 3902). Ghi âm/hoá đơn chỉ qua URL ký.
# Thời hạn lưu ghi âm 90/365 ngày do job ops.retention_cleanup của ứng dụng xoá theo learn.recordings.expires_at (khoá đối tượng
# không chia tiền tố theo gói nên lifecycle theo tiền tố không áp được) – lifecycle ở đây chỉ dọn multipart dở dang.
# =============================================================================
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

GENV="$ENV_DIR/garage.env"
key_id="$(env_get "$GENV" S3_ACCESS_KEY_ID)"
key_secret="$(env_get "$GENV" S3_SECRET_ACCESS_KEY)"
capacity="$(env_get "$GENV" GARAGE_CAPACITY 60G)"
zone="$(env_get "$GENV" GARAGE_ZONE sg1)"
[ -n "$key_id" ] && [ -n "$key_secret" ] || die "Thiếu S3_ACCESS_KEY_ID/S3_SECRET_ACCESS_KEY trong env/garage.env"
[ "$(env_get "$ENV_DIR/api.env" S3_ACCESS_KEY_ID)" = "$key_id" ] || die "S3_ACCESS_KEY_ID của api.env khác garage.env"

BUCKETS=(allingo-media allingo-recordings allingo-invoices)
KEY_NAME=allingo-app

g() { dc exec -T -e RUST_LOG=warn garage /garage "$@"; }

dc up -d garage
wait_healthy garage 120

# 1) Layout một nút
if g layout show | grep -q 'Current cluster layout version: 0'; then
  node_id="$(g node id -q | cut -d@ -f1)"
  log "Garage: gán vai trò cho nút $node_id (zone $zone, $capacity)"
  g layout assign -z "$zone" -c "$capacity" "$node_id" >/dev/null
  g layout apply --version 1 >/dev/null
else
  log "Garage: layout đã có – giữ nguyên"
fi

# 2) Khoá S3 của ứng dụng (nhập khoá do gen-secrets sinh → không cần đọc secret từ đầu ra Garage)
if g key info "$KEY_NAME" >/dev/null 2>&1; then
  log "Garage: khoá $KEY_NAME đã có"
else
  g key import --yes -n "$KEY_NAME" "$key_id" "$key_secret" >/dev/null
  log "Garage: đã nhập khoá $KEY_NAME"
fi

# 3) Bucket + quyền (owner: cần cho PutBucketCors/Lifecycle)
for b in "${BUCKETS[@]}"; do
  if g bucket info "$b" >/dev/null 2>&1; then
    log "Garage: bucket $b đã có"
  else
    g bucket create "$b" >/dev/null
    log "Garage: đã tạo bucket $b"
  fi
  g bucket allow --read --write --owner "$b" --key "$KEY_NAME" >/dev/null
done

# 4) Đọc công khai cho media (website endpoint)
g bucket website --allow allingo-media >/dev/null
log "Garage: allingo-media bật website (đọc công khai qua https://s3.$DOMAIN/allingo-media/…)"

# 5) CORS + lifecycle qua S3 API, gọi thẳng garage:3900 trong mạng nội bộ (không cần Caddy/chứng chỉ)
dc run --rm --no-deps s3setup
log "Garage: xong"
