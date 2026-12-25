# Runbook: triển khai production trên Windows Server 2022 + WSL2 (ADR-0057)

Cho người vận hành không chuyên. Toàn bộ Allingo chạy trên **một máy Windows Server 2022**: phần Linux (Postgres, Valkey,
Meilisearch, Garage S3, API, worker, web, CMS) chạy bằng Docker trong distro WSL2 tên `Allingo`; **Caddy cho Windows** nhận
HTTPS từ Internet (sau Cloudflare) và chuyển vào WSL. Ba script PowerShell làm mọi việc:
`Install-AllingoPrereqs.ps1` → `Deploy-AllingoFirst.ps1` → `Update-Allingo.ps1` (các bản sau).

Ký hiệu: `<miền>` = tên miền gốc (vd `allingo.vn`), `D:\Allingo` = thư mục gốc (`-InstallRoot`), `KIT` = `/opt/allingo/infra/vps`
trong WSL. Mọi lệnh PowerShell chạy trong **PowerShell "Run as administrator"**, thư mục `D:\Allingo\scripts`.

## 1. Chuẩn bị máy chủ

| Hạng mục | Yêu cầu |
| --- | --- |
| Hệ điều hành | Windows Server 2022 (bản 20348) – chạy **Windows Update** tới bản mới nhất trước khi cài |
| CPU | Bật **Intel VT-x / AMD-V** (BIOS/UEFI); máy ảo: bật nested virtualization |
| RAM | ≥ 16 GB (8 GB chạy được với giới hạn bộ nhớ nhỏ hơn) |
| Ổ dữ liệu | ổ riêng (vd `D:`) còn ≥ 100 GB, SSD/NVMe |
| Mạng | Internet ra ngoài; **cổng 80 và 443 từ Internet vào máy** (router/NAT/tường lửa phía trước); IP công khai tĩnh |
| Tài khoản | một tài khoản **Administrator** dùng để vận hành (distro WSL gắn theo tài khoản này – luôn đăng nhập bằng nó) |
| Không cài | IIS (giữ cổng 80/443), Docker Desktop, distro WSL khác có Docker (chung mạng với distro Allingo) |

Chuẩn bị trước các thông tin (giữ trong trình quản lý mật khẩu): tên miền đã chuyển nameserver về Cloudflare (§4), Gmail riêng
cho hệ thống + **App Password** (myaccount.google.com/apppasswords – cần bật xác minh 2 bước), khoá **Claude**
(console.anthropic.com → API keys), khoá + vùng **Azure Speech** (Azure Portal → Speech service → Keys and Endpoint), bucket
**Backblaze B2** hoặc **Cloudflare R2** + khoá truy cập cho sao lưu ([backup-restore-vps.md §2](./backup-restore-vps.md)).

## 2. Cài hệ thống nền – `Install-AllingoPrereqs.ps1`

1. Tải `Allingo-Deploy-<version>.zip` (GitHub → Releases). Nhấp phải → *Properties* → tick **Unblock** → OK, rồi *Extract All*
   (vd `D:\Allingo-Deploy-1.0.0`).
2. Kiểm tra máy (không thay đổi gì):

   ```powershell
   cd D:\Allingo-Deploy-1.0.0\scripts
   powershell -NoProfile -ExecutionPolicy Bypass -File .\Install-AllingoPrereqs.ps1 -CheckOnly -InstallRoot D:\Allingo
   ```

   Bảng cuối phải không có dòng **LỖI**. Hay gặp: cổng 80/443 bị `http.sys` giữ (gỡ IIS / `netsh http show servicestate`), ảo hoá
   tắt, ổ thiếu chỗ, giờ hệ thống lệch (`w32tm /resync`).
