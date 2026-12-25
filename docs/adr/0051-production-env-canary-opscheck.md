# ADR-0051: Môi trường production – HA, đẩy image đã thử ở staging, canary theo revision, ops:check trước migration

- **Trạng thái:** Accepted (mã IaC/pipeline) – chỉ apply khi ADR-0023 được chấp thuận và ngân sách production được duyệt
- **Ngày:** 2026-11-18
- **Nguồn:** Kế hoạch Đợt 6 (T2, T3); ADR-0014, ADR-0023 (phương án B), ADR-0034 (quan sát, DR); HANDOFF §5b

## Context
- Terraform có `envs/dev` và `envs/staging` (main.tf giống hệt), pipeline `deploy-staging.yml` build → migrate → deploy 100 % → smoke.
  Chưa có production; HCL chưa từng chạy `terraform validate` thật.
- Production cần: không mất dữ liệu khi một zone lỗi, không phát hành bản chưa chạy ở staging, giảm vùng ảnh hưởng của bản lỗi,
  phát hiện cấu hình/credential sai trước khi đổi schema DB.
- Nhiều nhà cung cấp (OAuth, eSMS/ZNS, cổng thanh toán, MISA, AI, Speech) – lỗi credential thường chỉ lộ khi người dùng gặp.

## Decision
1. **`envs/production`** dùng chung `main.tf` với dev/staging (khác biệt chỉ ở `variables.tf`/tfvars; `scripts/validate.sh` báo
   lỗi nếu lệch). Biến mới cho cả ba: `postgres_high_availability`, `payment_providers`, `einvoice_provider`. Mặc định production:
   Postgres GP D2ds_v5 **HA zone-redundant**, PITR 35 ngày geo-redundant; Redis **Standard C1**; api/worker/web ≥ 2 replica;
   AI live, Speech Azure, VNPay/MoMo/ZaloPay, MISA; DNS `app/api/cms.<zone>`; production quản lý zone settings + WAF của zone
   (áp cả host staging).
2. **Đẩy image, không build lại**: `deploy-production.yml` chỉ chạy tay với tag `v*` đã có lần *Deploy staging* thành công cùng
   commit; api/cms dùng đúng `sha-<commit>`; chỉ build lại web (NEXT_PUBLIC_* production, `NEXT_PUBLIC_UI_LOCALES=vi,en`).
3. **ops:check là cổng**: job Container Apps `<prefix>-opscheck` (image api, cùng env/secret với api, `node dist/provider-check.js
   --json`) chạy với image mới **trước** migration (preflight) và sau promote; ở staging chạy sau smoke, chưa chặn.
4. **Canary theo revision** (ACA Multiple revision): `aca.sh app-canary` ghim 100 % vào revision cũ, tạo revision mới, khi healthy
   chia `canary_percent` (10/25/50 %); `canary-check` theo dõi health và tỉ lệ 5xx (App Insights, ngưỡng 1 %) trong 5–30 phút;
   `promote` (duyệt lần 2) chuyển 100 %, cập nhật worker (Single revision), tắt revision cũ; lỗi ở bất kỳ bước nào sau canary →
   job rollback đưa traffic về revision trước. Hai lần duyệt ở environment `production` (≥ 2 reviewer, không tự duyệt).
5. Migration bắt buộc **tương thích ngược** (expand → contract) vì revision cũ vẫn phục vụ trong canary; DB không rollback tự động.

## Consequences
- (+) Bản lên production là bản đã chạy ở staging; lỗi cấu hình/credential dừng trước khi đổi schema; bản lỗi chỉ ảnh hưởng ≤ 50 %
  traffic trong vài phút; rollback một bước.
- (+) Lần đầu kiểm `terraform fmt` + `validate` thật (1.13.5) cho cả ba môi trường; `.terraform.lock.hcl` được commit.
- (−) Chi phí production ước tính ≈ 700–1.100 USD/tháng (README Terraform) – cần duyệt trước apply.
- (−) Canary chia theo request, không theo người dùng: một người có thể gặp hai phiên bản giữa các request (web/api cùng tỉ lệ
  nhưng độc lập) – chấp nhận vì API tương thích ngược; Socket.IO đã qua bus Redis (ADR-0043).
- (−) Worker không canary (không ingress): cập nhật ở promote; job phải tương thích giữa hai phiên bản API.
- (−) Kiểm 5xx cần `PRODUCTION_APPINSIGHTS_APP_ID`; thiếu thì chỉ kiểm health.
- Chưa chạy với Azure thật (chưa có subscription/ngân sách); `terraform plan` đầu tiên có thể lộ lỗi quota/tên.
