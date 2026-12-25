# ADR-0056: Production v1.0 trên một VPS – Docker Compose, Garage, Caddy sau Cloudflare

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-20
- **Thay thế:** ADR-0023 (Azure Container Apps) và phần hạ tầng của ADR-0051 **cho v1.0 – năm ra mắt**. Hai ADR đó giữ nguyên làm
  đích khi lưu lượng/doanh thu cần HA (Terraform trong `infra/terraform` không bị xoá).
- **Nguồn:** Quyết định của chủ dự án ngày 20/11/2026: Contabo Cloud VPS Singapore (Ubuntu 24.04, 12 GB RAM, chạy được 8 GB),
  object storage ngay trên VPS bằng Garage, sao lưu ngoài máy sang Backblaze B2 hoặc Cloudflare R2, email qua Gmail SMTP,
  Cloudflare DNS + proxy, tên miền chưa mua.
- **Liên quan:** ADR-0055 (năm ra mắt miễn phí – checkout tắt), ADR-0013/0045 (RLS – vai trò `allingo_app`), ADR-0019 (Payload),
  ADR-0034 (DR), SPEC-ISSUES S143 (Docker Hub xoá image MinIO).

## Context
- Năm ra mắt không thu tiền (ADR-0055) → chi phí cố định phải thấp. ADR-0023 (Container Apps + PostgreSQL Flexible + Redis
  managed + Key Vault + Front Door/Cloudflare) đúng cho giai đoạn trả phí nhưng tốn hàng trăm USD/tháng trước khi có người dùng.
- Ứng dụng đã đóng gói container (`apps/{api,web,cms}/Dockerfile`, một image api cho cả worker), có health/metrics, ops:check
  (ADR-0051), migration Drizzle chạy từ image (`infra/docker/migrate.mjs`). `infra/docker/compose.staging-like.yml` đã chứng minh
  topo nhưng ở mức dev (không volume Postgres, mật khẩu mặc định, API chạy superuser bỏ qua RLS, image MinIO không còn).
- Lưu trữ đối tượng: code dùng `@aws-sdk/client-s3` với MỘT `S3_ENDPOINT` cho cả lời gọi server và URL ký gửi trình duyệt.
  Bản cộng đồng MinIO đã ngừng phát hành image (S143).
- Tên miền chưa mua; dữ liệu đặt ở Singapore.

## Decision
1. **Một VPS, Docker Compose** (`infra/vps/compose.prod.yml`): postgres (pgvector pg16 + wal-g), valkey 8.1 (AOF, noeviction),
   meilisearch v1.15.2, garage v2.5.0, api, worker, web, cms (image GHCR ghim `IMAGE_TAG`), caddy 2.11.9. Chỉ Caddy publish
   80/443; mạng `data` internal (valkey/meili/garage không ra Internet). `mem_limit`/`cpus` cho 12 GB (tổng trần ≈ 11,3 GB),
   biến thể 8 GB `compose.8gb.yml`. Mọi secret trong `infra/vps/env/*.env` (chmod 600, `scripts/gen-secrets.sh` sinh hex
   ngẫu nhiên), không mật khẩu mặc định trong compose.
2. **Biên Internet: Cloudflare (proxy, SSL Full strict) → Caddy.** Caddy tự lấy chứng chỉ Let's Encrypt bằng HTTP-01 qua cổng 80
   (Cloudflare chuyển HTTP nguyên trạng khi *Always Use HTTPS* TẮT – Caddy tự chuyển hướng). `trusted_proxies` = dải IP
   Cloudflare (tệp tĩnh + `scripts/refresh-cloudflare-ips.sh`), `client_ip_headers CF-Connecting-IP`; Caddy **ghi đè**
   `X-Forwarded-For` bằng đúng một IP đã xác thực vì API/web đặt `TRUST_PROXY=true` (tin mọi hop). Host: `app.`, `api.`, `cms.`,
   `s3.` + tên miền gốc 308 → `app.`. Caddy chặn `/v1/metrics`, `/v1/internal/*`, `/docs*` trên `api.`; không đặt lại header bảo
   mật mà app/api đã đặt (CSP nonce, HSTS, X-Frame-Options – chỉ đặt mặc định `?` cho `cms.`/`s3.`).