3. Cài:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\Install-AllingoPrereqs.ps1 -InstallRoot D:\Allingo
   ```

   - Lần đầu có thể bật tính năng *Microsoft-Windows-Subsystem-Linux* + *VirtualMachinePlatform* và báo **khởi động lại** (mã
     3010). Khởi động lại, đăng nhập lại **đúng tài khoản đó** – script tự chạy tiếp (RunOnce).
   - Script cài/cập nhật WSL bản Store (`wsl --update`; lỗi thì cài MSI ghim phiên bản có kiểm SHA-256), ghi
     `%USERPROFILE%\.wslconfig` (không tắt WSL khi rảnh, RAM theo máy), tải Ubuntu 24.04 (kiểm SHA-256) → distro `Allingo` tại
     `D:\Allingo\wsl`, cài Docker Engine trong distro, tải Caddy cho Windows (kiểm SHA-256) thành service `Allingo-Caddy`, mở
     Windows Firewall 80/443, nguồn Event Log `Allingo`.
   - Script **hỏi mật khẩu tài khoản Windows một lần** để tạo hai tác vụ "chạy cả khi không ai đăng nhập": `Allingo-WSL-Keepalive`
     (giữ WSL chạy) và `Allingo-Watchdog` (mỗi 5 phút). Mật khẩu chỉ giao cho Task Scheduler, không ghi ra tệp. **Đổi mật khẩu
     tài khoản này → chạy lại Install** (tác vụ sẽ hỏng nếu không).
   - Chạy lại bao nhiêu lần cũng được (bước đã xong thì bỏ qua). Log: `D:\Allingo\logs\install-*.log`.

## 3. Deploy lần đầu – `Deploy-AllingoFirst.ps1`

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\Deploy-AllingoFirst.ps1 -InstallRoot D:\Allingo
```

Script hỏi: tên miền gốc, email quản trị, Gmail + App Password, khoá Claude, khoá/vùng Azure Speech, kho sao lưu B2/R2 (tuỳ
chọn nhưng nên có), tài khoản/token GHCR (chỉ khi package private). Bí mật gõ **ẩn** (không hiện, không ghi log). Muốn không phải
gõ: điền `scripts\config.example.psd1` thành tệp riêng và thêm `-ConfigFile D:\cfg\allingo.psd1` – **tệp đó chứa bí mật**, xoá
sau khi dùng.

Script tự làm: kiểm `CHECKSUMS.sha256` → chép bộ vào WSL → sinh secret ngẫu nhiên (`gen-secrets.sh`) + điền env (chmod 600) →
**sao env ra `D:\Allingo\secrets-backup\`** (chỉ Administrators đọc được) → lấy image → `first-run.sh` (DB, migrate, seed, CMS,
âm thanh mẫu, chỉ mục; `ops:check` chặn nếu cấu hình nhà cung cấp sai) → timer sao lưu 02:30 + healthwatch 15 phút → cấu hình +
bật Caddy cho Windows → kiểm khói (qua IP WSL và qua Caddy) → in **bản ghi DNS** cần tạo.

Nguồn image (`-ImageSource`):

| Giá trị | Khi nào | Ghi chú |
| --- | --- | --- |
| `ghcr` (mặc định) | GitHub Actions đã chạy cho tag (workflow *Release Windows Server kit*) | pull api/cms/tools; web pull nếu image `-vps` được build cho đúng `<miền>` (repo variable `VPS_DOMAIN`), không thì **build web trên máy** (8–12 phút) |
| `build` | CI chưa chạy / chưa push | clone đúng tag (kiểm commit trong `release.json`) và build cả 4 image: 15–25 phút, cần ~6 GB RAM trống |
| `archive` | không có Internet / chạy thử | `-ImageArchive D:\images.tar` (từ `docker save`) |
| `local` | image đã có sẵn trong WSL | chỉ kiểm |

Lỗi giữa chừng: đọc dòng **LỖI** + log `D:\Allingo\logs\deploy-first-*.log`, sửa, chạy lại với `-Force` (và `-FirstRunFrom
<bước>` để tiếp từ một bước của first-run: `infra garage migrate roles seed app seed-media reindex`).

**Chép `D:\Allingo\secrets-backup\` ra ngoài máy chủ ngay** (USB mã hoá BitLocker To Go / trình quản lý mật khẩu). Thiếu nó
(`RESTIC_PASSWORD`, `WALG_LIBSODIUM_KEY`) thì bản sao lưu không giải mã được.

## 4. Cloudflare (DNS, SSL)

1. cloudflare.com → *Add a site* → gói Free → đổi nameserver ở nhà đăng ký tên miền.
2. **DNS → Records**: 5 bản ghi `A` → IP công khai (script in sẵn), đều **Proxied**: `@`, `app`, `api`, `cms`, `s3`.
3. **SSL/TLS → Overview: Full (strict)**. **Edge Certificates: Always Use HTTPS = TẮT** (bắt buộc – Caddy lấy chứng chỉ Let's
   Encrypt qua HTTP cổng 80 và tự chuyển http→https), HSTS của Cloudflare tắt (ứng dụng đã gửi HSTS), Minimum TLS 1.2.
4. **Network**: WebSockets bật. **Caching → Cache Rules**: *URI Query String contains `X-Amz-Signature`* → *Bypass cache*.
5. Kiểm: mở `https://app.<miền>/vi`, `https://api.<miền>/v1/health/ready`. Lỗi 526 = Caddy chưa có chứng chỉ (DNS chưa trỏ, Always
   Use HTTPS đang bật, cổng 80 chưa vào được máy) – xem `D:\Allingo\logs\caddy.log` (tìm `acme`), chờ 1–2 phút.

