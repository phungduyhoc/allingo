# Runbook: deploy production (Azure Container Apps – ADR-0023, ADR-0051)

Pipeline: `.github/workflows/deploy-production.yml` · tiện ích: `infra/scripts/aca.sh` · IaC: `infra/terraform/envs/production` ·
secret: [secrets.md](./secrets.md) · credential: [credentials.md](./credentials.md) · staging: [deploy-staging.md](./deploy-staging.md).

```
verify (tag v*, staging đã deploy thành công commit này, image api/cms sha-<commit> có sẵn)
 ├─► build-web (NEXT_PUBLIC_* production, NEXT_PUBLIC_UI_LOCALES=vi,en)
 └─► terraform-plan ─► terraform-apply* ─► preflight (job opscheck – image mới, cấu hình production)
     ─► migrate [DUYỆT 1] ─► canary (api/web/cms nhận 10–50 %) ─► canary-check (5–30 phút: health + 5xx ≤ 1 %)
     ─► promote [DUYỆT 2] (100 %, worker, tắt revision cũ) ─► smoke + opscheck
 rollback tự chạy nếu canary / canary-check / promote / smoke lỗi → 100 % về revision trước
 * chỉ khi chạy với apply_infra = true (cần duyệt)
```

Khác staging: **không build lại** api/cms (dùng đúng image đã chạy trên staging), canary trước khi chuyển hết traffic, hai lần
duyệt (environment `production`: ≥ 2 reviewer, không tự duyệt), ops:check trước migration.

```bash
RG=allingo-production-rg
P=allingo-production          # $P-api, $P-worker, $P-web, $P-cms, $P-meili, $P-otel, job $P-migrate, $P-dbtools, $P-opscheck
API=https://api.allingo.vn; APP=https://app.allingo.vn; CMS=https://cms.allingo.vn
```

## 1. Điều kiện trước lần đầu

1. **ADR-0023 được chấp thuận** (pháp chế kết luận lưu trữ dữ liệu – NĐ 53/2022). Chưa chấp thuận → không apply production.
2. Ngân sách production đã duyệt (README Terraform – mục chi phí; HA Postgres + Redis Standard + ≥ 2 replica).
3. Bootstrap như staging (README Terraform): state key `allingo/production.tfstate`, app registration riêng
   `gh-allingo-production` (federated credential `environment:production-plan` và `environment:production`), vai trò
   Contributor + User Access Administrator **chỉ trên RG production**, token Cloudflare, Origin CA cho `app/api/cms.<zone>`.
4. GitHub Environments: `production-plan` (không reviewer, chỉ tag `v*`), `production` (Required reviewers ≥ 2, *Prevent
   self-review*, chỉ tag `v*`). Variables/secrets theo comment đầu `deploy-production.yml`.
5. Zone dùng chung với staging: production quản lý zone settings + WAF (`cloudflare_manage_* = true`,
   `cloudflare_waf_extra_hosts` = host staging) → **đặt `false` cả hai trong `TFVARS_STAGING`** trước khi apply production.
6. Credential thật trong Key Vault production (secrets.md, credentials.md): OAuth, eSMS/ZNS, cổng thanh toán (không sandbox),
   MISA (không testapi), khoá AI, Azure Speech, SMTP, Sentry, khoá mã hoá riêng (`MFA_ENCRYPTION_KEY`, `INTEGRATION_ENCRYPTION_KEY`…).

## 2. Phát hành một phiên bản

1. Tag trên `main` (vd `v0.9.0-beta`) → *Deploy staging* chạy tự động; kiểm staging (smoke, E2E tay, ops:check).
2. Actions → *Deploy production* → *Run workflow*: `version = v0.9.0-beta` (lần đầu `apply_infra = true`, `bootstrap_db_roles = true`).
3. **Duyệt 1 (migrate)**: đọc summary *Terraform plan* (không có destroy/replace ngoài dự kiến) + kết quả *Preflight*.
   Migration phải tương thích ngược – revision cũ vẫn nhận ≥ 50 % traffic trong canary.
4. Canary chạy tự động; xem summary *Theo dõi canary* (health, 5xx). Lỗi → job *Rollback* tự đưa traffic về revision trước.
5. **Duyệt 2 (promote)**: xem dashboard Grafana "API SLO" (p95, lỗi theo route) trong lúc canary, rồi duyệt.
6. Sau *Smoke + ops:check*: theo dõi 30 phút (alert on-call – runbook on-call.md).

## 3. Rollback

- Tự động: job *Rollback* (traffic api/web/cms về revision trước; worker chỉ đổi nếu promote đã chạy – xem summary).
- Tay: `bash infra/scripts/aca.sh rollback $RG $P-<app> <revision trước>` (tên trong summary *Canary*/*Promote*);
  worker: `bash infra/scripts/aca.sh rollback $RG $P-worker <revision trước>`.
- DB **không** rollback tự động: migration expand → contract nên revision cũ chạy được với schema mới. Cần quay dữ liệu →
  runbook restore.md (PITR 35 ngày, geo-redundant).

## 4. Khác biệt cấu hình production (envs/production/variables.tf)

| Hạng mục | staging | production |
| --- | --- | --- |
| Postgres | B1ms, HA tắt, PITR 30 ngày | GP D2ds_v5, **HA zone-redundant**, PITR 35 ngày, geo-redundant |
| Redis | Basic C0 | **Standard C1** (primary + replica) |
| Replica (api/worker/web/cms) | 1/1/1/1 | **2/2/2/1** (tối đa 10/4/6/2) |
| Meilisearch | 0.5 vCPU/1 GiB | 1 vCPU/2 GiB |
| AI / Speech / thanh toán / hoá đơn | mock (tuỳ chọn) | live / azure / vnpay,momo,zalopay / misa |
| DNS | `*-staging.<zone>` | `app/api/cms/media.<zone>` |
| Ngôn ngữ giao diện | vi,en (+ ja/ko/th thử) | `NEXT_PUBLIC_UI_LOCALES=vi,en` tới khi bản dịch được duyệt |

## 5. Sự cố thường gặp

| Triệu chứng | Xử lý |
| --- | --- |
| *verify*: "Chưa có lần Deploy staging thành công" | Deploy staging cho đúng tag trước; không bỏ qua bước này |
| *preflight* lỗi | Xem log job `$P-opscheck` (JSON) – thường thiếu secret Key Vault hoặc khoá sandbox/test ở production |
| Revision canary không healthy | `aca.sh` tự tắt revision mới, traffic vẫn 100 % bản cũ; xem log revision (runbook deploy-staging §4) |
| 5xx vượt 1 % trong canary | Rollback tự chạy; tra lỗi trong Sentry/App Insights theo `trace_id` |
| Promote chờ duyệt quá lâu | Canary vẫn chạy 10–50 % – duyệt hoặc *Cancel* rồi rollback tay |
