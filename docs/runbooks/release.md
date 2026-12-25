# Runbook: phát hành `v1.0.0` – ra mắt chính thức (năm ra mắt miễn phí – ADR-0055)

Thứ tự đề xuất – mỗi bước cần chủ dự án đồng ý (push, cấu hình repo, chi phí cloud). Liên quan: [deploy-staging](deploy-staging.md),
[deploy-production](deploy-production.md), [credentials](credentials.md), [load-test](load-test.md), [beta-ops](beta-ops.md),
`CHANGELOG.md`.

## 1. Đưa mã lên GitHub (chưa làm – chờ đồng ý)

Các nhánh cục bộ **xếp chồng** từ `main` (C4 → … → Đợt 6), mỗi gói một nhánh `feat/<module>-<slug>`; nhánh sau chứa nhánh trước.
`git for-each-ref --sort=committerdate refs/heads` liệt kê đúng thứ tự. Hai cách:

- **PR xếp chồng (khuyến nghị để review)**: push tất cả nhánh; PR thứ nhất `feat/grading-c4-writing → main`, PR sau có base là nhánh
  trước. Merge lần lượt (rebase-merge giữ lịch sử tuyến tính – branch protection yêu cầu linear history).
- **Một PR mỗi đợt**: PR từ nhánh cuối mỗi đợt (vd `feat/mobile-d5-expo-app`, `feat/billing-d6-b2b-sales`) – ít PR hơn, review khó hơn.

Sau khi push: CI (`ci.yml`) chạy trên từng PR. E2E vẫn `continue-on-error` cho tới khi **≥ 3 lượt xanh liên tiếp** trên `main`.

## 2. Cấu hình repo

Cần `gh` (đăng nhập tài khoản có quyền admin repo) và `jq`. Dry-run đã chạy thử ngày 18/11/2026 (in đúng 1 lệnh branch protection,
4 environment, 6 deployment-branch-policy).

```bash
infra/scripts/github-protect.sh <owner/repo> <reviewer1>,<reviewer2>           # xem trước
APPLY=1 infra/scripts/github-protect.sh <owner/repo> <reviewer1>,<reviewer2>   # áp dụng
APPLY=1 E2E_REQUIRED=1 infra/scripts/github-protect.sh …                       # khi E2E đã ổn định → bỏ continue-on-error trong ci.yml
```

Branch protection `main`: 4 job bắt buộc (lint/unit, integration + db:diff + api:diff + build, security, observability), 1 duyệt,
linear history, cấm force push. Environments: `staging-plan`, `staging` (1 reviewer), `production-plan`, `production` (≥ 2 reviewer,
không tự duyệt), chỉ tag `v*` (staging thêm `main`).

## 3. Staging

1. Bootstrap Azure + GitHub Variables/Secrets (README Terraform, deploy-staging §1) – cần subscription + ngân sách (≈ 115–200 USD/tháng).
2. Tag thử `v1.0.0-rc.1` trên `main` → *Deploy staging* (apply_infra lần đầu, bootstrap_db_roles) → smoke + job `opscheck`.
3. Credential T2 theo [credentials](credentials.md) cho tới khi `ops:check` không còn LỖI ở mục bắt buộc; rồi bỏ `continue-on-error` của
   job `opscheck` trong `deploy-staging.yml` (S224).
4. CMS: `payload migrate` (migration tới `d1_lesson_step_types` – không đổi từ Đợt 1) + `pnpm db:seed --set core` (T11).
5. Đo: Lighthouse (`lighthouse.yml` tự chạy sau deploy), k6 5.000 VU ([load-test](load-test.md)), SLO 2 tuần (dashboard API SLO).

## 4. Beta kín (T7) – bỏ qua ở v1.0 (ADR-0055)

Chủ dự án quyết định ra mắt chính thức 1.0 không qua beta kín 300 người: `ff.growth.beta_gate` giữ TẮT, mọi người đăng ký tự do,
toàn bộ tính năng miễn phí trong năm ra mắt (`ff.billing.launch_access`, hết hạn theo `ends_at`). Số liệu thay GATE-2 lấy từ
dashboard sau ra mắt. Bản dịch ja/ko/th giữ tắt (`NEXT_PUBLIC_UI_LOCALES=vi,en`) tới khi người bản ngữ duyệt.

## 5. Production

Điều kiện: hạ tầng production đã chọn – **v1.0 chạy trên một VPS (ADR-0056)**, credential thật (T2), cờ năm ra mắt bật với
`ends_at` đúng, `ff.billing.checkout` tắt. Văn bản pháp lý hiển thị bản chính thức theo quyết định chủ dự án (ADR-0055 – chưa qua
luật sư, S131).

- **VPS (mặc định v1.0):** làm [deploy-vps](deploy-vps.md) §1–§9 một lần (VPS, Cloudflare, Gmail, env, first-run, sao lưu); sau đó
  tag `v1.0.0` → workflow *Deploy VPS* (`.github/workflows/deploy-vps.yml`) build image `-vps` và chạy `deploy.sh`. Sao lưu/khôi
  phục: [backup-restore-vps](backup-restore-vps.md). Push tag `v*` cũng kích hoạt *Deploy staging* (Azure) – tắt workflow đó trong
  Settings → Actions nếu không dùng staging Azure.
- **Azure (ADR-0023/0051, khi cần HA):** tag `v1.0.0` → *Deploy production* ([deploy-production](deploy-production.md)).

## 6. Sau phát hành

Cập nhật `CHANGELOG.md` (ngày phát hành), `docs/HANDOFF.md`, số liệu trong `CLAUDE.md` (bảng/đường dẫn/prompt – cần chủ dự án duyệt).
