# ADR-0053: Bộ cài dùng thử trên Windows – distro WSL2 Alpine đóng gói bằng NSIS

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-18
- **Nguồn:** Yêu cầu chủ dự án "tạo bản setup app trên Windows để cài và dùng thử"; ADR-0025 (lưu trữ driver `fs`, TTS mock),
  ADR-0023 (staging/production trên Azure – chưa duyệt)

## Context
- Allingo là ứng dụng web nhiều tiến trình: web Next.js, API + worker NestJS, PostgreSQL + pgvector, Redis/Valkey. Không có
  staging công khai (ADR-0023 chờ duyệt), nên muốn dùng thử phải dựng cả stack trên máy.
- Yêu cầu: người không làm kỹ thuật cài bằng một tệp `.exe`, mở bằng biểu tượng. Không bắt cài Docker Desktop (nặng, có điều kiện
  giấy phép), Node, Postgres.
- Repo đã có các chế độ giả lập cho mọi nhà cung cấp ngoài: AI, Speech, thanh toán, hoá đơn, Calendar, OTP. Lưu trữ có driver
  `fs`. Tìm kiếm tự dùng PostgreSQL khi không có Meilisearch. Worker tự tạo partition khi khởi động.
- Windows 10 2004+ và Windows 11 có sẵn WSL2: `wsl --import` nhận rootfs dạng `.tar.gz`. Mọi distro WSL2 dùng chung một VM và một
  mạng. Windows truy cập dịch vụ trong distro qua `localhost` nhờ localhost forwarding.

## Decision
1. **Distro WSL2 riêng tên `Allingo`**, dựng từ `node:22.23.4-alpine` (`infra/windows/rootfs/Dockerfile`):
   - Phần nền: PostgreSQL 18 + pgvector 0.8.1 (gói Alpine 3.24), Valkey 9, ffmpeg, Mailpit 1.33 (hộp thư thử).
   - Phần ứng dụng: API + worker lấy nguyên từ image `apps/api/Dockerfile`.
   - Web standalone build từ stage `deps` của `apps/web/Dockerfile`, có URL của bản cài, nhưng `next build` chạy bằng
     `docker run`. Lý do: trên máy WSL2 dev, `next build` trong RUN của BuildKit chết "Bus error", còn cùng layer chạy bằng
     `docker run` thì đạt.
   - `build.sh` dùng `docker export` để xuất rootfs. Image chỉ là công cụ dựng, không chạy như container.
2. **Dữ liệu demo dựng sẵn lúc build** để mở lần đầu nhanh và không cần toolchain:
   - Chạy migrate + `db:seed --set core,demo` + `seed:media` (driver `fs`) trên Postgres 16 tạm, rồi `pg_dump -Fc`.
   - Khôi phục vào PG18 trong rootfs, có tạo vai trò `allingo_app`.
   - Media nằm ở `/var/lib/allingo/storage`.
3. **Cấu hình chạy** (`/etc/allingo/allingo.env`):
   - `APP_ENV=development` + `NODE_ENV=production` + `LOG_FORMAT=json`. Biến `LOG_FORMAT` mới thêm vì `pino-pretty` là
     devDependency.
   - Mọi nhà cung cấp ở chế độ mock. OTP cố định `123456`. Admin không bắt buộc MFA. Email đi qua Mailpit.
   - Không kèm CMS (`CMS_URL=off`), Meilisearch (`SEARCH_PROVIDER=pg`), voice realtime.
   - Secret sinh ngẫu nhiên ở lần chạy đầu (`/var/lib/allingo/secrets.env`).
   - Tệp người dùng `<thư mục cài>\allingo.env` truyền qua `WSLENV=ALLINGO_HOME/p` và được nạp sau cùng, dùng để gắn khoá AI hoặc
     Speech thật. Tệp được chuẩn hoá CRLF/BOM và kiểm cú pháp trước khi nạp.
4. **Cổng riêng** để không trùng stack dev trên cùng VM WSL:
   - Windows truy cập qua localhost: web 3100, API 4100, Mailpit 8125.
   - Chỉ nghe 127.0.0.1: Postgres 55432, Valkey 56379, SMTP 1125.
5. **Tiến trình**: `/opt/allingo/bin/allingo run` (POSIX sh, không systemd).
   - Khởi động theo thứ tự: Postgres → Valkey → Mailpit → `migrate.mjs` (để nâng cấp sau này) → API → worker → web.
   - Giám sát: dịch vụ chết thì chạy lại, tối đa 5 lần. Nhận TERM thì dừng êm.
   - Tiến trình `wsl.exe … run` chạy ẩn và giữ distro sống.
   - Các lệnh phụ: `wait`, `status`, `stop`, `selftest`.
