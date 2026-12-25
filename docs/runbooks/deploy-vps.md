# Runbook: triển khai production trên một VPS (ADR-0056)

Dành cho người **không chuyên hạ tầng**. Làm lần lượt từ §1 đến §10; mỗi lệnh có thể chạy lại an toàn. Bộ triển khai nằm ở
`infra/vps/` (compose, Caddy, script). Sao lưu/khôi phục: [backup-restore-vps.md](./backup-restore-vps.md). Secret:
[secrets.md](./secrets.md) §VPS.

```
Người dùng ──HTTPS──► Cloudflare (DNS + proxy, SSL Full strict) ──► VPS Contabo Singapore (Ubuntu 24.04)
                                                                    └─ Caddy :80/:443 (chứng chỉ Let's Encrypt)
                                                                        ├─ app.<miền>  → web (Next.js)
                                                                        ├─ api.<miền>  → api (NestJS) ─┬─ postgres (pgvector)
                                                                        ├─ cms.<miền>  → cms (Payload)  ├─ valkey (hàng đợi)
                                                                        └─ s3.<miền>   → garage (S3)    ├─ meilisearch
                                                                    worker (BullMQ) ───────────────────┘
                                                                    backup.sh hằng đêm ──► Backblaze B2 / Cloudflare R2
```

Thời gian lần đầu: ~2–3 giờ (phần lớn là chờ DNS và build image). Chi phí: §12.

## 1. Đặt mua VPS Contabo

1. Vào contabo.com → **Cloud VPS** → chọn **Cloud VPS 20** (6 vCPU, 12 GB RAM, 100 GB NVMe) – bản 8 GB (Cloud VPS 10) cũng chạy
   được (§11).
2. **Region: Singapore** (có phụ phí theo tháng). **Image: Ubuntu 24.04**. Kỳ hạn: 1 tháng để thử, sau đó 6–12 tháng cho rẻ hơn.
3. **Login**: chọn *SSH key* và dán khoá công khai của máy bạn (`cat ~/.ssh/id_ed25519.pub`; chưa có thì tạo bằng
   `ssh-keygen -t ed25519`). Đặt mật khẩu root mạnh làm dự phòng.
4. Thanh toán → email báo IP của VPS (gọi là `<IP>` bên dưới).

## 2. Lần đầu đăng nhập + chuẩn bị máy

```bash
# Trên máy của bạn (thư mục repo allingo)
scp infra/vps/scripts/bootstrap-host.sh root@<IP>:/root/
# Khoá SSH đã chọn khi mua VPS (root) được chép cho deploy; hoặc truyền --ssh-key "$(cat ~/.ssh/id_ed25519.pub)"
ssh root@<IP> 'bash /root/bootstrap-host.sh'
# Từ giờ đăng nhập bằng người dùng deploy (root bị cấm SSH, mật khẩu bị tắt)
ssh deploy@<IP> 'docker version --format "{{.Server.Version}}" && docker compose version'
```

Script cài Docker (kho chính thức), tường lửa ufw (chỉ mở 22/80/443), fail2ban, vá bảo mật tự động (không tự khởi động lại),
swap 4 GB, người dùng `deploy` (nhóm docker = quyền ngang root → giữ khoá SSH cẩn thận), thư mục `/opt/allingo`.
Khi có tệp `/var/run/reboot-required`: chọn giờ vắng (2–4 giờ sáng) chạy `sudo reboot` – container tự chạy lại.

## 3. Mua tên miền + Cloudflare

1. Mua tên miền (vd `allingo.vn` qua nhà đăng ký .vn, hoặc `.com` ở Cloudflare Registrar). Bên dưới gọi là `<miền>`.
2. cloudflare.com → **Add a site** → gói **Free** → Cloudflare cho 2 nameserver → vào trang nhà đăng ký đổi nameserver sang 2 tên
   đó (có hiệu lực sau vài phút–vài giờ; Cloudflare gửi email khi xong).
