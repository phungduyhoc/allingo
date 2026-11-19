# Bộ cài dùng thử Allingo cho Windows

Thiết kế và lý do: [ADR-0053](../../docs/adr/0053-windows-trial-installer-wsl.md).

Bộ cài `Allingo-Setup-<phiên bản>.exe` nhập distro WSL2 tên `Allingo` (Alpine). Distro chứa:
- API, worker và web;
- PostgreSQL 18 có pgvector;
- Valkey;
- Mailpit;
- dữ liệu demo đã seed sẵn.

Mọi nhà cung cấp ngoài chạy giả lập, nên không cần mạng và không cần khoá.

## Dựng bộ cài

Yêu cầu: Linux hoặc WSL có Docker (BuildKit) và pnpm, repo đã chạy `pnpm i`. Docker cần mạng ở lần đầu để tải image nền.

```bash
bash infra/windows/build.sh                  # → dist/windows/Allingo-Setup-0.9.0-beta.exe (+ .sha256)
```

Thời gian lần đầu khoảng 20–30 phút.

Các biến tuỳ chọn:
- `VERSION=…`: đổi phiên bản.
- `SKIP_IMAGES=1`: dùng lại image `allingo-api/web:win-demo`.
- `SKIP_SEED=1`: dùng lại dump và media có sẵn.
- `SKIP_ROOTFS=1`: chỉ biên dịch lại NSIS.

Các bước script chạy:
1. `docker build` image `apps/api/Dockerfile`.
   - Web lấy stage `deps` của `apps/web/Dockerfile`, còn `next build` chạy bằng `docker run`. Lý do: trên máy WSL2 dev, `next build` trong bước RUN của BuildKit chết ngay với "Bus error", trong khi cùng layer và cùng lệnh chạy bằng `docker run` thì đạt.
   - Bản web được nhúng URL API `http://localhost:4100/v1`.
   - Kết quả nằm ở `dist/windows/work/web`.
2. Dựng Postgres 16 và Valkey tạm, chạy `pnpm db:migrate`, `pnpm db:seed --set core,demo`, `pnpm --filter @allingo/api seed:media` (driver `fs`), rồi `pg_dump`.
3. `docker build` `rootfs/Dockerfile`. Bước này khôi phục dump vào PG18 và chạy `allingo selftest`. Sau đó `docker export | gzip` ra `dist/windows/work/rootfs.tar.gz`.
4. Biên dịch `installer/launcher.nsi` (`Allingo.exe`) và `installer/setup.nsi` bằng makensis 3.11 trong container Debian (`installer/Dockerfile`). Icon lấy từ `apps/web/public/icons/icon-512.png`.

## Cài và dùng (người dùng)

Yêu cầu máy:
- Windows 10 2004+ hoặc Windows 11, 64-bit;
- ảo hoá đã bật trong BIOS;
- WSL2;
- khoảng 4 GB ổ trống.

Nếu máy chưa có WSL2, bộ cài sẽ đề nghị bật. Việc này cần quyền admin và một lần khởi động lại máy.

Bộ cài chưa ký số, nên SmartScreen sẽ cảnh báo. Bấm **Thêm thông tin → Vẫn chạy**.

