#!/usr/bin/env bash
# =============================================================================
# Khôi phục / diễn tập khôi phục (docs/runbooks/backup-restore-vps.md).
#   scripts/restore.sh --list                         bản dump cục bộ + snapshot restic
#   scripts/restore.sh --fetch [--snapshot <id>]      tải các bản dump của snapshot restic về backups/pg (để --live-db)
#   scripts/restore.sh --drill [--local] [--files] [--keep]
#       Diễn tập KHÔNG đụng dữ liệu thật: lấy bản dump mới nhất từ restic (hoặc --local: backups/pg), nạp vào Postgres TẠM
#       (volume mới, --network none, archive tắt) rồi so số dòng từng bảng với tệp counts chụp cùng snapshot lúc dump.
#       --files: khôi phục thêm Garage (meta snapshot + data) vào volume mới, chạy Garage tạm và so số object từng bucket.
#   scripts/restore.sh --live-db <tệp.dump|latest> --yes
#       THAY dữ liệu Postgres đang chạy bằng bản dump (dừng api/worker/cms/web, tạo lại database, nạp, cấp quyền, bật lại).
#   scripts/restore.sh --live-files [--snapshot <id>] --yes
#       Ghi đè volume Garage / media CMS / chứng chỉ Caddy bằng snapshot restic (dừng garage, cms, caddy trong lúc ghi).
# Khôi phục theo thời điểm (PITR, wal-g) làm tay theo runbook §5.
# =============================================================================
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

mode="" src=restic files=0 keep=0 yes=0 dump_arg="" snapshot=latest
while [ "$#" -gt 0 ]; do
  case "$1" in
    --list) mode=list; shift ;;
    --fetch) mode=fetch; shift ;;
    --drill) mode=drill; shift ;;
    --local) src=local; shift ;;
    --files) files=1; shift ;;
    --keep) keep=1; shift ;;
    --live-db) mode="live-db"; dump_arg="${2:?--live-db cần tệp dump hoặc latest}"; shift 2 ;;
    --live-files) mode="live-files"; shift ;;
    --snapshot) snapshot="${2:?}"; shift 2 ;;
    --yes) yes=1; shift ;;
    -h | --help) sed -n '2,17p' "$0"; exit 0 ;;
    *) die "Tham số lạ: $1" ;;
  esac
done
[ -n "$mode" ] || die "Chọn --list | --fetch | --drill | --live-db | --live-files (xem --help)"

PENV="$ENV_DIR/postgres.env"
PG_USER="$(env_get "$PENV" POSTGRES_USER allingo_admin)"
PG_DB="$(env_get "$PENV" POSTGRES_DB allingo)"
APP_ROLE="$(env_get "$PENV" APP_DB_ROLE allingo_app)"
PG_IMAGE="$(dc config --images postgres | head -n 1)"
DRILL="${PROJECT}-drill"
WORK="$STATE_DIR/restore-work"

# Tệp do container (root / uid postgres) ghi → đọc/xoá qua container, không cần sudo trên máy
in_container() { docker run --rm -v "$1:/w" --entrypoint sh "$PG_IMAGE" -c "$2"; }

restic_configured() {
  local repo
  repo="$(env_get "$ENV_DIR/backup.env" RESTIC_REPOSITORY)"
  [ -n "$repo" ] && [ "$repo" != "__FILL_ME__" ]
}