3. **DNS → Records** – thêm 5 bản ghi `A` trỏ `<IP>`, đều **Proxied (đám mây cam)**:

   | Type | Name | Content | Proxy |
   | --- | --- | --- | --- |
   | A | `@` | `<IP>` | Proxied |
   | A | `app` | `<IP>` | Proxied |
   | A | `api` | `<IP>` | Proxied |
   | A | `cms` | `<IP>` | Proxied |
   | A | `s3` | `<IP>` | Proxied |

4. **SSL/TLS → Overview**: chọn **Full (strict)**.
5. **SSL/TLS → Edge Certificates**: **Always Use HTTPS = TẮT** (bắt buộc – Caddy lấy chứng chỉ Let's Encrypt qua HTTP cổng 80 và tự
   chuyển http→https), *Automatic HTTPS Rewrites* bật, *Minimum TLS* 1.2, **HSTS của Cloudflare để TẮT** (ứng dụng đã gửi HSTS).
6. **Network**: WebSockets **bật** (realtime Socket.IO).
7. **Caching → Cache Rules → Create rule** "Không cache URL ký": *When* `URI Query String` *contains* `X-Amz-Signature` → *Bypass
   cache*. (Media công khai `s3.<miền>/allingo-media/…` vẫn được cache.)
8. (Tuỳ chọn) **Security → WAF**: bật *Managed rules* miễn phí; **Bot Fight Mode** có thể chặn app mobile – để tắt.

## 4. Chép bộ triển khai lên VPS

Cách 1 – từ máy của bạn (khi chưa dùng GitHub Actions):

```bash
infra/vps/scripts/pack-kit.sh --worktree --out /tmp/allingo-kit.tgz   # hoặc --ref v1.0.0 (chỉ tệp đã commit)
scp /tmp/allingo-kit.tgz deploy@<IP>:/tmp/
ssh deploy@<IP> 'tar -xzf /tmp/allingo-kit.tgz -C /opt/allingo && ls /opt/allingo/infra/vps'
```

Cách 2 – workflow **Deploy VPS** (§7) tự chép mỗi lần chạy. Trên VPS, thư mục làm việc luôn là `/opt/allingo/infra/vps`
(gọi tắt `KIT`). `env/`, `state/`, `backups/` trong đó không bao giờ bị ghi đè khi chép bản mới.

## 5. Gmail App Password (email gửi đi)

1. Dùng một tài khoản Gmail riêng cho hệ thống (vd `allingo.noreply@gmail.com`).
2. myaccount.google.com → **Security** → bật **2-Step Verification**.
3. myaccount.google.com/apppasswords → tạo App password tên "Allingo VPS" → Google hiện 16 chữ cái (bỏ dấu cách khi dán).
4. Giới hạn: ~500 người nhận/ngày (Gmail thường), ~2 000 (Google Workspace). Gần ngưỡng → chuyển `EMAIL_PROVIDER=resend` hoặc `ses`
   (mã đã hỗ trợ). Địa chỉ **From phải là chính địa chỉ Gmail** (nếu khác, Gmail tự thay hoặc thư vào spam).

## 6. Điền cấu hình (env)

```bash
ssh deploy@<IP>
cd /opt/allingo/infra/vps
scripts/gen-secrets.sh --domain <miền>     # sinh env/*.env + secret ngẫu nhiên, liệt kê chỗ phải điền tay
nano env/compose.env                        # IMAGE_PREFIX=ghcr.io/<tài-khoản-github>, CADDY_TLS=<email của bạn>, GHCR_USER
nano env/api.env                            # Gmail, khoá AI, Azure Speech, VAPID_SUBJECT, OPS_ALERT_EMAIL (bảng dưới)
nano env/backup.env                         # B2/R2 + email cảnh báo (backup-restore-vps.md §2)
printf '%s' '<PAT read:packages>' > env/ghcr.token && chmod 600 env/ghcr.token   # chỉ khi package GHCR private
```

