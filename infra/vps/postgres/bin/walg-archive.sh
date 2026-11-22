#!/usr/bin/env bash
# archive_command của Postgres (postgresql.conf): đẩy một tệp WAL lên kho wal-g khi đã cấu hình (env WALG_* trong env/backup.env).
# Chưa cấu hình → trả 0 (Postgres coi như đã lưu và tái sử dụng WAL). Đẩy lỗi → mã khác 0 → Postgres thử lại, WAL dồn trong
# pg_wal (healthwatch.sh cảnh báo qua pg_stat_archiver + dung lượng đĩa).
set -euo pipefail
wal="${1:?thiếu đường dẫn WAL (%p)}"
if [ -n "${WALG_S3_PREFIX:-}" ] || [ -n "${WALG_FILE_PREFIX:-}" ]; then
  exec /usr/local/bin/wal-g wal-push "$wal"
fi
exit 0
