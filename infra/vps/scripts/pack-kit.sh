#!/usr/bin/env bash
# Đóng gói bộ triển khai (infra/vps + rule/dashboard của infra/observability) để chép lên VPS – giữ nguyên cấu trúc thư mục
# của repo, nên trên VPS giải nén vào /opt/allingo là có /opt/allingo/infra/vps (env/, state/, backups/ không bị đụng tới).
#   infra/vps/scripts/pack-kit.sh [--ref <git ref>|--worktree] [--out allingo-kit.tgz]
#     --ref HEAD (mặc định): lấy từ git (chỉ tệp đã commit) · --worktree: lấy thư mục hiện tại (trừ env/*.env, state/, backups/)
#   scp allingo-kit.tgz deploy@<vps>:/tmp/ && ssh deploy@<vps> 'tar -xzf /tmp/allingo-kit.tgz -C /opt/allingo'
# deploy-vps.yml làm đúng bước này trước khi gọi deploy.sh.
set -euo pipefail
ref=HEAD out=allingo-kit.tgz worktree=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --ref) ref="${2:?}"; shift 2 ;;
    --worktree) worktree=1; shift ;;
    --out) out="${2:?}"; shift 2 ;;
    *) echo "Tham số lạ: $1" >&2; exit 1 ;;
  esac
done
root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
out="$(realpath -m "$out")"
paths=(infra/vps infra/observability/prometheus/rules infra/observability/grafana)
if [ "$worktree" = 1 ]; then
  tar -czf "$out" -C "$root" --exclude='infra/vps/env/*.env' --exclude='infra/vps/env/.secrets' --exclude='infra/vps/env/ghcr.token' \
    --exclude='infra/vps/state' --exclude='infra/vps/backups' "${paths[@]}"
  src="thư mục làm việc"
else
  git -C "$root" archive --format=tar.gz -o "$out" "$ref" -- "${paths[@]}"
  src="$ref"
fi
echo "Đã tạo $out từ $src ($(du -h "$out" | cut -f1))"