| Tệp | Khoá phải điền | Lấy ở đâu |
| --- | --- | --- |
| compose.env | `IMAGE_PREFIX` | `ghcr.io/` + tên tài khoản/tổ chức GitHub (chữ thường) |
| compose.env | `CADDY_TLS` | email nhận thông báo Let's Encrypt |
| compose.env | `GHCR_USER` + tệp `env/ghcr.token` | GitHub → Settings → Developer settings → Tokens (classic) → chỉ `read:packages` |
| api.env | `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Gmail + App Password (§5); From = `Allingo <địa-chỉ@gmail.com>` |
| api.env | `OPS_ALERT_EMAIL`, `VAPID_SUBJECT` | email vận hành (`mailto:<email>` cho VAPID) |
| api.env | `GOOGLE_GENERATIVE_AI_API_KEY` | aistudio.google.com → API key (hoặc Claude/OpenAI – [ai-provider.md](./ai-provider.md)) |
| api.env | `AZURE_SPEECH_KEY` (+ `AZURE_SPEECH_REGION`) | Azure Portal → Speech service ([credentials.md](./credentials.md)) |
| api.env | `GOOGLE_CLIENT_ID/SECRET` (tuỳ chọn) | Google Cloud Console → OAuth; cùng client id đặt ở GitHub var `VPS_GOOGLE_CLIENT_ID` |
| backup.env | `RESTIC_REPOSITORY`, `AWS_*`, `ALERT_*` | backup-restore-vps.md §2 |

Không sửa: các giá trị gen-secrets đã sinh (mật khẩu DB, AUTH_SECRET…), `PAYMENT_PROVIDERS` (trống – checkout tắt trong năm
ra mắt), `COOKIE_DOMAIN` (để trống). **Sao chép cả thư mục `env/` vào trình quản lý mật khẩu** (hoặc ít nhất `env/.secrets`):
thiếu nó thì bản sao lưu không giải mã được.

## 7. GitHub Actions (build image + deploy)

1. Repo → **Settings → Environments → New environment** `production-vps` → *Required reviewers*: bạn; *Deployment branches and
   tags*: `v*`.
2. Trong environment đó → **Secrets**: `VPS_HOST` = `<IP>`, `VPS_USER` = `deploy`, `VPS_SSH_KEY` = khoá riêng **dành riêng cho CI**
   (`ssh-keygen -t ed25519 -f ci_vps -N ""`; thêm `ci_vps.pub` vào `/home/deploy/.ssh/authorized_keys` trên VPS),
   `VPS_KNOWN_HOSTS` = kết quả `ssh-keyscan -t ed25519 <IP>` (kiểm vân tay khớp với `ssh deploy@<IP>` đã chấp nhận).
3. **Variables**: `VPS_DOMAIN` = `<miền>`; tuỳ chọn `VPS_UI_LOCALES` (mặc định `vi,en`), `VPS_GOOGLE_CLIENT_ID`, `VPS_SENTRY_DSN`,
   `VPS_COMMUNITY_ZALO_URL`, `VPS_COMMUNITY_DISCORD_URL`, `VPS_POLICY_VERSION`.
4. **Actions → Deploy VPS → Run workflow** (tag `main` hoặc `v1.0.0`). Lần đầu job *deploy* dừng với thông báo "Máy chưa khởi
   tạo" – bình thường: image đã lên GHCR và bộ triển khai đã chép lên VPS. Ghi lại tag image ở phần tóm tắt (`sha-<commit>`).

## 8. Khởi tạo lần đầu

```bash
ssh deploy@<IP>
cd /opt/allingo/infra/vps
scripts/first-run.sh sha-<commit>
```

Các bước (in ra lần lượt): build image Postgres (pgvector + wal-g) → bật postgres/valkey/meilisearch/garage → Garage (layout,
khoá, 3 bucket, CORS) → migration → vai trò `allingo_app` → seed core → deploy (ops:check, payload migrate, api/worker/web/cms,
kiểm tra qua Caddy) → âm thanh/ảnh mẫu → chỉ mục tìm kiếm. Lỗi ở bước nào thì sửa rồi chạy tiếp từ bước đó:
`scripts/first-run.sh sha-<commit> --from <bước>`.

- **ops:check báo LỖI**: đọc bảng in ra (cột *Chi tiết* gợi ý cách sửa – không chứa secret), sửa `env/*.env`, chạy lại. Trong năm
  ra mắt các dòng thanh toán/hoá đơn hiện *BỎ QUA* (checkout tắt) – đúng thiết kế. Cảnh báo (không chặn): OTel, Sentry, kênh OTP số
  điện thoại.
- **Chứng chỉ chưa có** (`seed-media` lỗi TLS, trình duyệt báo 526): Caddy cần DNS trỏ đúng + *Always Use HTTPS* tắt; xem
  `scripts/dc.sh logs caddy | grep -i acme`, chờ 1–2 phút rồi `--from seed-media`.

Tạo tài khoản quản trị: đăng ký trên `https://app.<miền>` (xác minh email) rồi cấp quyền:

```bash
scripts/dc.sh exec postgres psql -U allingo_admin allingo -c \
  "INSERT INTO iam.user_roles (user_id, role_code) SELECT id, 'superadmin' FROM iam.users WHERE email = 'ban@example.com' ON CONFLICT DO NOTHING"
```

Lần đăng nhập admin kế tiếp bắt buộc bật MFA (ứng dụng TOTP). CMS: mở `https://cms.<miền>/admin` → tạo người dùng đầu tiên.

## 9. Bật sao lưu + canh máy

```bash
cd /opt/allingo/infra/vps
scripts/backup.sh                       # lần đầu chạy tay: phải in "Sao lưu xong"
scripts/restore.sh --drill              # diễn tập: phải in "KHỚP: … bảng, … dòng"
sudo scripts/install-systemd.sh         # timer 02:30 sao lưu + 15 phút healthwatch
systemctl list-timers 'allingo-*'
```

Healthwatch gửi email (qua Gmail) khi: đĩa > 80 %, sao lưu thành công gần nhất > 26 giờ, container khởi động lại/unhealthy,
lỗi đẩy WAL, `/v1/health/ready` lỗi; và một email "đã ổn" khi hết. Thêm theo dõi từ bên ngoài (UptimeRobot/Better Stack miễn
phí) cho `https://api.<miền>/v1/health/ready` và `https://app.<miền>/vi` – healthwatch không báo được khi cả VPS chết.

## 10. Cập nhật phiên bản, quay về bản trước

- **Cập nhật**: tạo tag `vX.Y.Z` (release.md) → workflow Deploy VPS chạy (duyệt ở environment) → build → `deploy.sh sha-<commit>`:
  ops:check bằng image mới (lỗi → dừng, chưa đổi gì) → migration → quyền → payload migrate → api → worker → web → cms → kiểm tra qua
  Caddy. Mỗi service gián đoạn vài giây. Kiểm tra lỗi → **tự quay về** tag trước và email.
  Bản có cờ/prompt mới (ghi trong CHANGELOG): chạy workflow tay với `with_seed`, hoặc `scripts/deploy.sh <tag> --with-seed`.
- **Quay về bản trước** (chỉ đổi image, không lùi migration):

  ```bash
  scripts/rollback.sh            # về state/previous_tag
  scripts/rollback.sh sha-<cũ>   # về tag cụ thể; hoặc workflow tay: tag = commit cũ + skip_build
  cat state/history.log          # lịch sử deploy/rollback/backup
  ```

  Migration luôn phải tương thích ngược một phiên bản (thêm cột/bảng; xoá cột ở bản sau) để rollback an toàn. Lỗi dữ liệu do
  migration → khôi phục DB (backup-restore-vps.md §4).

**Xem log & trạng thái**

```bash
scripts/dc.sh ps                                   # trạng thái + health
scripts/dc.sh logs -f --tail 200 api worker        # log JSON (pino); web/cms/caddy/postgres tương tự
scripts/dc.sh exec postgres psql -U allingo_admin allingo
docker stats --no-stream                           # RAM/CPU từng container
journalctl -u allingo-backup -n 100                # sao lưu
df -h / && docker system df                        # đĩa
```

Log container xoay vòng 5 × 20 MB mỗi service. Log không chứa nội dung bài làm/email/số điện thoại (CLAUDE.md §9).

## 11. Tuỳ chọn

- **VPS 8 GB**: trong `env/compose.env` đặt `VPS_RAM_GB=8` → `compose.8gb.yml` giảm trần bộ nhớ (Postgres 2 GB/shared_buffers
  512 MB, api/worker 1 GB…), không bật observability. `scripts/deploy.sh <tag>` để áp dụng.
- **Prometheus/Grafana** (VPS 12 GB): `OBSERVABILITY=1` trong `env/compose.env` → deploy bật profile `observability` (cảnh báo qua
  email Gmail). Xem Grafana: `ssh -L 3300:127.0.0.1:3300 deploy@<IP>` rồi mở http://localhost:3300 (admin / mật khẩu trong
  `env/observability.env`).
- **Dải IP Cloudflare** (dùng để lấy IP thật của người dùng): làm mới mỗi quý `scripts/refresh-cloudflare-ips.sh`.
- **Chỉ cho Cloudflare vào cổng 80/443** (tăng cứng): cổng Docker publish đi qua iptables của Docker, **ufw không chặn được** – nếu
  cần, thêm luật vào chuỗi `DOCKER-USER` chỉ cho dải IP Cloudflare (làm sau khi ổn định, kiểm kỹ để không tự khoá).
- **Không dùng HTTP-01** (vd muốn bật *Always Use HTTPS*): tạo *Origin Certificate* trong Cloudflare (SSL/TLS → Origin Server, 15
  năm), đặt tệp vào `caddy/`, thay `tls {$CADDY_TLS}` trong `Caddyfile` bằng `tls /etc/caddy/conf.d/origin.pem /etc/caddy/conf.d/origin.key`.

## 12. Chi phí ước tính (kiểm lại giá khi mua)

| Hạng mục | Ước tính |
| --- | --- |
| Contabo Cloud VPS 20 (12 GB) + phụ phí Singapore | ~10–15 EUR/tháng (Cloud VPS 10 – 8 GB: ~7–11 EUR) |
| Backblaze B2 (sao lưu ~50–100 GB) | ~0,3–0,6 USD/tháng (6 USD/TB) · R2: 10 GB đầu miễn phí, sau đó 0,015 USD/GB |
| Cloudflare Free, Gmail, Let's Encrypt, GitHub Actions (repo private: 2 000 phút/tháng miễn phí) | 0 |
| Tên miền .vn | ~750 000 VND năm đầu, ~500 000 VND/năm sau (.com ~10–12 USD/năm) |
| AI (Claude – chỉ cần khoá Anthropic) + Azure Speech | theo lượng dùng (vd chấm một bài IELTS Writing ≈ 0,04 USD) – xem [ai-provider.md](./ai-provider.md) |

## 13. Sự cố thường gặp

| Triệu chứng | Nguyên nhân hay gặp | Xử lý |
| --- | --- | --- |
| Trình duyệt lỗi 526 | Caddy chưa có chứng chỉ (DNS chưa trỏ, *Always Use HTTPS* bật) | §3.5; `scripts/dc.sh logs caddy` |
| Lỗi 521/522 | Caddy/VPS không chạy, ufw chặn 80/443 | `scripts/dc.sh ps`; `sudo ufw status` |
| Tải ghi âm lỗi (CORS / 400 InvalidDigest) | thiếu `AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED` hoặc CORS chưa đặt | kiểm api.env; `scripts/garage-init.sh` |
| `api` unhealthy, log "Cấu hình môi trường không hợp lệ" | biến env sai | sửa `env/api.env`, `scripts/dc.sh up -d api` |
| Đăng nhập xong vẫn bị đá ra | `COOKIE_SECURE`/miền sai, đặt nhầm `COOKIE_DOMAIN` | để trống `COOKIE_DOMAIN`, URL đúng https |
| Email không tới | App Password sai, From khác địa chỉ Gmail, vượt hạn mức | `scripts/dc.sh logs api | grep -i smtp`; ops:check nhóm Gửi tin |
| Đĩa đầy | log/image cũ, WAL dồn khi đẩy wal-g lỗi | `docker image prune -a --filter until=336h`; backup-restore-vps.md §3 |
