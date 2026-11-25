#!/usr/bin/env bash
# =============================================================================
# Chuẩn bị distro WSL "Allingo" (Ubuntu 24.04) cho production trên Windows Server 2022 (ADR-0057). Chạy bằng root, idempotent –
# Install-AllingoPrereqs.ps1 gọi qua stdin:  wsl -d Allingo -u root -- bash -s -- [tham số] < provision.sh
#   --user allingo                 người dùng mặc định (nhóm docker; sudo không mật khẩu như `deploy` của VPS)
#   --docker-apt-url <url>         kho apt Docker (release.json → docker.apt_url)
#   --docker-gpg-fingerprint <fp>  vân tay khoá ký kho apt Docker (kiểm trước khi tin)
#   --coexist-pool <CIDR>          CHỈ chạy thử trên máy có distro Docker khác (WSL chung network namespace): dải mạng Docker
#                                  riêng, iptables=false, không tạo docker0 – không đụng luật netfilter của Docker kia
#   --swap-note                    (không làm gì – swap của WSL đặt trong .wslconfig ở Windows)
# Làm: /etc/wsl.conf (systemd, user, không nối PATH Windows), gói hệ thống, Docker Engine + compose plugin (download.docker.com),
#      daemon.json (xoay vòng log, live-restore), sysctl như bootstrap-host.sh, /usr/local/bin/allingo-keepalive, /opt/allingo.
# Sau lần đầu (wsl.conf đổi) Windows phải `wsl --terminate <distro>` để systemd chạy – script in "RESTART_REQUIRED".
# =============================================================================
set -euo pipefail
user=allingo
apt_url=https://download.docker.com/linux/ubuntu
gpg_fp=9DC858229FC7DD38854AE2D88D81803C0EBFCD88
coexist_pool=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --user) user="${2:?}"; shift 2 ;;
    --docker-apt-url) apt_url="${2:?}"; shift 2 ;;
    --docker-gpg-fingerprint) gpg_fp="${2:?}"; shift 2 ;;
    --coexist-pool) coexist_pool="${2:?}"; shift 2 ;;
    --swap-note) shift ;;
    *) echo "Tham số lạ: $1" >&2; exit 64 ;;
  esac
done
[ "$(id -u)" = 0 ] || { echo "Chạy bằng root (wsl -u root)" >&2; exit 1; }
log() { printf '[provision %s] %s\n' "$(date '+%H:%M:%S')" "$*"; }
export DEBIAN_FRONTEND=noninteractive
# shellcheck source=/dev/null
. /etc/os-release
[ "${ID:-}" = ubuntu ] || log "CẢNH BÁO: viết cho Ubuntu 24.04 (đang là ${PRETTY_NAME:-?})"
restart_required=0

# ---- wsl.conf -------------------------------------------------------------------------------------------------------
want_conf="$(cat <<EOF
# Allingo (ADR-0057) – Install-AllingoPrereqs.ps1 sinh. Đổi tệp này cần: wsl --terminate <distro>
[boot]
systemd=true

[user]
default=$user

[interop]
# Không nối PATH của Windows vào distro (tránh gọi nhầm docker.exe/node.exe của Windows, chậm khi tra lệnh)
appendWindowsPath=false

[automount]
options="metadata,umask=022,fmask=011"
EOF
)"
if [ "$(cat /etc/wsl.conf 2>/dev/null)" != "$want_conf" ]; then
  printf '%s\n' "$want_conf" >/etc/wsl.conf
  restart_required=1
  log "Đã ghi /etc/wsl.conf"
fi

# ---- người dùng ----------------------------------------------------------------------------------------------------
if ! id "$user" >/dev/null 2>&1; then
  useradd -m -s /bin/bash "$user"
  log "Đã tạo người dùng $user"
fi
install -d -m 0750 -o "$user" -g "$user" /opt/allingo
printf '%s ALL=(ALL) NOPASSWD:ALL\n' "$user" >/etc/sudoers.d/90-allingo
chmod 440 /etc/sudoers.d/90-allingo

# ---- gói -----------------------------------------------------------------------------------------------------------
log "Gói hệ thống"
apt-get update -q
apt-get -y -q upgrade
apt-get install -y -q ca-certificates curl gnupg openssl perl coreutils util-linux jq rsync git tar gzip \
  unattended-upgrades iproute2 >/dev/null

# ---- Docker --------------------------------------------------------------------------------------------------------
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  log "Docker Engine + compose plugin ($apt_url)"
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "$apt_url/gpg" -o /etc/apt/keyrings/docker.asc.tmp
  fp="$(gpg --show-keys --with-colons /etc/apt/keyrings/docker.asc.tmp 2>/dev/null | awk -F: '/^fpr:/ {print $10; exit}')"
  if [ "$fp" != "$gpg_fp" ]; then
    rm -f /etc/apt/keyrings/docker.asc.tmp
    echo "Vân tay khoá kho Docker không khớp (nhận $fp, cần $gpg_fp) – dừng" >&2
    exit 2
  fi
  mv /etc/apt/keyrings/docker.asc.tmp /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] $apt_url ${UBUNTU_CODENAME:-$VERSION_CODENAME} stable" \
    >/etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
