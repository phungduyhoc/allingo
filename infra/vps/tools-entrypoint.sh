#!/usr/bin/env bash
# Lệnh của image allingo-tools (infra/vps/tools.Dockerfile). Biến môi trường do compose truyền (env/api.env, env/cms.env…).
set -euo pipefail
cd /repo

cmd="${1:-help}"
[ "$#" -gt 0 ] && shift

case "$cmd" in
  db-seed)
    # Mặc định bộ core; seed chạy bằng vai trò admin (DATABASE_URL_MIGRATE) vì ghi cả bảng có RLS
    sets="${1:-core}"
    export DATABASE_URL="${DATABASE_URL_MIGRATE:-${DATABASE_URL:?Thiếu DATABASE_URL}}"
    exec pnpm --filter @allingo/db seed --set "$sets"
    ;;
  cms-migrate)
    # Payload chỉ dùng migration khi NODE_ENV=production (push tắt) – chạy bằng vai trò allingo_app (có CREATE trên schema cms)
    export NODE_ENV=production
    exec pnpm --filter @allingo/cms payload migrate
    ;;
  search-reindex)
    # scripts/search-reindex.ts dựng cả WorkerModule (worker BullMQ + cổng metrics) và không tự thoát sau khi index xong →
    # theo dõi dòng kết quả rồi thoát (container --rm dừng, các tiến trình còn lại bị huỷ). Không mở cổng metrics thứ hai.
    export WORKER_METRICS_PORT=0
    out="$(mktemp)"
    pnpm --filter @allingo/api search:reindex >"$out" 2>&1 &
    pid=$!
    for _ in $(seq 1 1800); do
      if grep -q 'đã index' "$out"; then
        grep -v '^{' "$out" | tail -n 3
        exit 0
      fi
      if ! kill -0 "$pid" 2>/dev/null; then
        cat "$out"
        wait "$pid" || exit $?
        exit 1
      fi
      sleep 1
    done
    cat "$out"
    echo "search-reindex quá 30 phút" >&2
    exit 1
    ;;
  seed-media)
    exec pnpm --filter @allingo/api seed:media "$@"
    ;;
  help | --help | -h)
    echo "allingo-tools: db-seed [sets] | cms-migrate | search-reindex | seed-media | <lệnh bất kỳ>"
    ;;
  *)
    exec "$cmd" "$@"
    ;;
esac
