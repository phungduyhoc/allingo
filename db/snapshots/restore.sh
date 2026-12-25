#!/usr/bin/env bash
# =============================================================================
# Khôi phục bản chụp vào một database TRỐNG (chỉ máy dev).
#   bash db/snapshots/restore.sh <thư-mục-bản-chụp> [tên-database]      (mặc định: allingo)
# Không ghi đè: dừng nếu database đích đã có bảng. Tệp ghi âm đã có trong apps/api/.storage được giữ nguyên.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/../.."
SNAP="${1:?Cách dùng: bash db/snapshots/restore.sh <thư-mục-bản-chụp> [tên-database]}"
DB="${2:-allingo}"
C="${PG_CONTAINER:-allingo-postgres}"
STORE="${SNAPSHOT_STORAGE_DIR:-apps/api/.storage}"
[[ "$DB" =~ ^[a-z_][a-z0-9_]*$ ]] || { echo "Tên database không hợp lệ: $DB" >&2; exit 1; }
U="$(docker exec "$C" printenv POSTGRES_USER)"
sql() { docker exec -i "$C" psql -q -v ON_ERROR_STOP=1 -U "$U" -d "$1" -At; }

(cd "$SNAP" && sha256sum -c --quiet SHA256SUMS)

if [ "$(echo "select count(*) from pg_database where datname = '$DB'" | sql postgres)" = 0 ]; then
  echo "create database $DB" | sql postgres
elif [ "$(echo "select count(*) from information_schema.tables where table_schema in ('iam','catalog','learn','ai','billing','ops','cms')" | sql "$DB")" != 0 ]; then
  echo "Dừng: database '$DB' đã có bảng. Chọn tên khác, hoặc tự xoá database cũ trước nếu chắc chắn không cần." >&2
  exit 1
fi

# Bản chụp có GRANT cho allingo_app; docker compose dev đã tạo sẵn vai trò này, nơi khác thì tạo ở đây
echo "do \$\$ begin if not exists (select from pg_roles where rolname = 'allingo_app') then create role allingo_app nologin nobypassrls; end if; end \$\$" | sql postgres
gunzip -c "$SNAP/allingo.sql.gz" | sql "$DB" >/dev/null

if [ -f "$SNAP/recordings.tar.gz" ]; then
  mkdir -p "$STORE"
  tar -C "$STORE" --skip-old-files -xzf "$SNAP/recordings.tar.gz"
fi
echo "Đã khôi phục $SNAP vào database '$DB'."
