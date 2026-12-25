#!/usr/bin/env bash
# Cài timer sao lưu (02:30 giờ VN) + healthwatch (15 phút) – cần sudo:
#   sudo infra/vps/scripts/install-systemd.sh [--user deploy]
#   systemctl list-timers 'allingo-*' ; journalctl -u allingo-backup -n 50
set -euo pipefail
user=deploy
[ "${1:-}" = "--user" ] && user="${2:?}"
[ "$(id -u)" = 0 ] || { echo "Chạy bằng sudo" >&2; exit 1; }
kit="$(cd "$(dirname "$0")/.." && pwd)"
for f in "$kit"/systemd/*.service "$kit"/systemd/*.timer; do
  sed -e "s|@@KIT@@|$kit|g" -e "s|@@USER@@|$user|g" "$f" >"/etc/systemd/system/$(basename "$f")"
  chmod 0644 "/etc/systemd/system/$(basename "$f")"
done
systemctl daemon-reload
systemctl enable --now allingo-backup.timer allingo-healthwatch.timer
systemctl list-timers 'allingo-*' --no-pager
