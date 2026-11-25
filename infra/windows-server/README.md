# infra/windows-server – bộ triển khai Windows Server 2022 + WSL2 (ADR-0057)

Production v1.0 trên **một máy Windows Server 2022**: bộ `infra/vps` (Docker Compose, Garage, Postgres + wal-g, restic,
`first-run.sh`/`deploy.sh`/`rollback.sh`/`backup.sh`) chạy nguyên trạng trong distro WSL2 `Allingo` (Ubuntu 24.04), cửa vào
HTTPS là Caddy cho Windows. Người vận hành chỉ dùng PowerShell. Runbook: [`docs/runbooks/deploy-windows-server.md`](../../docs/runbooks/deploy-windows-server.md).

```
Internet ─► Cloudflare (Full strict) ─► Windows: Caddy service :80/:443 ──► WSL eth0 (NAT, IP đổi khi khởi động)
                                         └ /downloads/* = D:\Allingo\downloads   api :4000 · web :3000 · cms :3001
                                                                                   garage :3900 (S3) · :3902 (media)
                                         WSL: Caddy compose = định tuyến NỘI BỘ (alias app./api./cms./s3.<DOMAIN>,
                                              tls internal, 127.0.0.1:9443 cho kiểm khói)
Task Scheduler: Allingo-WSL-Keepalive (wsl --exec allingo-keepalive) · Allingo-Watchdog (5 phút: IP→Caddy, health, tự bật lại)
```

## Tệp

| Tệp | Vai trò |
| --- | --- |
| `scripts/Install-AllingoPrereqs.ps1` | kiểm tra (`-CheckOnly`) + cài: tính năng Windows (RunOnce sau khởi động lại), WSL Store/MSI, `.wslconfig`, rootfs Ubuntu (SHA-256) → `wsl --import`, `linux/provision.sh`, Caddy (SHA-256) → service, Firewall, Event Log, tác vụ |
| `scripts/Deploy-AllingoFirst.ps1` | kiểm kit → `/opt/allingo` → cấu hình (hỏi ẩn / `-ConfigFile`) → `gen-secrets.sh` + env → bản sao `secrets-backup` → image (`ghcr`/`build`/`archive`/`local`) → `first-run.sh` → timer systemd → Caddy → kiểm khói → DNS |
| `scripts/Update-Allingo.ps1` | `-Kit`/`-Version`, `-DryRun`; sao lưu trước, gộp khoá env mới (`linux/env-merge.sh`), `deploy.sh`, lỗi → rollback tự động |
| `scripts/Get-AllingoStatus.ps1`, `Rollback-Allingo.ps1`, `Backup-Allingo.ps1`, `Publish-AllingoApk.ps1` | vận hành hằng ngày |
| `scripts/Invoke-AllingoWatchdog.ps1` | action của tác vụ `Allingo-Watchdog` |
| `scripts/AllingoCommon.psm1` | log (che bí mật), chạy bash trong WSL (script qua `ALLINGO_SH` base64 + `WSLENV`, bí mật qua stdin), SemVer, checksum, release.json, `.wslconfig`, env/caddy.env, manifest APK, Event Log, email, tác vụ, Caddy |
| `scripts/config.example.psd1` | mẫu `-ConfigFile` (chứa bí mật khi điền) |
| `compose.windows.yml` | override `compose.prod.yml`: publish cổng trên WSL, Caddy compose chỉ nội bộ, Node tin CA nội bộ, Garage thêm mạng `edge` |
| `Caddyfile.windows` | cùng luật `infra/vps/Caddyfile` + `/downloads`; biến từ `caddy.env` (`--envfile`) |
| `linux/provision.sh` | trong distro: `wsl.conf` (systemd, user `allingo`), Docker apt (kiểm vân tay GPG), daemon.json, sysctl, `allingo-keepalive` |
| `linux/build-images.sh` | build image trên máy chủ (clone tag + kiểm commit) |
| `linux/env-merge.sh` | thêm khoá env mới từ `*.env.example`, không ghi đè |
| `linux/coexist-netfilter.sh` | CHỈ `-TestMode`: luật `DOCKER-USER`/MASQUERADE tạm khi máy dev có distro Docker khác |
| `release.base.json` | phần ghim của `release.json`: WSL MSI, rootfs Ubuntu 24.04.5, Caddy 2.11.9, kho apt Docker (+ SHA-256/vân tay) |
| `release.schema.json` | JSON Schema của `release.json` (cùng ràng buộc với `Test-AllingoRelease`) |
| `build-kit.sh` | dựng `dist/windows-server/Allingo-Deploy-<version>.zip` (+ `.sha256`) – xác định, có kiểm BOM + `bash -n` |
| `HUONG-DAN.md` | hướng dẫn ngắn đặt ở gốc zip |
| `tests/AllingoCommon.Tests.ps1` | Pester 5+ cho hàm thuần |
| `PSScriptAnalyzerSettings.psd1` | luật lint (2 luật loại trừ có lý do) |

## Dựng bộ + kiểm

```bash
infra/windows-server/build-kit.sh --version 1.0.0                 # từ commit HEAD (CI: release-windows-server.yml)
infra/windows-server/build-kit.sh --version 1.0.0 --worktree      # thư mục làm việc (thử trước khi commit)
docker run --rm -v "$PWD:/mnt" -w /mnt koalaman/shellcheck:stable -x -P SCRIPTDIR infra/windows-server/build-kit.sh infra/windows-server/linux/*.sh
```

```powershell
Install-Module Pester, PSScriptAnalyzer -Scope CurrentUser -Force -SkipPublisherCheck
Invoke-Pester -Path infra\windows-server\tests -Output Detailed
Invoke-ScriptAnalyzer -Path infra\windows-server -Recurse -Settings infra\windows-server\PSScriptAnalyzerSettings.psd1
```

Quy ước: mọi `.ps1/.psm1/.psd1` lưu **UTF-8 có BOM** (Windows PowerShell 5.1 đọc tệp không BOM theo ANSI → chữ Việt hỏng, có
thể lỗi cú pháp vì dấu `–`); `build-kit.sh` từ chối tệp thiếu BOM. Script bash LF. Không bao giờ đưa bí mật lên dòng lệnh
`wsl.exe` (dùng stdin của `Invoke-AllingoWsl`), không ghi bí mật ra log (`Add-AllingoMask`).

## Chạy thử (`-TestMode`)

Xem runbook §14. Cổng 1xxxx/8443, distro `Allingo-Test`, `E:\AllingoServerTest`, Docker chạy chung với Docker của distro dev
(KHÔNG dùng `"bridge": "none"` – dockerd khi tắt bridge mặc định xoá `docker0` của Docker kia trong cùng network namespace WSL).