3. **Object storage: Garage v2.5.0 một nút** (replication 1, LMDB, snapshot metadata 6 h), 3 bucket `allingo-media`,
   `allingo-recordings`, `allingo-invoices`; path-style qua `https://s3.<DOMAIN>` (không cần chứng chỉ wildcard).
   - Container gọi đúng `https://s3.<DOMAIN>` (= host ký SigV4 của URL gửi trình duyệt) nhưng **không vòng qua Cloudflare**: Caddy
     mang alias mạng `s3.<DOMAIN>` (và app./api./cms.) trong mạng `edge`.
   - Garage không có bucket policy/ACL → đọc công khai media bằng **website endpoint**: Caddy chuyển GET/HEAD *không ký* vào
     `/allingo-media/*` sang cổng 3902 (`S3_PUBLIC_BASE_URL=https://s3.<DOMAIN>/allingo-media`); ghi âm/hoá đơn chỉ qua URL ký.
   - CORS (PUT/GET/HEAD cho app./api./cms.) và lifecycle (huỷ multipart dở dang 1 ngày) đặt qua S3 API – Garage hỗ trợ cả hai
     (đã kiểm ở dry run). Thời hạn ghi âm 90/365 ngày vẫn do job `ops.retention_cleanup` của ứng dụng (khoá không chia tiền tố
     theo gói nên lifecycle theo tiền tố không áp được).
   - `@aws-sdk/client-s3` mới mặc định gắn `x-amz-checksum-crc32` của body rỗng vào URL ký PUT → Garage trả 400 `InvalidDigest`.
     Production đặt `AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED` / `AWS_RESPONSE_CHECKSUM_VALIDATION=WHEN_REQUIRED` (SDK đọc
     từ env – không sửa mã).
4. **Dữ liệu & quyền:** API/worker/CMS kết nối bằng `allingo_app` (NOBYPASSRLS, `sql/bootstrap-db-roles.sql` – cùng nội dung
   template Terraform, có CREATE trên schema `cms`); migration/seed bằng admin (`DATABASE_URL_MIGRATE`). `deploy.sh` chạy lại
   bootstrap quyền sau mỗi migration.
5. **Việc một lần = image `allingo-tools`** (`infra/vps/tools.Dockerfile`: mã nguồn + devDependencies của api/cms/db): `db-seed`,
   `cms-migrate` (payload migrate), `search-reindex`. Chọn image riêng thay vì thêm entry dist vì seed đọc YAML/JSON + docs/spec và
   payload migrate cần `payload.config.ts`; image chỉ chạy bằng `docker compose run` khi deploy/khởi tạo. `seed:media` dùng
   `dist/seed-media.js` có sẵn trong image api.
6. **Triển khai:** `.github/workflows/deploy-vps.yml` (tag `v*` hoặc chạy tay) build api/web/cms/tools → GHCR (web nhúng
   `NEXT_PUBLIC_*` của VPS, hậu tố `-vps`), chép bộ `infra/vps` lên VPS qua SSH và chạy `scripts/deploy.sh sha-<commit>`:
   ops:check bằng image mới (chặn nếu lỗi) → migrate → quyền → payload migrate → api → worker → web → cms (chờ healthy) → smoke
   qua Caddy → ghi tag; smoke lỗi → tự rollback về tag trước. Mỗi lần deploy có vài giây gián đoạn (một replica).
7. **ops:check trong năm ra mắt:** luật tĩnh `payments.no_mock`, `payments.real`, `einvoice.real` thành *bỏ qua* khi
   `ff.billing.checkout` tắt (đọc dòng cờ trong DB như FeatureFlagService; tắt nhưng có tester trong `rules.user_ids` = bật;
   chưa có dòng/`--static` = mặc định của API theo `APP_ENV`, production là tắt; đọc lỗi = áp chặt). Bật bán hàng ⇒ phải có cổng
   thật + hoá đơn điện tử thật.
8. **Sao lưu ngoài máy (B2 hoặc R2):** pg_dump hằng đêm + đếm dòng trên cùng snapshot; wal-g 3.0.10 base backup hằng ngày + đẩy
   WAL liên tục (`archive_timeout` 300 s, mã hoá libsodium) khi cấu hình; restic 0.20.0 (mã hoá) cho dump + `env/` + Garage
   (snapshot metadata + data) + media CMS + chứng chỉ Caddy + Valkey, giữ 7 ngày/4 tuần/6 tháng. Meilisearch không sao lưu (dựng
   lại bằng `search-reindex`). `restore.sh --drill` khôi phục vào volume mới (không mạng) và so số dòng từng bảng.
   Healthwatch 15 phút (đĩa > 80 %, tuổi backup, container khởi động lại/unhealthy, lỗi đẩy WAL, health) → email.
9. **Email:** Gmail SMTP (`smtp.gmail.com:587`, App Password, From = địa chỉ Gmail) cho ứng dụng và cảnh báo vận hành.
10. **Quan sát:** tuỳ chọn (profile `observability`: Prometheus + Alertmanager email + Grafana trên 127.0.0.1, dùng lại rule/
    dashboard của `infra/observability`); không Loki/Tempo/OTel collector trên VPS (OTEL tắt – ops:check chỉ cảnh báo).