fi
usermod -aG docker "$user"

install -d -m 0755 /etc/docker
if [ -n "$coexist_pool" ]; then
  # Chạy thử: một Docker khác đang chạy trong distro khác cùng VM WSL (chung network namespace + netfilter) → không quản lý
  # iptables, dải địa chỉ riêng, và bridge mặc định RIÊNG `alltest0` (tạo trước khi dockerd chạy). KHÔNG dùng "bridge": "none":
  # dockerd khi tắt bridge mặc định sẽ XOÁ interface docker0 – của Docker kia (cùng namespace). Install-AllingoPrereqs.ps1
  # -TestMode thêm luật ACCEPT/MASQUERADE tạm vào DOCKER-USER/POSTROUTING (coexist-netfilter.sh).
  base="${coexist_pool%/*}"
  gw="${base%.*.*}.255.1/24"
  install -d -m 0755 /etc/systemd/system/docker.service.d
  cat >/etc/systemd/system/docker.service.d/10-allingo-coexist.conf <<EOF
# Allingo -TestMode: bridge mặc định riêng (không đụng docker0 của Docker khác cùng VM WSL)
[Service]
ExecStartPre=/bin/sh -c 'ip link show alltest0 >/dev/null 2>&1 || ip link add name alltest0 type bridge; ip addr replace $gw dev alltest0; ip link set alltest0 up'
EOF
  want_daemon="$(cat <<EOF
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "20m", "max-file": "5" },
  "live-restore": true,
  "iptables": false,
  "ip6tables": false,
  "bridge": "alltest0",
  "default-address-pools": [{ "base": "$coexist_pool", "size": 24 }]
}
EOF
)"
  if [ -d /run/systemd/system ]; then systemctl daemon-reload; fi
else
  want_daemon="$(cat <<'EOF'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "20m", "max-file": "5" },
  "live-restore": true
}
EOF
)"
fi
if [ "$(cat /etc/docker/daemon.json 2>/dev/null)" != "$want_daemon" ]; then
  printf '%s\n' "$want_daemon" >/etc/docker/daemon.json
  log "Đã ghi /etc/docker/daemon.json${coexist_pool:+ (chế độ chạy chung – $coexist_pool)}"
  if [ -d /run/systemd/system ]; then systemctl restart docker || true; fi
fi
if [ -d /run/systemd/system ]; then systemctl enable --now docker >/dev/null 2>&1 || true; fi

# ---- sysctl (như bootstrap-host.sh) ---------------------------------------------------------------------------------
cat >/etc/sysctl.d/90-allingo.conf <<'EOF'
# Ưu tiên RAM, chỉ dùng swap khi gần hết bộ nhớ (swap của WSL: .wslconfig)
vm.swappiness = 10
# Valkey khuyến nghị (fork khi ghi RDB/AOF rewrite)
vm.overcommit_memory = 1
net.core.somaxconn = 4096
net.ipv4.tcp_max_syn_backlog = 4096
net.ipv4.ip_local_port_range = 10240 65535
fs.inotify.max_user_watches = 524288
fs.file-max = 1048576
EOF
sysctl --system >/dev/null 2>&1 || true

# ---- cập nhật bảo mật tự động (không tự khởi động lại) -------------------------------------------------------------
cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
cat >/etc/apt/apt.conf.d/51allingo-unattended <<'EOF'
Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
EOF

# ---- keepalive -----------------------------------------------------------------------------------------------------
cat >/usr/local/bin/allingo-keepalive <<'EOF'
#!/bin/sh
# Giữ distro WSL sống (ADR-0057): tác vụ Allingo-WSL-Keepalive chạy `wsl.exe -d <distro> -u root --exec /usr/local/bin/allingo-keepalive`.
# Còn tiến trình này (con của init WSL, có wsl.exe gắn vào) thì WSL không coi distro là rảnh – dịch vụ systemd thì không giữ được.
# Nhịp tim mỗi 30 s: /run/allingo-keepalive.heartbeat (giây epoch) – watchdog coi > 180 s là chết. Một bản duy nhất (flock).
HB=/run/allingo-keepalive.heartbeat
exec 9>/run/allingo-keepalive.lock
if ! flock -n 9; then
  echo "allingo-keepalive: đã có một bản đang chạy" >&2
  exit 0
fi
echo $$ >/run/allingo-keepalive.pid
trap 'rm -f /run/allingo-keepalive.pid; exit 0' TERM INT HUP
while :; do
  date +%s >"$HB"
  sleep 30 &
  wait $!
done
EOF
chmod 0755 /usr/local/bin/allingo-keepalive

log "Docker: $(docker --version 2>/dev/null || echo chưa có) · $(docker compose version 2>/dev/null || echo 'compose chưa có')"
if [ "$restart_required" = 1 ] || [ ! -d /run/systemd/system ]; then
  echo "RESTART_REQUIRED"
fi
log "Xong"
