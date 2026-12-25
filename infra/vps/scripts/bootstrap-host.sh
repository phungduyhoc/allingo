#!/usr/bin/env bash
# =============================================================================
# Chuẩn bị VPS Ubuntu 24.04 mới (Contabo) – chạy bằng root, idempotent (chạy lại an toàn):
#   curl -fsSLO <raw url>/infra/vps/scripts/bootstrap-host.sh   (hoặc scp từ máy mình)
#   sudo bash bootstrap-host.sh --ssh-key "ssh-ed25519 AAAA… ban@may"   [--user deploy] [--swap 4G] [--keep-password-login]
# Làm: cập nhật gói, Docker Engine + compose plugin (kho apt chính thức của Docker), ufw (22/80/443), fail2ban (sshd),
# unattended-upgrades (vá bảo mật tự động, không tự khởi động lại), swap, sysctl cơ bản, giờ hệ thống, người dùng `deploy`
# thuộc nhóm docker, SSH chỉ dùng khoá + cấm root đăng nhập (sau khi đã chép khoá cho `deploy`), thư mục /opt/allingo.
# LƯU Ý: cổng Docker publish (80/443 của Caddy) đi qua iptables của Docker, KHÔNG qua ufw – compose chỉ publish 80/443.
# =============================================================================
set -euo pipefail

user=deploy swap=4G ssh_key="" keep_pw=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --user) user="${2:?}"; shift 2 ;;
    --swap) swap="${2:?}"; shift 2 ;;
    --ssh-key) ssh_key="${2:?}"; shift 2 ;;
    --keep-password-login) keep_pw=1; shift ;;
    -h | --help) sed -n '2,11p' "$0"; exit 0 ;;
    *) echo "Tham số lạ: $1" >&2; exit 1 ;;
  esac
done
log() { printf '\n==== %s\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Chạy bằng root (sudo)" >&2; exit 1; }
# shellcheck source=/dev/null
. /etc/os-release
[ "${ID:-}" = ubuntu ] || echo "CẢNH BÁO: script viết cho Ubuntu 24.04 (đang là ${PRETTY_NAME:-?})" >&2
export DEBIAN_FRONTEND=noninteractive

log "Gói hệ thống"
apt-get update -q
apt-get -y -q upgrade
apt-get install -y -q ca-certificates curl gnupg ufw fail2ban unattended-upgrades apt-listchanges jq rsync \
  openssl perl coreutils util-linux cron

log "Docker Engine + compose plugin (download.docker.com)"
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME:-$VERSION_CODENAME} stable" \
    >/etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
# Xoay vòng log mặc định cho container không khai báo logging + live-restore (dockerd khởi động lại không dừng container)
if [ ! -f /etc/docker/daemon.json ]; then
  cat >/etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "20m", "max-file": "5" },
  "live-restore": true
}
JSON
  systemctl restart docker
fi
systemctl enable --now docker

log "Người dùng $user"
if ! id "$user" >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" "$user"
fi
usermod -aG docker "$user"
install -d -m 0700 -o "$user" -g "$user" "/home/$user/.ssh"
if [ -n "$ssh_key" ]; then
  touch "/home/$user/.ssh/authorized_keys"
  grep -qxF "$ssh_key" "/home/$user/.ssh/authorized_keys" || printf '%s\n' "$ssh_key" >>"/home/$user/.ssh/authorized_keys"
fi
# Chưa truyền --ssh-key: lấy khoá root đang dùng (Contabo cho chọn khoá khi tạo VPS)
if [ ! -s "/home/$user/.ssh/authorized_keys" ] && [ -s /root/.ssh/authorized_keys ]; then
  cp /root/.ssh/authorized_keys "/home/$user/.ssh/authorized_keys"
fi
[ -f "/home/$user/.ssh/authorized_keys" ] && chmod 600 "/home/$user/.ssh/authorized_keys" && chown "$user:$user" "/home/$user/.ssh/authorized_keys"
# Nhóm docker vốn tương đương root (điều khiển dockerd) → sudo không mật khẩu không mở thêm quyền thực chất, nhưng cần để cài
# systemd timer/cập nhật gói sau khi đã cấm root đăng nhập. Giữ khoá SSH của `deploy` cẩn thận như mật khẩu root.
usermod -aG sudo "$user"
cat >/etc/sudoers.d/90-allingo-deploy <<EOF
$user ALL=(ALL) NOPASSWD:ALL
EOF
chmod 440 /etc/sudoers.d/90-allingo-deploy
visudo -cf /etc/sudoers.d/90-allingo-deploy >/dev/null
install -d -m 0750 -o "$user" -g "$user" /opt/allingo

log "SSH: chỉ khoá, cấm root"
if [ -s "/home/$user/.ssh/authorized_keys" ] && [ "$keep_pw" = 0 ]; then
  cat >/etc/ssh/sshd_config.d/90-allingo-hardening.conf <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
MaxAuthTries 4
LoginGraceTime 30
X11Forwarding no
EOF
  sshd -t
  systemctl reload ssh || systemctl reload sshd
else
  echo "CẢNH BÁO: $user chưa có khoá SSH (hoặc --keep-password-login) → CHƯA tắt đăng nhập mật khẩu/root. Chạy lại với --ssh-key." >&2
fi

log "Tường lửa ufw (22, 80, 443)"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow 22/tcp >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ufw status verbose | head -n 12

log "fail2ban (sshd)"
cat >/etc/fail2ban/jail.d/allingo-sshd.local <<'EOF'
[sshd]
enabled = true
backend = systemd
maxretry = 5
findtime = 10m
bantime = 1h
EOF
systemctl enable --now fail2ban
systemctl restart fail2ban

log "Cập nhật bảo mật tự động"
cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
# Không tự khởi động lại máy (một VPS = một điểm lỗi) – chủ dự án khởi động lại khi có /var/run/reboot-required
cat >/etc/apt/apt.conf.d/51allingo-unattended <<'EOF'
Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
EOF
systemctl enable --now unattended-upgrades

log "Swap $swap"
if ! swapon --show=NAME --noheadings | grep -q '/swapfile'; then
  [ -f /swapfile ] || { fallocate -l "$swap" /swapfile || dd if=/dev/zero of=/swapfile bs=1M count="$(( ${swap%G} * 1024 ))"; }
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi

log "sysctl"
cat >/etc/sysctl.d/90-allingo.conf <<'EOF'
# Ưu tiên RAM, chỉ dùng swap khi gần hết bộ nhớ
vm.swappiness = 10
# Valkey khuyến nghị (fork khi ghi RDB/AOF rewrite)
vm.overcommit_memory = 1
net.core.somaxconn = 4096
net.ipv4.tcp_max_syn_backlog = 4096
net.ipv4.ip_local_port_range = 10240 65535
fs.inotify.max_user_watches = 524288
fs.file-max = 1048576
EOF
sysctl --system >/dev/null

log "Giờ hệ thống (UTC; ứng dụng tự dùng Asia/Ho_Chi_Minh) + đồng bộ NTP"
timedatectl set-timezone UTC
timedatectl set-ntp true || true

log "Xong"
docker --version
docker compose version
echo "Tiếp theo: đăng nhập lại bằng 'ssh $user@<IP>' (khoá SSH) và làm tiếp docs/runbooks/deploy-vps.md §4."
