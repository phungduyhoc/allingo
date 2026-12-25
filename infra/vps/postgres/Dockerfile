# syntax=docker/dockerfile:1.7
# =============================================================================
# PostgreSQL 16 + pgvector + wal-g cho VPS một máy (ADR-0056). Build trên VPS (first-run.sh) hoặc CI:
#   docker build -t allingo-postgres:16-walg infra/vps/postgres
# - Ảnh gốc pgvector/pgvector (Debian bookworm, có sẵn citext/pg_trgm/pg_stat_statements trong contrib).
# - wal-g bản phát hành chính thức (build Ubuntu 22.04, glibc 2.35 ≤ 2.36 của bookworm), kiểm SHA-256 khi tải.
# - Cấu hình nằm ở /etc/postgresql/postgresql.conf (compose chạy `postgres -c config_file=…`); script trợ giúp
#   (archive_command, dump kèm đếm dòng) mount từ infra/vps/postgres/bin → /opt/allingo/bin để sửa không cần build lại.
# Nâng wal-g: đổi WALG_VERSION + WALG_SHA256 (tệp .sha256 trên trang release).
# =============================================================================
ARG PG_IMAGE=pgvector/pgvector:0.8.1-pg16-bookworm

FROM ${PG_IMAGE}
ARG WALG_VERSION=v3.0.10
ARG WALG_ASSET=wal-g-pg-22.04-amd64
ADD --checksum=sha256:5dac31ca337fda10a0e22cf722ee751cd64d4b972fb99fe3cedac1f73f5a2fa4 \
    https://github.com/wal-g/wal-g/releases/download/${WALG_VERSION}/${WALG_ASSET}.tar.gz /tmp/wal-g.tar.gz
RUN tar -xzf /tmp/wal-g.tar.gz -C /tmp \
    && install -m 0755 "/tmp/${WALG_ASSET}" /usr/local/bin/wal-g \
    && rm -f /tmp/wal-g.tar.gz "/tmp/${WALG_ASSET}" \
    && wal-g --version \
    && mkdir -p /opt/allingo/bin /backups && chown postgres:postgres /backups
COPY postgresql.conf /etc/postgresql/postgresql.conf