# Postgres tạm: volume mới, không mạng, không lưu WAL; $1 = thư mục chứa dump (mount /restore)
drill_pg_start() {
  docker rm -f "$DRILL-pg" >/dev/null 2>&1 || true
  docker volume rm "$DRILL-pgdata" >/dev/null 2>&1 || true
  docker run -d --name "$DRILL-pg" --network none --memory 2g --shm-size 512m \
    -e POSTGRES_USER="$PG_USER" -e POSTGRES_PASSWORD=drill-only -e POSTGRES_DB="$PG_DB" -e PGDATA=/var/lib/postgresql/data/pgdata \
    -v "$DRILL-pgdata:/var/lib/postgresql/data" -v "$KIT_DIR/postgres/bin:/opt/allingo/bin:ro" -v "$1:/restore:ro" \
    "$PG_IMAGE" postgres -c config_file=/etc/postgresql/postgresql.conf -c archive_mode=off -c shared_buffers=256MB -c effective_cache_size=1GB >/dev/null
  for _ in $(seq 1 60); do
    if docker exec "$DRILL-pg" pg_isready -U "$PG_USER" -d "$PG_DB" -h 127.0.0.1 >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  die "Postgres tạm không lên (docker logs $DRILL-pg)"
}

drill_cleanup() {
  [ "$keep" = 1 ] && {
    log "Giữ lại container/volume diễn tập ($DRILL-*) theo --keep"
    return 0
  }
  docker rm -f "$DRILL-pg" "$DRILL-garage" >/dev/null 2>&1 || true
  docker volume rm "$DRILL-pgdata" "$DRILL-garage-meta" "$DRILL-garage-data" >/dev/null 2>&1 || true
  [ -d "$WORK" ] && in_container "$WORK" 'rm -rf /w/src' && rm -rf "$WORK"
  return 0
}

# Nạp dump vào database (container $1): vai trò app phải có trước (GRANT trong dump)
pg_load() {
  local cid="$1" file="$2"
  docker exec "$cid" psql -X -q -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 \
    -c "DO \$\$BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$APP_ROLE') THEN CREATE ROLE \"$APP_ROLE\" NOLOGIN NOBYPASSRLS; END IF; END\$\$;"
  docker exec "$cid" pg_restore -U "$PG_USER" -d "$PG_DB" --exit-on-error -j 2 "$file"
}

