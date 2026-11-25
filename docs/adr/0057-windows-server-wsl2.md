# ADR-0057: Production v1.0 trên Windows Server 2022 – dịch vụ Linux chạy trong WSL2, Caddy cho Windows ở biên

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-25
- **Thay thế:** ADR-0056 **làm phương án chính** cho v1.0. Bộ `infra/vps` (compose, Garage, sao lưu, script) giữ nguyên và được
  dùng lại bên trong WSL; VPS Linux trở thành đường chuyển dự phòng (mục *Đường chuyển*).
- **Nguồn:** Quyết định của chủ dự án ngày 25/11/2026: một máy **Windows Server 2022 vật lý** (có ảo hoá) đặt tại Việt Nam làm
  production; dịch vụ Linux chạy trong **WSL2** (chủ dự án chọn dù đã biết rủi ro WSL tự tắt); bộ cài nhỏ, tải phần mềm/image khi
  cài (máy có Internet); Cloudflare đứng trước; Gmail SMTP; Garage S3; khoá Claude + Azure Speech; tên miền chưa mua (mọi thứ
  tham số hoá bằng `DOMAIN`). App Windows/macOS = PWA do web phục vụ; APK Android đặt ở thư mục tải về.
- **Liên quan:** ADR-0056 (topo compose, Caddy sau Cloudflare, Garage, sao lưu), ADR-0053 (bộ cài dùng thử WSL – kinh nghiệm giữ
  distro sống), ADR-0055 (năm ra mắt miễn phí), SPEC-ISSUES S241 (Nghị định 53/2022), runbook `deploy-windows-server.md`.

## Context
- Topo một máy của ADR-0056 (postgres + wal-g, valkey, meilisearch, garage, api, worker, web, cms, caddy) đã chạy thử đạt
  (db15231, c21da6a). Chỉ đổi *máy chủ*: Windows Server 2022 thay VPS Ubuntu.
- Windows Server 2022 (bản 20348) không có chế độ mạng *mirrored* của WSL: chỉ **NAT** – distro có IP riêng trong mạng ảo, **IP đổi
  sau mỗi lần khởi động lại** WSL/máy; cổng trong WSL không tự mở ra mạng LAN/Internet.