## 5. Gmail, AI, Azure

Như [deploy-vps.md §5–6](./deploy-vps.md): From luôn là chính địa chỉ Gmail; giới hạn ~500 người nhận/ngày. Đổi khoá sau này: sửa
`KIT/env/api.env` (xem §11 cách mở shell WSL) rồi `scripts/dc.sh up -d api worker`.

## 6. Tải ứng dụng (PWA + APK Android)

- Windows/macOS/iOS/Android: PWA cài từ trang `https://app.<miền>/<ngôn ngữ>/download` (web).
- APK Android (từ EAS build – [mobile-release.md](./mobile-release.md)):

  ```powershell
  .\Publish-AllingoApk.ps1 -Apk D:\build\allingo-1.0.0.apk -Version 1.0.0 -ReleaseNotes 'Bản đầu tiên'
  ```

  Tệp nằm ở `D:\Allingo\downloads\allingo-1.0.0.apk` → `https://app.<miền>/downloads/allingo-1.0.0.apk`, kèm
  `https://app.<miền>/downloads/manifest.json` (`android.version/file/url/size/sha256/published_at/notes`, không cache) mà trang
  *Tải ứng dụng* đọc. Giữ 3 bản mới nhất (`-Keep`).

## 7. Tài khoản quản trị

Đăng ký trên `https://app.<miền>` (xác minh email), rồi cấp quyền – mở shell WSL (§11):

```bash
cd /opt/allingo/infra/vps
scripts/dc.sh exec postgres psql -U allingo_admin allingo -c \
  "INSERT INTO iam.user_roles (user_id, role_code) SELECT id, 'superadmin' FROM iam.users WHERE email = 'ban@example.com' ON CONFLICT DO NOTHING"
```

Lần đăng nhập admin kế tiếp bắt buộc bật MFA. CMS: `https://cms.<miền>/admin` → tạo người dùng đầu tiên.

## 8. Cập nhật phiên bản – `Update-Allingo.ps1`

```powershell
.\Update-Allingo.ps1 -Version v1.0.1 -DryRun     # xem trước: phiên bản, khoá env mới, kế hoạch
.\Update-Allingo.ps1 -Version v1.0.1             # tải zip từ GitHub Releases (kiểm .sha256 + CHECKSUMS)
.\Update-Allingo.ps1 -Kit D:\Downloads\Allingo-Deploy-1.0.1.zip
```

Trình tự: kiểm bộ + phiên bản mới hơn → **sao lưu trước** (backup.sh khi có B2/R2, không thì pg_dump nhanh) → chép kit (giữ
`env/`, `state/`, `backups/`) → thêm khoá env mới với giá trị mặc định (không ghi đè giá trị cũ; khoá cần điền tay → dừng và báo)
→ lấy image → `deploy.sh <tag>` (ops:check → migrate → api/worker/web/cms → kiểm khói) → **lỗi ở bất kỳ bước nào: tự quay về bản
đang chạy** (`deploy.sh <tag cũ> --rollback`) và email → Caddyfile đổi thì nạp lại → kiểm khói qua Caddy. Mỗi service gián đoạn
vài giây. Bản có cờ/prompt mới (CHANGELOG ghi): thêm `-WithSeed`.