6. **Bộ cài NSIS 3.11** (amd64-unicode, MUI2 tiếng Việt, cài theo người dùng, không cần admin), biên dịch trong container Debian:
   - Kiểm Windows 64-bit, build 19041+ và WSL2. Thiếu WSL thì đề nghị chạy `wsl --install --no-distribution` bằng quyền admin.
   - Thư mục mặc định `%LOCALAPPDATA%\Programs\Allingo`. Nếu C: còn dưới 8 GB thì chọn ổ trống nhiều nhất.
   - Chạy `wsl --import` (vhdx nằm trong thư mục cài), rồi `selftest`.
   - Tạo shortcut, uninstaller (`wsl --unregister`) và mục trong Apps & features.
   - Cài đè thì thay distro sau khi hỏi (dữ liệu thử cũ mất), nhưng giữ `allingo.env`.
7. **Âm thanh thật qua Azure Speech** (chủ dự án chọn, 19/11/2026). Bản cài mặc định dùng TTS mock nên âm thanh im lặng.
   - Người dùng điền khoá Azure (gói Free F0) vào `allingo.env` thì phát âm từ, đọc câu hỏi và chấm Speaking dùng Azure.
   - Audio đề đã sinh lúc đóng gói được sinh lại bằng `allingo media`. Lệnh này gọi `node dist/seed-media.js --force`: script
     `seed:media` được chuyển từ `apps/api/scripts` vào `apps/api/src`, nên có trong image runtime (`start:seed-media`, dùng
     được cho staging).
   - Không chọn Piper/espeak offline: giọng khác bản chính thức, bộ cài nặng thêm, không chấm phát âm được.
8. **Trình mở `Allingo.exe`** (NSIS, không giao diện):
   - Khởi động ẩn bằng `CreateProcessW` + `CREATE_NO_WINDOW`, hiện banner chờ sẵn sàng.
   - Mở cửa sổ ứng dụng Edge `--app=http://localhost:3100`. Không có Edge thì mở trình duyệt mặc định.
   - Tham số `/stop`, `/mail`, `/logs`, `/media`. `/media` mở cửa sổ console để thấy tiến độ sinh lại audio.

## Consequences
- Bộ cài 278 MB (rootfs gzip). Sau khi cài, vhdx khoảng 1,3 GB. RAM khi chạy khoảng 670 MB. Chạy offline.
- Số đo trên máy dev: cài 16–19 giây, mở lần đầu 9 giây, dừng 4 giây.
- Một lệnh `bash infra/windows/build.sh` dựng lại được từ repo. `SKIP_IMAGES`/`SKIP_SEED`/`SKIP_ROOTFS` để lặp nhanh.
- **Chỉ để dùng thử**, không phải kênh triển khai:
  - dữ liệu, mật khẩu và chế độ development không dùng cho production;
  - bộ cài chưa ký số nên SmartScreen sẽ cảnh báo;
  - chưa có cập nhật tự động;
  - cài đè thì đưa dữ liệu về dữ liệu mẫu.
- AI giải thích và chấm bài là nội dung mẫu cho tới khi người dùng điền khoá. Khi điền khoá thì các ngưỡng eval của môi trường
  development được nới (`ALLOW_UNEVALUATED_ACTIVATION`).
- Bản cài dùng PostgreSQL 18 trong khi dev/CI dùng 16. Đây là hướng tương thích (DDL tham chiếu yêu cầu 16+), nhưng CI chưa chạy
  test trên 18.
- Khi thêm phụ thuộc hệ thống (binary, dịch vụ), phải cập nhật cả rootfs Dockerfile và `allingo selftest`.

## Alternatives
- **Docker Desktop + compose**: phải cài Docker Desktop (nặng, có giấy phép thương mại), người dùng thao tác nhiều hơn.
- **Chạy Windows gốc** (Node, Postgres cho Windows, pgvector tự biên dịch, Redis thay thế): mong manh, khó dựng lại.
- **Electron bọc web**: vẫn cần máy chủ API + DB ở đâu đó.
- **Kèm CMS + Meilisearch**: bộ cài lớn gấp đôi; CMS cần Postgres lúc build. Có thể thêm sau nếu cần thử phía biên soạn.