- WSL2 không phải nền chạy dịch vụ chính thức của Microsoft:
  1. **dịch vụ systemd không giữ WSL sống** – distro tắt khi không còn tiến trình `wsl.exe` nào gắn vào (sau `instanceIdleTimeout`),
     VM tắt sau `vmIdleTimeout`;
  2. từ WSL 2.5.x có **báo cáo distro/VM vẫn tự tắt dù đặt `vmIdleTimeout=-1`** (GitHub microsoft/WSL #13291, #8659);
  3. **distro gắn theo từng người dùng Windows** (đăng ký trong `HKCU\…\Lxss` của tài khoản đã import) – tác vụ theo lịch phải chạy
     đúng tài khoản đó;
  4. Windows Server 2022 cần **bản WSL "Store" ≥ 0.67.6** (`wsl --update`) mới có systemd; bản WSL đi kèm hệ điều hành không có;
  5. mọi distro WSL2 trên máy **chung một VM và một network namespace** (chung IP, chung cổng, chung netfilter) – không chạy distro
     khác có Docker trên máy chủ.
- Image web nhúng `NEXT_PUBLIC_*` (tên miền) lúc build ⇒ phải có tên miền trước lần deploy đầu.

## Decision
1. **Một distro WSL2 `Allingo`** (Ubuntu 24.04 chính thức, `wsl --import` vào `<InstallRoot>\wsl`, rootfs ghim SHA-256 trong
   `release.json`), `systemd=true`, người dùng `allingo`, Docker Engine + compose plugin từ kho apt của Docker. Bộ `infra/vps` chép
   vào `/opt/allingo/infra/vps` (cùng bố cục VPS – runbook VPS dùng được nguyên lệnh) và chạy bằng chính `first-run.sh`,
   `deploy.sh`, `rollback.sh`, `backup.sh`; timer systemd sao lưu/healthwatch cài như VPS (`install-systemd.sh --user allingo`).
2. **Biên Internet = Caddy cho Windows** (bản ghim phiên bản + SHA-256, Windows service `Allingo-Caddy`, tự khởi động, tự chạy lại khi
   lỗi): `Caddyfile.windows` giữ đúng luật của `infra/vps/Caddyfile` (apex → `app.`, chặn `/v1/metrics`, `/v1/internal/*`, `/docs*`,
   `trusted_proxies` Cloudflare + ghi đè `X-Forwarded-For`, media công khai Garage) với upstream `{$ALLINGO_UPSTREAM}:<cổng>` = IP
   WSL; thêm `app.<DOMAIN>/downloads/*` phục vụ `<InstallRoot>\downloads` (APK `application/vnd.android.package-archive`,
   `manifest.json` no-cache). Windows Firewall chỉ mở 80/443 vào.
3. **Trong WSL** (`compose.windows.yml` – override của `compose.prod.yml`): api 4000, web 3000, cms 3001, Garage S3 3900 + web
   3902 publish trên `0.0.0.0` của WSL (chỉ máy Windows tới được – NAT). Caddy trong compose **không còn mở 80/443**: nó thành
   bộ định tuyến **nội bộ** (`tls internal`, chỉ `127.0.0.1:9443` cho kiểm khói) để container vẫn gọi `https://s3.<DOMAIN>` (cùng
   host ký SigV4 với URL gửi trình duyệt) không vòng qua Cloudflare/Windows; container Node tin CA nội bộ qua
   `NODE_EXTRA_CA_CERTS` (giống `compose.local.yml`). `deploy.sh`/`healthwatch.sh` kiểm khói qua cổng này (`SMOKE_HTTPS_PORT`).
4. **Giữ WSL sống + tự hồi phục** (tác vụ theo lịch của tài khoản vận hành, "chạy cả khi không ai đăng nhập", mật khẩu nhập một
   lần bằng `Get-Credential`, không ghi ra tệp):
   - `Allingo-WSL-Keepalive` (khi khởi động máy + lặp 5 phút, không chạy chồng): `wsl.exe -d Allingo -u root --exec
     /usr/local/bin/allingo-keepalive` – tiến trình con chạy mãi của init WSL, ghi nhịp tim `/run/allingo-keepalive.heartbeat`;
     còn tiến trình này thì distro không bị coi là rảnh. `.wslconfig`: `vmIdleTimeout=-1`, `[general] instanceIdleTimeout=-1`,
     memory/processors/swap theo RAM.
   - `Allingo-Watchdog` (5 phút): distro chạy chưa (`wsl -l --running`), nhịp tim, IP WSL đổi → ghi `ALLINGO_UPSTREAM` vào
     `caddy.env` + `caddy reload` (lỗi thì khởi động lại service), `/v1/health/ready` qua IP WSL và qua Caddy; lỗi liên tiếp → `dc.sh
     up -d` → khởi động lại distro + keepalive; ghi Windows Event Log nguồn `Allingo` và email Gmail (qua `send_mail` trong WSL, dự
     phòng SMTP từ Windows bằng thông tin mã hoá DPAPI của tài khoản vận hành); chỉ email khi trạng thái đổi.
   - Deploy/Update/Rollback/Backup ghi `state\maintenance.json` (PID còn sống) và `deploy.sh`/`backup.sh` giữ flock trong WSL →
     watchdog chỉ giữ WSL sống + cập nhật IP, không `dc.sh up`/khởi động lại distro. Chạy thử cho thấy nếu không có khoá này,
     watchdog dựng lại api bằng tag cũ giữa lúc `deploy.sh` chờ healthy và bản lỗi "đạt"; Update còn kiểm lại image thực chạy của
     api/worker/web/cms sau `deploy.sh`.
5. **Bộ triển khai** `Allingo-Deploy-<version>.zip` (vài trăm KB, `infra/windows-server/build-kit.sh`, CI
   `release-windows-server.yml` đính vào GitHub Release): `scripts/*.ps1` (+ `AllingoCommon.psm1`), `kit/` (infra/vps + override
   Windows), `release.json` (version, tag git, image + digest, WSL tối thiểu, rootfs Ubuntu, Caddy, kho apt Docker), `HUONG-DAN.md`,
   `CHECKSUMS.sha256`. Ba script cho người vận hành: `Install-AllingoPrereqs.ps1` → `Deploy-AllingoFirst.ps1` → `Update-Allingo.ps1`
   (tự sao lưu trước, gộp khoá env mới không ghi đè, `deploy.sh`, lỗi → tự rollback, `-DryRun`). Image: `ghcr` (mặc định; web pull
   khi image `-vps` được build đúng `DOMAIN`, không thì build web trên máy), `build` (clone đúng tag + kiểm commit, build cả 4 image),
   `archive` (`docker load` – thử nghiệm/ngoại tuyến).
6. Bí mật: nhập bằng `Read-Host -AsSecureString` hoặc `-ConfigFile` (cảnh báo tệp chứa bí mật), chỉ đi qua stdin vào WSL (không nằm
   trên dòng lệnh/log), env trong WSL `chmod 600`, bản sao `env/` tại `<InstallRoot>\secrets-backup` (ACL chỉ Administrators +
   SYSTEM) và nhắc chép ra ngoài máy.

## Consequences
- **Gián đoạn khi WSL tắt ngoài ý muốn:** watchdog bật lại trong ≤ 5 phút (+ 1–2 phút container khởi động). Theo dõi 2–4 tuần đầu
  (`Get-AllingoStatus.ps1`, Event Log nguồn `Allingo`, email); tắt lặp lại ⇒ chuyển Hyper-V (dưới đây).
- **IP WSL đổi** sau khởi động lại ⇒ tối đa ~5 phút 502 tới khi watchdog cập nhật Caddy (Deploy/Update/Status cũng cập nhật ngay).
- **Mọi distro WSL2 chung mạng:** không cài Docker Desktop / distro Docker khác trên máy chủ (xung đột iptables, cổng). Chạy thử trên
  máy dev có distro Docker khác dùng `-TestMode` (cổng cao, dải mạng Docker riêng, `iptables=false`, bridge mặc định riêng
  `alltest0`, quy tắc `DOCKER-USER` tạm). Không dùng `"bridge": "none"`: dockerd tắt bridge mặc định sẽ xoá `docker0` của
  Docker kia (đã gặp ở lần chạy thử đầu, khôi phục bằng cách tạo lại `docker0` 172.17.0.1/16).
- **Cổng nội bộ** 3000/3001/4000/3900/3902/9443 của WSL cũng tới được từ `localhost` của Windows (localhost forwarding) – chỉ
  người đăng nhập máy chủ; không mở ra LAN (NAT + Firewall). `TRUST_PROXY=true` chỉ an toàn vì chỉ Caddy cho Windows tới được.
- **Một máy, một điểm lỗi** như ADR-0056: sao lưu ngoài máy (B2/R2) là bắt buộc; RPO/RTO như ADR-0056 (+ thời gian cài lại WSL).
- **Cập nhật Windows** khởi động lại máy ⇒ tác vụ keepalive chạy lúc khởi động; đặt giờ cập nhật ngoài giờ cao điểm.
- **Nghị định 53/2022:** máy chủ đặt tại Việt Nam ⇒ yêu cầu lưu trữ dữ liệu trong nước của S241 coi như được đáp ứng cho dữ liệu
  chính; bản sao lưu ở B2/R2 (nước ngoài) vẫn là chuyển dữ liệu ra nước ngoài – giữ hồ sơ đánh giá tác động (NĐ 13/2023) hoặc chọn
  kho sao lưu đặt tại Việt Nam nếu luật sư yêu cầu.
- **Đường chuyển** (khi WSL không ổn định hoặc cần HA):
  - *Hyper-V VM Ubuntu 24.04 trên chính máy này*: `bootstrap-host.sh` → chép `env/` từ `secrets-backup` → `first-run.sh` tới bước
    `roles` → `restore.sh --live-db --live-files` → deploy; Caddy cho Windows trỏ `ALLINGO_UPSTREAM` về IP tĩnh của VM (hoặc dùng
    Caddy trong VM và NAT/port-forward 80/443) – runbook §12.
  - *VPS Linux (`infra/vps`)*: đúng quy trình backup → restore → đổi DNS của ADR-0056.

## Alternatives
- **Hyper-V VM Ubuntu ngay từ đầu:** ổn định hơn (không tự tắt, IP tĩnh), nhưng chủ dự án chọn WSL2 (ít bước cài, quản lý bằng
  PowerShell); giữ làm đường chuyển.
- **Docker Desktop for Windows:** cần giấy phép thương mại khi doanh nghiệp vượt ngưỡng, chạy theo phiên đăng nhập, không hỗ trợ
  Windows Server.
- **Caddy trong WSL + `netsh portproxy` 80/443:** portproxy không giữ IP nguồn (mất IP thật phía Cloudflare ⇒ `trusted_proxies` vô
  dụng), phải cập nhật khi IP WSL đổi – Caddy cho Windows vừa giữ IP thật vừa phục vụ thư mục APK.
- **Localhost forwarding của WSL làm upstream** (`127.0.0.1:<cổng>`): không cần theo dõi IP nhưng relay `wslrelay` có báo cáo chậm/
  rớt kết nối dưới tải – dùng IP WSL, localhost chỉ làm phương án tay khi sự cố.
- **Caddy trong compose giữ nguyên + Caddy Windows chuyển tiếp HTTPS vào nó:** hai lớp TLS, khó gỡ lỗi chứng chỉ.