## 9. Quay về bản trước, sao lưu, khôi phục

- **Quay về**: `.\Rollback-Allingo.ps1` (bản trước) hoặc `-Tag <tag image>`. Chỉ đổi image, **không lùi migration**.
- **Sao lưu**: tự động 02:30 mỗi đêm (timer systemd trong WSL: pg_dump + đếm dòng, wal-g nếu bật, restic → B2/R2 + `env/` +
  Garage + media CMS + chứng chỉ). Chạy ngay: `.\Backup-Allingo.ps1`; nhanh: `-Quick`; chép dump ra Windows: `-CopyTo E:\Dumps`;
  diễn tập khôi phục: `-Drill` (phải in "KHỚP: … bảng").
- **Chưa có B2/R2** (Deploy cảnh báo): restic ghi vào `KIT/state/restic-local` – cùng máy, **không chống được hỏng máy**. Bổ sung:
  điền `RESTIC_REPOSITORY`, `AWS_*` trong `KIT/env/backup.env` ([backup-restore-vps.md §2](./backup-restore-vps.md)) rồi
  `.\Backup-Allingo.ps1`.
- **Khôi phục** (máy mới hoặc dữ liệu hỏng): [backup-restore-vps.md §4–6](./backup-restore-vps.md) – các lệnh `restore.sh` chạy
  trong shell WSL (§11), env lấy từ bản sao `secrets-backup`.

## 10. Khi WSL tự tắt / dịch vụ không trả lời

WSL2 có thể tự tắt (Windows Update, lỗi WSL 2.5.x bỏ qua `vmIdleTimeout`). Cơ chế tự hồi phục:

1. `Allingo-WSL-Keepalive` (khởi động máy + mỗi 5 phút): chạy `wsl.exe -d Allingo --exec /usr/local/bin/allingo-keepalive` –
   tiến trình chạy mãi giữ distro sống (nhịp tim `/run/allingo-keepalive.heartbeat`).
2. `Allingo-Watchdog` (mỗi 5 phút): distro tắt / nhịp tim cũ → bật lại; **IP WSL đổi** (sau mỗi lần khởi động – WSL trên Server
   2022 chỉ có NAT) → ghi `ALLINGO_UPSTREAM` vào `D:\Allingo\caddy\caddy.env` + nạp lại Caddy; Caddy chết → bật lại; API không
   ready → `dc.sh up -d`, 3 lần liên tiếp → khởi động lại distro. Ghi **Event Viewer → Windows Logs → Application, nguồn
   Allingo** và gửi email khi có sự cố mới / khi ổn lại. Trong lúc Deploy/Update/Rollback/Backup chạy (`D:\Allingo\state\
   maintenance.json`, hoặc `deploy.sh`/`backup.sh` đang giữ khoá) watchdog chỉ giữ WSL sống, không đụng container.

Tự kiểm tra: `.\Get-AllingoStatus.ps1` (WSL, nhịp tim, container, health, Caddy, tác vụ, đĩa, tuổi bản sao lưu). Sửa tay:

| Triệu chứng | Làm |
| --- | --- |
| Distro `Stopped` | `Start-ScheduledTask Allingo-WSL-Keepalive` hoặc `.\Invoke-AllingoWatchdog.ps1` |
| 502 từ Cloudflare/Caddy | `.\Invoke-AllingoWatchdog.ps1` (cập nhật IP WSL); `Restart-Service Allingo-Caddy` |
| Lỗi 526 | §4.5 |
| Tác vụ báo lỗi 0x8007052E | mật khẩu tài khoản đổi → chạy lại `Install-AllingoPrereqs.ps1` |
| "Failed to attach disk" | ổ chứa `D:\Allingo\wsl` chưa sẵn sàng/bị khoá – chờ, `wsl --shutdown`, mở lại |
| Container lỗi | shell WSL: `scripts/dc.sh ps`, `scripts/dc.sh logs --tail 200 api` |

Theo dõi 2–4 tuần đầu; nếu WSL tắt nhiều lần/tuần → chuyển Hyper-V (§12). Thêm theo dõi từ ngoài (UptimeRobot/Better Stack)
cho `https://api.<miền>/v1/health/ready` – watchdog không báo được khi cả máy chết.

