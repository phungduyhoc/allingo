#!/usr/bin/env bash
# =============================================================================
# Xuất bản chụp database dev (cấu trúc + dữ liệu) và tệp ghi âm dùng thử vào db/snapshots/<ngày>/.
#   bash db/snapshots/export.sh [thư-mục-đích]
# CHỈ dùng với dữ liệu demo trên máy dev. Repo công khai: không xuất DB có người dùng thật (CLAUDE.md §9).
# Script dừng nếu thấy tài khoản không phải @allingo.dev.
# Không xuất dữ liệu của: iam.sessions (băm refresh token), ai.tts_cache (trỏ tới âm thanh TTS không nằm trong repo).
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT="${1:-db/snapshots/$(date +%F)}"
C="${PG_CONTAINER:-allingo-postgres}"
STORE=apps/api/.storage
U="$(docker exec "$C" printenv POSTGRES_USER)"
DB="${SNAPSHOT_DB:-$(docker exec "$C" printenv POSTGRES_DB)}"

real="$(docker exec "$C" psql -U "$U" -d "$DB" -Atc "select count(*) from iam.users where email::text not like '%@allingo.dev'")"
if [ "$real" != 0 ]; then
  echo "Dừng: có $real tài khoản không phải tài khoản demo @allingo.dev – không xuất ra repo công khai." >&2
  exit 1
fi

mkdir -p "$OUT"
docker exec "$C" pg_dump -U "$U" -d "$DB" --no-owner \
  --exclude-table-data='iam.sessions' --exclude-table-data='ai.tts_cache' | gzip -9n >"$OUT/allingo.sql.gz"

# Tệp ghi âm + metadata của driver lưu trữ fs, đường dẫn tính từ apps/api/.storage (bỏ rec/test do test tạo)
if [ -d "$STORE/allingo-recordings/rec" ]; then
  tar -C "$STORE" --exclude='rec/test' --sort=name --owner=0 --group=0 --numeric-owner -cf - \
    allingo-recordings .meta/allingo-recordings | gzip -9n >"$OUT/recordings.tar.gz"
fi
(cd "$OUT" && sha256sum ./*.gz >SHA256SUMS)
ls -lh "$OUT"
