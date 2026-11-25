# Allingo – bộ triển khai Windows Server 2022

Bộ này cài và chạy toàn bộ Allingo (database, API, web/PWA, CMS, lưu trữ tệp, sao lưu) trên **một máy Windows Server 2022**.
Phần Linux chạy trong **WSL2** (distro `Allingo`), cửa vào HTTPS là **Caddy cho Windows**, Cloudflare đứng trước.
Hướng dẫn đầy đủ (từng bước, xử lý sự cố): `kit\docs\runbooks\deploy-windows-server.md`.

## Cần chuẩn bị

- Máy Windows Server 2022 (bản 20348, đã chạy Windows Update), bật ảo hoá trong BIOS, RAM ≥ 16 GB (tối thiểu 8), ổ dữ liệu
  (vd `D:`) còn ≥ 100 GB, có Internet, cổng 80/443 từ Internet vào được máy (router/NAT).
- Tài khoản Windows **Administrator** dùng để vận hành (mật khẩu được hỏi một lần cho tác vụ chạy nền – không lưu ra tệp).
- Tên miền đã trỏ nameserver về Cloudflare; Gmail + App Password; khoá Claude (Anthropic); khoá + vùng Azure Speech;
  (khuyến nghị) bucket Backblaze B2 hoặc Cloudflare R2 cho sao lưu.

## Ba bước

Mở **PowerShell bằng "Run as administrator"**, vào thư mục đã giải nén (nhấp phải tệp zip → *Properties* → *Unblock* trước khi
giải nén, hoặc dùng `-ExecutionPolicy Bypass` như dưới):

```powershell
cd D:\Allingo-Deploy-1.0.0\scripts

# 1. Kiểm tra rồi cài hệ thống nền (WSL2, Ubuntu 24.04, Docker, Caddy, tường lửa, tác vụ chạy nền). Có thể yêu cầu khởi động lại –
#    sau khi đăng nhập lại script tự chạy tiếp.
powershell -NoProfile -ExecutionPolicy Bypass -File .\Install-AllingoPrereqs.ps1 -CheckOnly
powershell -NoProfile -ExecutionPolicy Bypass -File .\Install-AllingoPrereqs.ps1 -InstallRoot D:\Allingo

# 2. Deploy lần đầu – hỏi tên miền, email, Gmail, khoá (nhập ẩn). In bản ghi DNS cần tạo trên Cloudflare ở cuối.
powershell -NoProfile -ExecutionPolicy Bypass -File .\Deploy-AllingoFirst.ps1 -InstallRoot D:\Allingo

# 3. Các bản sau: tải Allingo-Deploy-x.y.z.zip (GitHub Releases) rồi
powershell -NoProfile -ExecutionPolicy Bypass -File .\Update-Allingo.ps1 -Kit D:\Downloads\Allingo-Deploy-1.0.1.zip -InstallRoot D:\Allingo
#    (hoặc -Version v1.0.1 để script tự tải; -DryRun để xem trước)
```

Nếu GitHub Actions chưa đẩy image lên GHCR: thêm `-ImageSource build` cho bước 2 (build trên máy, 15–25 phút, cần ~6 GB RAM trống).

## Sau khi deploy

1. **Cloudflare**: tạo 5 bản ghi `A` (`@`, `app`, `api`, `cms`, `s3`) → IP công khai, *Proxied*; SSL/TLS **Full (strict)**;
   **Always Use HTTPS = TẮT** (bắt buộc để Caddy lấy chứng chỉ); WebSockets bật.
2. **Chép `D:\Allingo\secrets-backup\` ra ngoài máy chủ** (USB mã hoá / trình quản lý mật khẩu) – thiếu nó không giải mã được
   bản sao lưu.
3. Tạo tài khoản quản trị (runbook §7), mở `https://cms.<miền>/admin` tạo người dùng CMS đầu tiên.

## Việc hằng ngày

| Việc | Lệnh (trong `D:\Allingo\scripts`) |
| --- | --- |
| Xem trạng thái | `.\Get-AllingoStatus.ps1` |
| Sao lưu ngay | `.\Backup-Allingo.ps1` (tự động 02:30 mỗi đêm) |
| Quay về bản trước | `.\Rollback-Allingo.ps1` |
| Đăng APK Android | `.\Publish-AllingoApk.ps1 -Apk <tệp.apk> -Version 1.0.0 -ReleaseNotes '…'` |
| Kiểm tra/sửa ngay (watchdog) | `.\Invoke-AllingoWatchdog.ps1` (tự chạy mỗi 5 phút) |

Log: `D:\Allingo\logs\`. Sự cố WSL (tự tắt): watchdog bật lại trong ≤ 5 phút, ghi Event Log nguồn **Allingo** và gửi email.

## Nội dung bộ

- `scripts\` – script PowerShell (UTF-8 có BOM) + `AllingoCommon.psm1` + `config.example.psd1` (mẫu `-ConfigFile`).
- `kit\` – chép vào WSL `/opt/allingo`: `infra\vps` (compose, Garage, Postgres, sao lưu, script Linux), `infra\windows-server`
  (override compose, `Caddyfile.windows`, script Linux riêng cho Windows), tài liệu.
- `release.json` – phiên bản, tag git, image (+ digest), phiên bản WSL/Ubuntu/Caddy/Docker ghim kèm SHA-256.
- `CHECKSUMS.sha256` – SHA-256 từng tệp (script tự kiểm trước khi dùng).