## 11. Shell WSL, log, tệp

```powershell
wsl -d Allingo                                  # shell người dùng allingo; root: wsl -d Allingo -u root
```

```bash
cd /opt/allingo/infra/vps
scripts/dc.sh ps                                # trạng thái
scripts/dc.sh logs -f --tail 200 api worker     # log
cat state/history.log                           # lịch sử deploy/rollback/backup
systemctl list-timers 'allingo-*'               # timer sao lưu/healthwatch
```

Windows: log `D:\Allingo\logs\` (install/deploy/update/watchdog/caddy), trạng thái `D:\Allingo\state\deployed.json`, Caddy
`D:\Allingo\caddy\` (Caddyfile, caddy.env, chứng chỉ trong `data\`), tải về `D:\Allingo\downloads\`. Đĩa WSL:
`D:\Allingo\wsl\ext4.vhdx` (không xoá; sao lưu máy nguyên ảnh thì dừng WSL trước).

## 12. Chuyển sang Hyper-V hoặc VPS Linux

Khi WSL không ổn định hoặc cần HA:

- **Hyper-V trên chính máy này**: bật vai trò Hyper-V → tạo VM Ubuntu 24.04 (≥ 4 vCPU, RAM tổng − 4 GB, ổ 100 GB, switch
  External hoặc Internal + IP tĩnh) → trong VM làm như VPS: `bootstrap-host.sh`, chép `KIT` (`pack-kit.sh`), chép `env/` từ
  `secrets-backup` → `first-run.sh <tag> --to roles` → `restore.sh --live-db --live-files` (từ B2/R2) → `deploy.sh <tag>`. Biên:
  giữ Caddy cho Windows và đặt `ALLINGO_UPSTREAM` = IP tĩnh của VM (tắt tác vụ watchdog phần WSL), hoặc dùng Caddy trong VM và
  chuyển 80/443 (NAT) vào VM. Dừng distro WSL sau khi chuyển xong.
- **VPS Linux**: [deploy-vps.md](./deploy-vps.md) + [backup-restore-vps.md §6](./backup-restore-vps.md) (backup → restore →
  đổi DNS). GitHub: bỏ repo variable `DEPLOY_TARGET` để workflow *Deploy VPS* deploy qua SSH như cũ.

## 13. GitHub Actions

- Workflow **Release Windows Server kit** (`.github/workflows/release-windows-server.yml`) chạy khi push tag `v*` (hoặc chạy tay):
  build image qua `deploy-vps.yml` (chỉ build), dựng `Allingo-Deploy-<version>.zip` (digest image trong `release.json`) và đính
  vào GitHub Release (bản nháp nếu chưa có – bấm *Publish*).
- Repo variables: `VPS_DOMAIN` = `<miền>` (web `-vps` build đúng tên miền → máy chủ pull thay vì build); `DEPLOY_TARGET` =
  `windows-server` (workflow Deploy VPS không SSH lên VPS nữa).
- Package GHCR private → token đọc (`read:packages`) nhập ở Deploy (`GhcrUser`/`GhcrToken`).

## 14. Chạy thử trên máy Windows 10/11 (dev)

`-TestMode` cho cả bốn script: distro `Allingo-Test`, gốc `E:\AllingoServerTest`, Caddy 8080/8443 + CA nội bộ (`tls internal`),
`DOMAIN=localtest.me`, cổng WSL 1xxxx, Docker chạy chung với Docker của distro dev (dải `10.231.0.0/16`, `iptables=false`, bridge
riêng `alltest0`, luật tạm `DOCKER-USER`), không ghi `.wslconfig`; không admin → Caddy/keepalive/watchdog là tác vụ theo phiên
đăng nhập. Nhà cung cấp mock + Mailpit: `TestProviders = $true` trong `-ConfigFile`. Dọn: `wsl --unregister Allingo-Test`,
`Unregister-ScheduledTask Allingo-Test-*`, xoá `E:\AllingoServerTest`, gỡ luật: `coexist-netfilter.sh remove 10.231.0.0/16`.
