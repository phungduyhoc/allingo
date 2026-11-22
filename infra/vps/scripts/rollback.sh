#!/usr/bin/env bash
# Quay về tag trước (state/previous_tag) hoặc tag chỉ định – chỉ đổi image api/worker/web/cms, KHÔNG chạy migration ngược
# (migration Drizzle chỉ tiến; bản cũ chạy được trên schema mới vì migration phải tương thích ngược – docs/runbooks/deploy-vps.md).
#   scripts/rollback.sh            # về previous_tag
#   scripts/rollback.sh 1.0.0      # về tag cụ thể
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

target="${1:-$(cat "$STATE_DIR/previous_tag" 2>/dev/null || true)}"
[ -n "$target" ] || die "Không có state/previous_tag – chỉ định tag: scripts/rollback.sh <tag>"
current="$(cat "$STATE_DIR/deployed_tag" 2>/dev/null || true)"
[ "$target" != "$current" ] || die "$target đang chạy rồi"
log "Rollback: ${current:-?} → $target"
shift || true
# Image cũ thường còn trên máy (docker image prune chỉ xoá image lơ lửng) → không kéo lại trừ khi thiếu
pull_flag=--no-pull
for s in api web cms; do
  img="$(IMAGE_TAG="$target" dc config --images "$s" 2>/dev/null | head -n 1)"
  if [ -n "$img" ] && ! docker image inspect "$img" >/dev/null 2>&1; then pull_flag=""; fi
done
exec "$KIT_DIR/scripts/deploy.sh" "$target" --rollback ${pull_flag:+"$pull_flag"} "$@"
