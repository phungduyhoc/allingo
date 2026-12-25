#!/usr/bin/env bash
# =============================================================================
# Sao lưu hằng đêm (systemd allingo-backup.timer, ADR-0056 – RPO 24 h với dump, ≤ 5 phút khi bật wal-g):
#   1. pg_dump -Fc + đếm dòng mọi bảng trên CÙNG snapshot (postgres/bin/dump-with-counts.sh) → backups/pg/
#   2. wal-g backup-push (base backup) + giữ WALG_RETAIN_FULL bản – khi WALG_S3_PREFIX/WALG_FILE_PREFIX đã đặt;
#      WAL đẩy liên tục bởi archive_command (archive_timeout 300 s)
#   3. snapshot metadata Garage (nhất quán) rồi restic: dump + env/ + Garage (meta snapshot, data) + media CMS + chứng chỉ
#      Caddy + Valkey → B2/R2 (mã hoá), forget 7 ngày/4 tuần/6 tháng + prune; Chủ nhật: restic check 5 % dữ liệu
#   4. xoá dump cục bộ cũ hơn BACKUP_LOCAL_KEEP_DAYS; ghi state/last_backup_ok
# Lỗi bất kỳ → email (Gmail SMTP) + mã thoát 1.
#   scripts/backup.sh [--no-offsite]
# =============================================================================
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

offsite=1
for a in "$@"; do
  case "$a" in
    --no-offsite) offsite=0 ;;
    *) die "Tham số lạ: $a" ;;
  esac
done

with_lock backup
BENV="$ENV_DIR/backup.env"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
started="$(date +%s)"
step="khởi động"
report=()

on_error() {
  local rc=$?
  send_mail "Sao lưu LỖI ở bước: $step" "backup.sh thất bại (mã $rc) ở bước \"$step\" lúc $(date -Iseconds).
Đã xong: ${report[*]:-không có}.
Xem: journalctl -u allingo-backup --since today ; scripts/dc.sh logs --tail 100 postgres"
  exit "$rc"
}
trap on_error ERR

# ---- 1. dump + đếm dòng -------------------------------------------------------------------------------------------
step="pg_dump"
prepare_backup_dirs
dump="/backups/pg/allingo-$stamp.dump"
counts="/backups/pg/allingo-$stamp.counts.tsv"
out="$(dc exec -T -u postgres postgres /opt/allingo/bin/dump-with-counts.sh "$dump" "$counts")"
report+=("pg_dump ($out)")
log "pg_dump xong: $out"

# ---- 2. wal-g base backup -----------------------------------------------------------------------------------------
if [ -n "$(env_get "$BENV" WALG_S3_PREFIX)$(env_get "$BENV" WALG_FILE_PREFIX)" ]; then
  step="wal-g backup-push"
  keep="$(env_get "$BENV" WALG_RETAIN_FULL 7)"
  # shellcheck disable=SC2016 # $POSTGRES_USER/$PGDATA mở rộng TRONG container
  dc exec -T -u postgres -e PGHOST=/var/run/postgresql postgres bash -c 'PGUSER="$POSTGRES_USER" PGDATABASE="$POSTGRES_DB" wal-g backup-push "$PGDATA"' 2>&1 | tail -n 3
  dc exec -T -u postgres -e PGHOST=/var/run/postgresql postgres bash -c "PGUSER=\"\$POSTGRES_USER\" PGDATABASE=\"\$POSTGRES_DB\" wal-g delete retain FULL $keep --confirm" 2>&1 | tail -n 2 || warn "wal-g delete retain lỗi (không chặn)"
  report+=("wal-g base backup")
else
  log "wal-g chưa cấu hình (WALG_S3_PREFIX trống) – chỉ có dump hằng đêm"
fi

# ---- 3. restic ra ngoài máy ----------------------------------------------------------------------------------------
repo="$(env_get "$BENV" RESTIC_REPOSITORY)"
if [ "$offsite" = 1 ] && [ -n "$repo" ] && [ "$repo" != "__FILL_ME__" ]; then
  step="garage meta snapshot"
  dc exec -T -e RUST_LOG=warn garage /garage meta snapshot >/dev/null
  step="restic init"
  if ! dc run --rm --no-deps restic cat config >/dev/null 2>&1; then
    dc run --rm --no-deps restic init
  fi
  step="restic backup"
  # db.lmdb đang mở có thể không nhất quán → chỉ lấy snapshots/ + khoá nút + layout (khôi phục từ snapshot)
  dc run --rm --no-deps restic backup --host "$PROJECT" --tag nightly --tag "$stamp" \
    --exclude /src/garage-meta/db.lmdb --exclude /src/garage-meta/db.sqlite \
    /src/backups/pg /src/env /src/garage-meta /src/garage-data /src/cms-media /src/caddy-data /src/valkey 2>&1 | tail -n 4
  step="restic forget/prune"
  dc run --rm --no-deps restic forget --host "$PROJECT" --prune \
    --keep-daily "$(env_get "$BENV" RESTIC_KEEP_DAILY 7)" --keep-weekly "$(env_get "$BENV" RESTIC_KEEP_WEEKLY 4)" \
    --keep-monthly "$(env_get "$BENV" RESTIC_KEEP_MONTHLY 6)" 2>&1 | tail -n 3
  if [ "$(date +%u)" = 7 ]; then
    step="restic check"
    dc run --rm --no-deps restic check --read-data-subset=5% 2>&1 | tail -n 2
  fi
  report+=("restic → $(printf '%s' "$repo" | sed -E 's#(s3:https?://[^/]+/[^/]+).*#\1/…#')")
else
  warn "restic chưa cấu hình hoặc --no-offsite – bản sao lưu CHỈ nằm trên VPS"
  [ "$offsite" = 1 ] && send_mail "Sao lưu chưa ra ngoài máy" "RESTIC_REPOSITORY chưa cấu hình trong env/backup.env – bản dump $stamp chỉ nằm trên VPS."
fi

# ---- 4. dọn + ghi trạng thái ---------------------------------------------------------------------------------------
step="dọn dump cũ"
keep_days="$(env_get "$BENV" BACKUP_LOCAL_KEEP_DAYS 3)"
dc exec -T postgres find /backups/pg -type f \( -name '*.dump' -o -name '*.counts.tsv' \) -mtime "+$keep_days" -delete
trap - ERR
printf '%s\t%s\n' "$(date +%s)" "$stamp" >"$STATE_DIR/last_backup_ok"
printf '%s\tbackup\t%s\t%ss\t%s\n' "$(date -Iseconds)" "$stamp" "$(($(date +%s) - started))" "${report[*]}" >>"$STATE_DIR/history.log"
log "Sao lưu xong trong $(($(date +%s) - started)) s: ${report[*]}"
