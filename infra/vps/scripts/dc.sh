#!/usr/bin/env bash
# docker compose của VPS với đúng dự án, tệp env và tag đang chạy:
#   scripts/dc.sh ps
#   scripts/dc.sh logs -f --tail 200 api worker
#   scripts/dc.sh exec postgres psql -U allingo_admin allingo
#   IMAGE_TAG=1.0.1 scripts/dc.sh pull
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"
dc "$@"
