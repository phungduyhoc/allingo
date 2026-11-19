# syntax=docker/dockerfile:1.7
# hadolint global ignore=DL3018
# =============================================================================
# Rootfs distro WSL2 "Allingo" cho bộ cài dùng thử Windows (ADR-0053). Không chạy như container: build.sh
# `docker export` image này thành rootfs.tar.gz để `wsl --import`. Biến ENV/CMD của image KHÔNG có tác dụng trong WSL –
# cấu hình chạy nằm ở /etc/allingo/allingo.env, khởi động bằng /opt/allingo/bin/allingo run.
#
# Build context = dist/windows/work/stage (build.sh chuẩn bị): allingo.dump (pg_dump -Fc dữ liệu demo), storage/ (media
# demo, driver fs), files/ (bản sao infra/windows/rootfs/files).
# =============================================================================
ARG API_IMAGE=allingo-api:win-demo
ARG NODE_VERSION=22.23.4
ARG MAILPIT_VERSION=v1.33.1

FROM ${API_IMAGE} AS api
FROM axllent/mailpit:${MAILPIT_VERSION} AS mailpit

FROM node:${NODE_VERSION}-alpine
ARG ALLINGO_VERSION=dev
# PostgreSQL 18 (gói pgvector của Alpine 3.24 dựng cho PG18), Valkey (Redis tương thích – BullMQ), ffmpeg (media/TTS mock),
# su-exec (chạy dịch vụ bằng user thường), tzdata (Asia/Ho_Chi_Minh). Gỡ npm/corepack/yarn – runtime chỉ cần `node`.
RUN apk upgrade --no-cache \
    && apk add --no-cache postgresql18 postgresql18-client postgresql18-contrib postgresql-pgvector \
       valkey valkey-cli ffmpeg su-exec tzdata libc6-compat \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
       /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg \
    && cp /usr/share/zoneinfo/Asia/Ho_Chi_Minh /etc/localtime && echo Asia/Ho_Chi_Minh > /etc/timezone \
    # user `node` (uid 1000) của image gốc → `allingo` (uid 1000): tệp copy từ image api/web đã thuộc uid 1000
    && deluser --remove-home node \
    && addgroup -g 1000 allingo && adduser -D -u 1000 -G allingo -s /bin/sh -h /home/allingo allingo

COPY --from=api --chown=1000:1000 /app /opt/allingo/api
# Web standalone (build.sh dựng từ stage deps của apps/web/Dockerfile): server.js + node_modules đã trace + static + public
COPY --chown=1000:1000 web/ /opt/allingo/web/
COPY --from=mailpit /mailpit /opt/allingo/bin/mailpit
COPY files/ /

# Dữ liệu demo → cụm PG18 riêng (/var/lib/allingo/pg, cổng 55432, chỉ 127.0.0.1). Mật khẩu `allingo` như máy dev – Postgres
# không mở ra ngoài máy; vai trò allingo_app như infra/docker/init/postgres/01-roles.sql để GRANT trong dump khôi phục được.
COPY allingo.dump /tmp/allingo.dump
RUN set -eux; \
    install -d -o postgres -g postgres -m 0700 /var/lib/allingo/pg; \
    install -d -o postgres -g postgres /run/postgresql; \
    printf 'allingo\n' > /tmp/pw && chown postgres /tmp/pw; \
    su-exec postgres initdb -D /var/lib/allingo/pg -U allingo --pwfile=/tmp/pw --auth-local=trust --auth-host=scram-sha-256 \
      --encoding=UTF8 --locale=C.UTF-8; \
    rm -f /tmp/pw; \
    cat /etc/allingo/postgresql.allingo.conf >> /var/lib/allingo/pg/postgresql.conf; \
    su-exec postgres pg_ctl -D /var/lib/allingo/pg -o "-c listen_addresses='' -c port=55432" -w -t 60 start; \
    psql -h /run/postgresql -p 55432 -U allingo -d postgres -v ON_ERROR_STOP=1 \
      -c "CREATE ROLE allingo_app LOGIN PASSWORD 'allingo_app' NOSUPERUSER NOBYPASSRLS" \
      -c "CREATE DATABASE allingo OWNER allingo"; \
    pg_restore -h /run/postgresql -p 55432 -U allingo -d allingo --exit-on-error /tmp/allingo.dump; \
    psql -h /run/postgresql -p 55432 -U allingo -d allingo -At -c "select 'users=' || count(*) from iam.users"; \
    psql -h /run/postgresql -p 55432 -U allingo -d allingo -c "VACUUM (ANALYZE)" -q; \
    su-exec postgres pg_ctl -D /var/lib/allingo/pg -m fast -w stop; \
    rm -f /tmp/allingo.dump

COPY --chown=1000:1000 storage/ /var/lib/allingo/storage/
RUN set -eux; \
    install -d -o 1000 -g 1000 /var/lib/allingo/mailpit /var/log/allingo /run/allingo; \
    chmod 0755 /opt/allingo/bin/allingo /opt/allingo/bin/mailpit; \
    echo "$ALLINGO_VERSION" > /etc/allingo/version; \
    rm -rf /var/cache/apk/* /root/.npm /tmp/* /usr/share/man /usr/share/doc; \
    /opt/allingo/bin/allingo selftest
