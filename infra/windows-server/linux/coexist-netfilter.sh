#!/usr/bin/env bash
# =============================================================================
# CHỈ CHẠY THỬ (-TestMode) trên máy dev có distro WSL khác đang chạy Docker: mọi distro WSL2 chung một network namespace, nên
# Docker kia (iptables, FORWARD policy DROP, br_netfilter) chặn gói của các mạng Docker của distro thử. Docker của distro thử chạy
# iptables=false (provision.sh --coexist-pool) → thêm tạm luật vào chuỗi DOCKER-USER (chuỗi dành cho người dùng, Docker kia không
# xoá) + MASQUERADE cho dải riêng. Không đụng luật/container của Docker kia. Luật mất khi VM WSL khởi động lại.
#   coexist-netfilter.sh add|remove|status <CIDR>        (root)
# KHÔNG dùng trên máy chủ production (chỉ một distro, Docker tự quản iptables).
# =============================================================================
set -euo pipefail
action="${1:?add|remove|status}"
pool="${2:?CIDR}"
[[ $pool =~ ^[0-9.]+/[0-9]+$ ]] || { echo "CIDR không hợp lệ: $pool" >&2; exit 64; }
command -v iptables >/dev/null || { echo "Thiếu iptables" >&2; exit 2; }
rules=(
  "filter DOCKER-USER -s $pool -j ACCEPT"
  "filter DOCKER-USER -d $pool -j ACCEPT"
  "nat POSTROUTING -s $pool ! -d $pool -j MASQUERADE"
)
if ! iptables -t filter -S DOCKER-USER >/dev/null 2>&1; then
  echo "Không có chuỗi DOCKER-USER (không có Docker khác cùng VM) – không cần luật chạy chung"
  exit 0
fi
for r in "${rules[@]}"; do
  read -r -a parts <<<"$r"
  table="${parts[0]}" chain="${parts[1]}"
  spec=("${parts[@]:2}")
  case "$action" in
    add)
      if ! iptables -t "$table" -C "$chain" "${spec[@]}" 2>/dev/null; then
        if [ "$chain" = DOCKER-USER ]; then iptables -t "$table" -I "$chain" 1 "${spec[@]}"; else iptables -t "$table" -A "$chain" "${spec[@]}"; fi
        echo "Thêm: -t $table $chain ${spec[*]}"
      fi
      ;;
    remove)
      while iptables -t "$table" -C "$chain" "${spec[@]}" 2>/dev/null; do
        iptables -t "$table" -D "$chain" "${spec[@]}"
        echo "Xoá: -t $table $chain ${spec[*]}"
      done
      ;;
    status)
      if iptables -t "$table" -C "$chain" "${spec[@]}" 2>/dev/null; then echo "có: $r"; else echo "không: $r"; fi
      ;;
    *) echo "add|remove|status" >&2; exit 64 ;;
  esac
done