## Consequences
- **Một điểm lỗi.** VPS/ổ đĩa/mạng của Contabo hỏng = dịch vụ ngừng tới khi khôi phục; không failover, deploy gián đoạn vài giây.
  Chấp nhận cho năm ra mắt miễn phí. Mục tiêu: **RPO ≤ 5 phút** khi bật wal-g (24 giờ nếu chỉ dump hằng đêm), **RTO 2–4 giờ**
  dựng VPS mới từ B2/R2 (bootstrap-host → gen env từ bản sao `env/` → first-run tới bước roles → `restore.sh --live-db` +
  `--live-files` → deploy) – đo lại bằng diễn tập hằng quý.
- **Lưu trữ dữ liệu ở nước ngoài – rủi ro pháp lý cần luật sư xác nhận.** Dữ liệu người dùng (tài khoản, bài làm, ghi âm) nằm ở
  Singapore (Contabo) và bản sao lưu ở B2/R2. Nghị định 53/2022/NĐ-CP (Điều 26, hướng dẫn Luật An ninh mạng) yêu cầu doanh
  nghiệp trong nước lưu trữ một số loại dữ liệu người dùng tại Việt Nam; quy định bảo vệ dữ liệu cá nhân (Nghị định 13/2023 và
  luật thay thế) có thủ tục khi chuyển dữ liệu cá nhân ra nước ngoài (hồ sơ đánh giá tác động). Chủ dự án sẽ hỏi luật sư.
  **Đường chuyển:** cùng bộ `infra/vps` chạy trên VPS Ubuntu 24.04 đặt tại Việt Nam (Viettel IDC, VNPT, FPT, CMC…): backup →
  restore → đổi DNS (runbook backup-restore-vps §6); kho sao lưu ngoài cũng phải chuyển nếu luật sư yêu cầu.
- **Giới hạn gửi Gmail** (~500 người nhận/ngày với Gmail thường, ~2 000 với Google Workspace): đủ cho giai đoạn đầu; vượt
  ngưỡng → chuyển `EMAIL_PROVIDER=resend|ses` (mã đã có). From bắt buộc là địa chỉ Gmail (SPF/DKIM của Google).
- **Giới hạn Cloudflare Free:** body request ≤ 100 MB (ghi âm ≤ 20 MB – đủ); cache URL ký có query khác nhau nên không ảnh hưởng
  dữ liệu riêng; cổng Docker publish đi qua iptables của Docker, **không qua ufw** – vì vậy chỉ Caddy được publish cổng.
- **Bảo mật vận hành:** người dùng `deploy` thuộc nhóm docker (tương đương root) – khoá SSH của `deploy` là chìa khoá hệ thống.
  Token GHCR chỉ đọc nằm trên VPS (`env/ghcr.token`); restic/wal-g mã hoá phía máy, mật khẩu phải được giữ ngoài VPS.
- **Chi phí ước tính/tháng** (kiểm lại khi đặt mua): Contabo Cloud VPS 20 (6 vCPU/12 GB/100 GB NVMe) ≈ 8–10 EUR + phụ phí vùng
  Singapore; B2 ≈ 6 USD/TB (R2 ≈ 0,015 USD/GB, 10 GB đầu miễn phí); Cloudflare Free, Gmail 0; tên miền .vn ≈ 750 000 VND/năm đầu.
- **Nâng cấp sau năm ra mắt:** khi có doanh thu/SLA, quay về ADR-0023/0051 (hoặc VPS thứ hai + Postgres replica). Garage có thể
  thêm nút (replication 3) hoặc chuyển sang R2/S3 chỉ bằng biến `S3_*` + đồng bộ bucket (rclone).

## Alternatives
- **Giữ ADR-0023 (Azure Container Apps):** HA sẵn nhưng chi phí cố định cao trong năm không thu tiền.
- **k3s/Kubernetes một nút:** thêm độ phức tạp vận hành cho một máy, không thêm sẵn sàng.
- **MinIO:** image cộng đồng ngừng phát hành (S143), giấy phép AGPL. **SeaweedFS:** nhiều thành phần hơn cho một nút.
- **R2 làm kho chính:** không phải chạy object storage, egress miễn phí – loại vì chủ dự án muốn dữ liệu nằm trên VPS; vẫn đổi được
  bằng env.
- **Nginx/Traefik:** Caddy tự HTTPS + cấu hình ngắn nhất cho người không chuyên.
- **DNS-01 qua API Cloudflare:** cần build Caddy kèm module DNS; HTTP-01 đủ khi tắt *Always Use HTTPS*. Dự phòng: chứng chỉ
  Cloudflare Origin CA (runbook deploy-vps §6).
