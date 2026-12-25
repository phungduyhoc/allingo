# Runbook: đo tải "Ngày thi" trên staging (k6 5.000 VU / 30 phút – T3)

Script: `tests/load/exam-day.js` (kịch bản trộn: 60 % làm đề Exam Mode, 20 % xem lại + giải thích AI, 10 % dashboard, 10 % catalog),
`tests/load/attempt-flow.js` (một luồng làm đề), `tests/load/seed-big.ts` (tạo người dùng + token). Ngưỡng nghiệm thu (S11):
p95 `PUT /answers` < 200 ms, `POST /submit` < 800 ms, `GET /review` < 400 ms, explain (cache) < 500 ms, lỗi < 0,1 %; CPU DB < 70 %.

## 1. Vì sao không chạy từ GitHub Actions

5.000 VU cần ~8 vCPU / 16 GB cho máy sinh tải, và `seed-big.ts` ghi thẳng DB (Postgres staging chỉ có địa chỉ private trong VNet).
Runner GitHub (2 vCPU, ngoài VNet) không đủ và không tới được DB → dùng **một VM tạm trong VNet staging**, xoá sau khi đo.

## 2. Các bước

```bash
RG=allingo-staging-rg
# VM tạm (D8s_v5, Ubuntu) trong subnet private-endpoints của VNet staging – không IP công khai, vào bằng az ssh/Bastion
az vm create -g $RG -n loadgen --image Ubuntu2404 --size Standard_D8s_v5 --vnet-name allingo-staging-vnet \
  --subnet snet-pe --public-ip-address "" --admin-username azureuser --generate-ssh-keys
# Trên VM: Node LTS + pnpm + k6 (theo hướng dẫn chính thức), clone repo ở đúng tag cần đo, pnpm i
# seed-big: 20.000 người dùng load+N@load.allingo.test (50 % Pro) + lịch sử bài làm; JWT ký bằng AUTH_SECRET của staging (4 giờ)
export LOAD_DATABASE_URL=$(az keyvault secret show --vault-name <kv> -n database-url-migrate --query value -o tsv)
export AUTH_SECRET=$(az keyvault secret show --vault-name <kv> -n auth-secret --query value -o tsv)
SCALE=full pnpm --filter @allingo/db exec tsx ../tests/load/seed-big.ts      # → tests/load/.out/tokens.json
# Lần đo sau (JWT hết hạn): TOKENS_ONLY=1 pnpm --filter @allingo/db exec tsx ../tests/load/seed-big.ts
ulimit -n 250000
k6 run -e BASE=https://api-staging.allingo.vn/v1 -e TOKENS=tests/load/.out/tokens.json --summary-export=summary.json tests/load/exam-day.js
```

Trong lúc chạy: dashboard Grafana "API SLO", "Hạ tầng" (CPU/kết nối Postgres, bộ nhớ Redis), "Hàng đợi" (độ trễ grading).
Tạm nâng giới hạn rate limit của staging cho IP VM (`RATE_LIMIT_ALLOWLIST`) và rule Cloudflare nếu đi qua hostname công khai
(hoặc gọi FQDN nội bộ của API trong environment).

## 3. Sau khi đo

1. Lưu `summary.json` + ảnh dashboard vào `docs/perf/report-<ngày>.md` (mẫu `report-S11.md`: trước/sau, ngưỡng, kết luận).
2. Xoá dữ liệu sinh tải: người dùng `load+N@load.allingo.test` (seed-big tự xoá bản cũ trước khi tạo; xoá hẳn: `delete from iam.users where email like 'load+%@load.allingo.test'` + `billing.credit_balances` như trong script). Đặt lại `unset LOAD_DATABASE_URL AUTH_SECRET`.
3. Xoá VM: `az vm delete -g $RG -n loadgen --yes` (+ disk, NIC).
4. Khôi phục `RATE_LIMIT_ALLOWLIST`, rule Cloudflare.