| Mục | Giá trị |
| --- | --- |
| Ứng dụng | Biểu tượng **Allingo** (mở http://localhost:3100 trong cửa sổ ứng dụng Edge) |
| Tài khoản mẫu | `learner_pro@allingo.dev`, `learner_free@allingo.dev`, `teacher@allingo.dev`, `org_admin@allingo.dev`, `admin@allingo.dev` – mật khẩu `Allingo@2026` |
| OTP | luôn `123456`; email hệ thống: **Hộp thư thử nghiệm** (http://localhost:8125) |
| Dừng hẳn | Start Menu › Allingo › **Dừng Allingo** |
| Nhật ký | Start Menu › Allingo › **Nhật ký Allingo** (`\\wsl.localhost\Allingo\var\log\allingo`) |
| AI/Speech thật | Start Menu › Allingo › **Cấu hình (allingo.env)**: điền khoá theo hướng dẫn trong tệp rồi Dừng và mở lại |
| Âm thanh thật | Mặc định TTS là mock (MP3 im lặng). Điền `SPEECH_PROVIDER=azure` + `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION` (gói Free F0) rồi Dừng và mở lại: phát âm từ, đọc câu hỏi, chấm Speaking dùng Azure. Audio đề có sẵn: Start Menu › Allingo › **Tạo lại âm thanh đề (Azure)** (`Allingo.exe /media` → `allingo media` → `node dist/seed-media.js --force`; F0 20 lượt/phút ≈ 15–25 phút, chạy lại thì làm tiếp từ cache) |
| Gỡ | Settings › Apps › Allingo (bản dùng thử) › Uninstall – xoá distro và toàn bộ dữ liệu dùng thử |

Cài và gỡ im lặng (dùng cho kiểm thử):
- Cài: `cmd /c start "" /wait Allingo-Setup-0.9.0-beta.exe /S /D=E:\Allingo`. `/D` phải là tham số cuối, không đặt trong dấu nháy. Lúc kiểm thử, gọi qua `Start-Process -ArgumentList` của PowerShell 5.1 thì cửa sổ cài đặt vẫn hiện lên.
- Gỡ: `cmd /c start "" /wait "<thư mục>\Uninstall.exe" /S`.

Số đo khi cài trên máy dev (Windows 11, WSL 2.7, cài lên ổ USB HDD):
- cài mất 16–19 giây;
- mở lần đầu 9 giây;
- `/stop` mất 4 giây;
- mở lại 9 giây và dữ liệu vẫn còn;
- distro chiếm khoảng 1,3 GB (vhdx), RAM khi chạy khoảng 670 MB.

## Bên trong distro

| Thành phần | Vị trí / cổng |
| --- | --- |
| Lệnh điều khiển | `/opt/allingo/bin/allingo run | wait | status | stop | media | selftest` (chạy bằng root) |
| Cấu hình | `/etc/allingo/allingo.env` → `/var/lib/allingo/secrets.env` (sinh lần đầu) → `<thư mục cài>\allingo.env` |
| Web / API / Mailpit | 3100 / 4100 / 8125 (Windows truy cập qua `localhost`) |
| Postgres / Valkey / SMTP | 55432 / 56379 / 1125, chỉ `127.0.0.1`; dữ liệu `/var/lib/allingo/pg` |
| Media (driver fs) | `/var/lib/allingo/storage` |
| Log | `/var/log/allingo/{allingo,api,worker,web,postgres,valkey,mailpit,migrate}.log` (> 20 MB thì xoay) |

Gỡ lỗi từ PowerShell:
- `wsl -d Allingo -u root -- /opt/allingo/bin/allingo status`
- `wsl -d Allingo -u root -- tail -n 100 /var/log/allingo/api.log`

## Sự cố khi build

- **`next build` báo `Bus error (core dumped)` ngay sau dòng `▲ Next.js …`**
  - Nguyên nhân: binary SWC musl trong cache pnpm store của BuildKit bị cắt cụt (gặp 18/11/2026: `next-swc.linux-x64-musl.node` đúng 60 MiB thay vì khoảng 100 MB). Node nạp tệp này thì bị `SIGBUS`.
  - Cách sửa:
    1. Xoá cache mount: `docker builder prune -f --filter type=exec.cachemount`.
    2. Dựng lại tầng deps: `docker build --no-cache-filter deps -f apps/web/Dockerfile …`.
- **Postgres tạm không lên**: cổng 55439 hoặc 56389 đang bị chiếm. Đổi `SEED_PG_PORT`/`SEED_REDIS_PORT` trong `build.sh`.

## Giới hạn

- Không kèm CMS Payload, Meilisearch và voice realtime.
- Không có đăng nhập Google/Apple/Facebook.
- Không có cập nhật tự động. Cài đè sẽ đưa dữ liệu về dữ liệu mẫu, nhưng giữ `allingo.env`.
- Chỉ dùng để thử: chế độ `APP_ENV=development`, mật khẩu Postgres cố định, không dùng cho môi trường thật.
