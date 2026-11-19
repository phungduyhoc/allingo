# Công cụ biên dịch bộ cài Windows (ADR-0053): makensis 3.11 (stub amd64-unicode) + ImageMagick (tạo .ico từ icon PWA).
# Dùng trong infra/windows/build.sh: docker build -t allingo-nsis:3.11 infra/windows/installer
FROM debian:trixie-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends nsis imagemagick \
    && rm -rf /var/lib/apt/lists/* \
    && makensis -VERSION
