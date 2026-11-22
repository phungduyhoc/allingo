#!/usr/bin/env bash
# Sinh tệp bí mật/cấu hình cho profile observability vào state/obs (chmod 600, không commit):
#   metrics_token (Prometheus → api/worker), garage_metrics_token, smtp_password + alertmanager.yml (email qua Gmail SMTP)
# deploy.sh gọi khi OBSERVABILITY=1.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

obs="$STATE_DIR/obs"
install -d -m 0750 "$obs"
umask 077
token="$(env_get "$ENV_DIR/api.env" METRICS_TOKEN)"
[ -n "$token" ] || token="$(env_get "$ENV_DIR/api.env" INTERNAL_API_TOKEN)"
printf '%s' "$token" >"$obs/metrics_token"
printf '%s' "$(env_get "$ENV_DIR/garage.env" GARAGE_METRICS_TOKEN)" >"$obs/garage_metrics_token"
printf '%s' "$(env_get "$ENV_DIR/backup.env" ALERT_SMTP_PASS)" >"$obs/smtp_password"

to="$(env_get "$ENV_DIR/backup.env" ALERT_EMAIL_TO)"
from="$(env_get "$ENV_DIR/backup.env" ALERT_EMAIL_FROM "$to")"
user="$(env_get "$ENV_DIR/backup.env" ALERT_SMTP_USER)"
url="$(env_get "$ENV_DIR/backup.env" ALERT_SMTP_URL smtp://smtp.gmail.com:587)"
hostport="${url#*://}"
sed -e "s|__SMTP_SMARTHOST__|$hostport|" -e "s|__SMTP_FROM__|$from|" -e "s|__SMTP_USER__|$user|" -e "s|__ALERT_TO__|$to|" \
  "$KIT_DIR/observability/alertmanager.vps.yml.tmpl" >"$obs/alertmanager.yml"
# Container Prometheus/Alertmanager chạy uid khác → cho đọc (thư mục 0750 thuộc deploy, tệp 0644 trong thư mục đó)
chmod 0755 "$obs"
chmod 0644 "$obs"/*
log "Đã sinh $obs (alertmanager → $to)"
