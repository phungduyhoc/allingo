#!/usr/bin/env bash
# Chạy TRONG container postgres (backup.sh gọi qua `docker compose exec -u postgres`): pg_dump -Fc và đếm dòng mọi bảng
# trên CÙNG một snapshot (pg_export_snapshot) → restore.sh --drill so khớp chính xác dù hệ thống đang ghi.
#   dump-with-counts.sh <tệp.dump> <tệp.counts.tsv>
set -euo pipefail
out="${1:?thiếu tệp dump}"
counts="${2:?thiếu tệp counts}"
db="${POSTGRES_DB:?}"
user="${POSTGRES_USER:?}"

# Lỗi giữa chừng → không để lại tệp dở (thành công thì đã đổi tên trước khi thoát)
trap 'rm -f "$out.partial" "$counts.partial"' EXIT

# Phiên giữ snapshot: REPEATABLE READ, mở suốt thời gian pg_dump chạy
coproc PSQL { psql -X -q -A -t -v ON_ERROR_STOP=1 -U "$user" -d "$db"; }
echo 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;' >&"${PSQL[1]}"
echo 'SELECT pg_export_snapshot();' >&"${PSQL[1]}"
IFS= read -r snapshot <&"${PSQL[0]}"
[ -n "$snapshot" ] || { echo "không lấy được snapshot" >&2; exit 1; }

pg_dump -U "$user" -d "$db" --snapshot="$snapshot" -Fc -Z 6 -f "$out.partial"

# Đếm trong cùng giao dịch (cùng snapshot với bản dump); dòng đánh dấu báo hết kết quả.
# Bỏ dòng chú thích (--) trước khi gộp thành một dòng; dựng chuỗi trước rồi ghi từ shell chính (fd của coproc không dùng được
# trong subshell của pipeline)
query="$(grep -v '^[[:space:]]*--' /opt/allingo/bin/table-counts.sql | tr '\n' ' ')"
printf '%s SELECT %s;\n' "$query" "'__END__'" >&"${PSQL[1]}"
: >"$counts.partial"
while IFS= read -r line <&"${PSQL[0]}"; do
  [ "$line" = '__END__' ] && break
  printf '%s\n' "$line" >>"$counts.partial"
done
echo 'COMMIT;' >&"${PSQL[1]}"
eval "exec ${PSQL[1]}>&-"
wait "$PSQL_PID" || true

mv "$out.partial" "$out"
mv "$counts.partial" "$counts"
echo "dump: $(du -h "$out" | cut -f1), $(wc -l <"$counts") bảng"
