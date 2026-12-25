#!/usr/bin/env bash
# =============================================================================
# Sau khi chép bộ triển khai mới (Update-Allingo.ps1): thêm vào env/*.env các KHOÁ MỚI có trong env/*.env.example, KHÔNG BAO GIỜ
# sửa giá trị đã có. Khoá mới có @@TÊN@@ → lấy env/.secrets (cùng tên = cùng giá trị) hoặc sinh hex ngẫu nhiên như gen-secrets.sh;
# tệp env mới hoàn toàn → để gen-secrets.sh tạo. In tên khoá (không in giá trị).
#   env-merge.sh <thư mục kit infra/vps> [--dry-run]
# Mã thoát: 0 = xong (có thể đã thêm khoá); 3 = có khoá mới cần điền tay (__FILL_ME__) – deploy.sh sẽ từ chối tới khi điền.
# =============================================================================
set -euo pipefail
kit="${1:?Cách dùng: env-merge.sh <kit> [--dry-run]}"
dry=0
[ "${2:-}" = "--dry-run" ] && dry=1
env_dir="${ENV_DIR:-$kit/env}"
secrets="$env_dir/.secrets"
need_fill=0

secret_get() { grep -E "^$1=" "$secrets" 2>/dev/null | tail -n 1 | cut -d= -f2- || true; }

for example in "$kit"/env/*.env.example; do
  base="$(basename "$example" .example)"
  target="$env_dir/$base"
  if [ ! -f "$target" ]; then
    echo "NEW_FILE $base"
    continue
  fi
  while IFS= read -r line || [ -n "$line" ]; do
    [[ $line =~ ^([A-Za-z_][A-Za-z0-9_]*)= ]] || continue
    key="${BASH_REMATCH[1]}"
    grep -qE "^${key}=" "$target" && continue
    value="${line#*=}"
    while [[ $value =~ @@([A-Z0-9_]+)@@ ]]; do
      name="${BASH_REMATCH[1]}"
      v="$(secret_get "$name")"
      if [ -z "$v" ]; then
        if [ "$name" = DOMAIN ]; then
          v="$(secret_get DOMAIN)"
        else
          v="$(openssl rand -hex 32)"
          [ "$dry" = 1 ] || { umask 077; printf '%s=%s\n' "$name" "$v" >>"$secrets"; }
        fi
      fi
      value="${value//"@@${name}@@"/$v}"
    done
    case "$value" in *__FILL_ME__*) echo "FILL $base $key"; need_fill=1 ;; *) echo "ADD $base $key" ;; esac
    if [ "$dry" = 0 ]; then
      printf '\n# Thêm bởi env-merge.sh %s (khoá mới của bản cập nhật)\n%s=%s\n' "$(date +%F)" "$key" "$value" >>"$target"
      chmod 600 "$target"
    fi
  done <"$example"
done
[ "$need_fill" = 1 ] && exit 3
exit 0