case "$mode" in
  list)
    log "Bản dump cục bộ ($BACKUP_DIR/pg):"
    dc exec -T postgres sh -c 'ls -lh /backups/pg 2>/dev/null | tail -n +2' || true
    if restic_configured; then
      log "Snapshot restic:"
      dc run --rm --no-deps restic snapshots --host "$PROJECT" --compact
    fi
    ;;

  fetch)
    restic_configured || die "restic chưa cấu hình"
    # service restic mount backups/ ở /src/backups (ghi được) → khôi phục ra /tmp rồi chép vào backups/pg
    # shellcheck disable=SC2016 # $1/$2 mở rộng TRONG container
    dc run --rm --no-deps --entrypoint sh restic -c \
      'restic restore "$1" --host "$2" --target /tmp/r --include /src/backups/pg >/dev/null && mkdir -p /src/backups/pg && cp -a /tmp/r/src/backups/pg/. /src/backups/pg/ && ls /src/backups/pg | tail -n 6' \
      _ "$snapshot" "$PROJECT"
    log "Đã tải bản dump của snapshot $snapshot về $BACKUP_DIR/pg – tiếp: scripts/restore.sh --live-db <tệp> --yes"
    ;;

  drill)
    t0="$(date +%s)"
    [ -d "$WORK" ] && in_container "$WORK" 'rm -rf /w/src'
    rm -rf "$WORK"
    mkdir -p "$WORK"
    if [ "$src" = restic ]; then
      restic_configured || die "restic chưa cấu hình – dùng --local để diễn tập từ backups/pg"
      log "Lấy bản dump mới nhất từ restic ($snapshot)"
      dc run --rm --no-deps -v "$WORK:/restore" restic restore "$snapshot" --host "$PROJECT" --target /restore --include /src/backups/pg >/dev/null
      dumpdir="$WORK/src/backups/pg"
    else
      dumpdir="$BACKUP_DIR/pg"
    fi
    dump="$(in_container "$dumpdir" 'ls /w 2>/dev/null' | grep -E '^allingo-.*\.dump$' | sort | tail -n 1 || true)"
    [ -n "$dump" ] || die "Không thấy bản dump trong $dumpdir"
    counts_file="${dump%.dump}.counts.tsv"
    log "Diễn tập với $dump (nguồn: $src)"
    drill_pg_start "$dumpdir"
    pg_load "$DRILL-pg" "/restore/$dump"
    docker exec "$DRILL-pg" psql -X -A -t -F $'\t' -U "$PG_USER" -d "$PG_DB" -f /opt/allingo/bin/table-counts.sql >"$WORK/restored.tsv"
    docker exec "$DRILL-pg" cat "/restore/$counts_file" >"$WORK/expected.tsv"
    # tệp counts của dump dùng dấu | (psql -A mặc định) – chuẩn hoá cả hai về tab
    tr '|' '\t' <"$WORK/expected.tsv" | sort >"$WORK/expected.sorted"
    tr '|' '\t' <"$WORK/restored.tsv" | sort >"$WORK/restored.sorted"
    tables="$(wc -l <"$WORK/expected.sorted")"
    rows="$(awk -F'\t' '{s+=$2} END {print s+0}' "$WORK/expected.sorted")"
    if diff -u "$WORK/expected.sorted" "$WORK/restored.sorted" >"$WORK/diff.txt"; then
      log "KHỚP: $tables bảng, $rows dòng – bản dump khôi phục đầy đủ ($(($(date +%s) - t0)) s)"
      result=0
    else
      warn "LỆCH số dòng:"
      head -n 40 "$WORK/diff.txt" >&2
      result=1
    fi
    migrations="$(docker exec "$DRILL-pg" psql -X -A -t -U "$PG_USER" -d "$PG_DB" -c 'SELECT count(*) FROM drizzle.__drizzle_migrations' 2>/dev/null || echo '?')"
    log "Migration trong bản khôi phục: $migrations"

    if [ "$files" = 1 ]; then
      restic_configured || die "--files cần restic"
      log "Khôi phục Garage (meta snapshot + data) vào volume mới"
      docker volume create "$DRILL-garage-meta" >/dev/null
      docker volume create "$DRILL-garage-data" >/dev/null
      dc run --rm --no-deps -v "$DRILL-garage-meta:/restore/src/garage-meta" -v "$DRILL-garage-data:/restore/src/garage-data" \
        restic restore "$snapshot" --host "$PROJECT" --target /restore --include /src/garage-meta --include /src/garage-data >/dev/null
      # Snapshot LMDB mới nhất (một tệp snapshots/<giờ>/db.lmdb) → db.lmdb/data.mdb (cách khôi phục metadata của Garage)
      docker run --rm -v "$DRILL-garage-meta:/meta" --entrypoint sh "$PG_IMAGE" -c \
        'set -e; s=$(ls -1 /meta/snapshots | sort | tail -n 1); [ -n "$s" ]; rm -rf /meta/db.lmdb; mkdir -p /meta/db.lmdb; cp -a "/meta/snapshots/$s/db.lmdb" /meta/db.lmdb/data.mdb; echo "snapshot $s"'
      docker rm -f "$DRILL-garage" >/dev/null 2>&1 || true
      docker run -d --name "$DRILL-garage" --network none --env-file "$ENV_DIR/garage.env" \
        -v "$KIT_DIR/garage/garage.toml:/etc/garage.toml:ro" -v "$DRILL-garage-meta:/var/lib/garage/meta" -v "$DRILL-garage-data:/var/lib/garage/data" \
        "$(dc config --images garage | head -n 1)" >/dev/null
      sleep 5
      for b in allingo-media allingo-recordings allingo-invoices; do
        live="$(dc exec -T -e RUST_LOG=warn garage /garage bucket info "$b" | awk '/^Objects:/{print $2}' || echo '?')"
        drill="$(docker exec -e RUST_LOG=warn "$DRILL-garage" /garage bucket info "$b" 2>&1 | awk '/^Objects:/{print $2}' || echo 'LỖI')"
        log "Garage $b: đang chạy $live object, bản khôi phục $drill object"
        case "$drill" in "" | LỖI) result=1 ;; "$live") ;; *) warn "Garage $b: số object khác bản đang chạy (bình thường nếu có tệp mới sau lần sao lưu)" ;; esac
      done
    fi
    drill_cleanup
    printf '%s\tdrill\t%s\t%s\n' "$(date -Iseconds)" "$dump" "$([ "$result" = 0 ] && echo khop || echo lech)" >>"$STATE_DIR/history.log"
    exit "$result"
    ;;

  live-db)
    [ "$yes" = 1 ] || die "--live-db THAY dữ liệu đang chạy – thêm --yes sau khi đã chắc chắn (runbook §4)"
    if [ "$dump_arg" = latest ]; then
      dump_arg="$(dc exec -T postgres sh -c 'ls /backups/pg' | grep -E '^allingo-.*\.dump$' | sort | tail -n 1)"
    fi
    dump_arg="$(basename "$dump_arg")"
    dc exec -T postgres test -f "/backups/pg/$dump_arg" || die "Không có /backups/pg/$dump_arg (chép tệp vào $BACKUP_DIR/pg hoặc lấy từ restic: restore.sh --list)"
    log "Dừng ứng dụng"
    dc stop web cms worker api
    log "Tạo lại database $PG_DB và nạp $dump_arg"
    dc exec -T postgres psql -X -q -U "$PG_USER" -d postgres -v ON_ERROR_STOP=1 \
      -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$PG_DB' AND pid <> pg_backend_pid();" \
      -c "DROP DATABASE IF EXISTS \"$PG_DB\";" -c "CREATE DATABASE \"$PG_DB\" OWNER \"$PG_USER\";"
    pg_load "$(container_of postgres)" "/backups/pg/$dump_arg"
    dc run --rm --no-deps dbtools psql -X -q -v ON_ERROR_STOP=1 -f /opt/allingo/sql/bootstrap-db-roles.sql >/dev/null
    log "Xoá hàng đợi/cache cũ trên Valkey không bắt buộc – job idempotent theo jobId. Bật lại ứng dụng"
    for s in api worker web cms; do
      dc up -d --no-deps "$s"
      wait_healthy "$s" 300
    done
    log "Khôi phục DB xong từ $dump_arg"
    ;;

  live-files)
    [ "$yes" = 1 ] || die "--live-files GHI ĐÈ Garage/media/chứng chỉ – thêm --yes sau khi đã chắc chắn"
    restic_configured || die "restic chưa cấu hình"
    log "Dừng garage, cms, caddy"
    dc stop caddy cms garage
    # restic service mount các volume ở chế độ :ro → dùng mount ghi riêng cho lần khôi phục này
    vol() { printf '%s_%s' "$PROJECT" "$1"; }
    dc run --rm --no-deps \
      -v "$(vol garage-meta):/restore/src/garage-meta" -v "$(vol garage-data):/restore/src/garage-data" \
      -v "$(vol cms-media):/restore/src/cms-media" -v "$(vol caddy-data):/restore/src/caddy-data" \
      restic restore "$snapshot" --host "$PROJECT" --target /restore \
      --include /src/garage-meta --include /src/garage-data --include /src/cms-media --include /src/caddy-data
    docker run --rm -v "$(vol garage-meta):/meta" --entrypoint sh "$PG_IMAGE" -c \
      'set -e; s=$(ls -1 /meta/snapshots | sort | tail -n 1); [ -n "$s" ]; rm -rf /meta/db.lmdb; mkdir -p /meta/db.lmdb; cp -a "/meta/snapshots/$s/db.lmdb" /meta/db.lmdb/data.mdb; echo "metadata từ snapshot $s"'
    dc up -d --no-deps garage cms caddy
    for s in garage cms caddy; do wait_healthy "$s" 240; done
    log "Khôi phục tệp xong (snapshot $snapshot)"
    ;;
esac
