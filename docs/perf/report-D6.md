# Báo cáo hiệu năng web – Đợt 6 (T9), 18/11/2026

Công cụ: `apps/web/scripts/route-js.mjs` (JS client tải lần đầu theo route, đọc client reference manifest của `next build` –
Next 16/Turbopack không còn in cột kích thước) · ngân sách `apps/web/perf-budget.json` (CI job *Integration* chạy `--check`
sau `pnpm build`) · phân tích module: `pnpm exec next experimental-analyze -o` + `next experimental-analyze export --route …`.
Lighthouse mobile trên staging: `.github/workflows/lighthouse.yml` (sau mỗi lần *Deploy staging*, trang công khai).

Build production cục bộ (WSL2, `NEXT_PUBLIC_API_URL=http://localhost:4000/v1`, không mock). "Lần đầu" = runtime + chunk của
mọi layout/page trên đường dẫn, **không** gồm chunk `next/dynamic` tải sau.

## 1. Trước / sau

| Route | Trước (raw / gzip KB) | Sau (raw / gzip KB) | Δ gzip | Ngân sách gzip |
| --- | ---: | ---: | ---: | ---: |
| Trang chủ | 877,3 / 262,1 | 877,3 / 262,1 | 0 | 268 |
| Bảng giá | 905,3 / 271,0 | 905,3 / 271,0 | 0 | 277 |
| Đăng nhập | 895,1 / 267,8 | 895,2 / 267,8 | 0 | 274 |
| Dashboard | 1.046,3 / 312,7 | 1.020,7 / 305,6 | **−7,1** | 312 |
| Hôm nay | 1.037,8 / 312,5 | 1.020,4 / 307,8 | −4,7 | 314 |
| Danh sách đề | 997,9 / 300,0 | 980,2 / 295,2 | −4,8 | 301 |
| Thống kê | 1.013,1 / 303,2 | 995,4 / 298,4 | −4,8 | 305 |
| Làm bài (Exam) | 1.112,2 / 333,5 | 1.094,4 / 328,7 | −4,8 | 335 |
| Xem lại bài | 1.084,4 / 325,4 | 1.066,6 / 320,7 | −4,7 | 327 |

Thay đổi: thân hộp thoại step-up MFA và đồng ý giọng nói (lớp `(app)`, mọi trang khu học) tải lười khi lần đầu cần
(`mfa-step-up-dialog.tsx`, `voice-consent-body.tsx` – handler vẫn đăng ký ngay); dashboard tải lười khảo sát NPS (đã dựng khi
rảnh) và hộp thoại bắt đầu đề (chỉ khi bấm). So S141 (09/11, 991 KB raw): dashboard đã tăng lại ~55 KB qua Đợt 1–5 trước khi
có ngân sách – từ nay CI chặn tăng quá ngân sách.

**25/12/2026 – mã giả lập lọt vào bản production:** build không khai báo `NEXT_PUBLIC_API_MOCK` (CI, `apps/web/Dockerfile`) không
tree-shake `src/mock/**` → mọi trang +4 KB gzip (3 trang vượt ngân sách) và thêm chunk 276 KB gzip. Sửa: `next.config.ts` luôn
inline cờ này (`env`). Sau sửa số đo về như bảng trên; ngân sách giữ nguyên.

## 2. Thành phần JS lần đầu của dashboard (bộ phân tích Turbopack, gzip ước tính, kể cả CSS)

| Thành phần | gzip KB | Ghi chú |
| --- | ---: | --- |
| Next.js + React DOM | ~214 | Khung – không giảm được |
| Zod + schema `@allingo/schemas` | ~36 + ~25 | Kiểm phản hồi API ở client (62 tệp web nhập schema lúc chạy); Zod nằm ở **layout gốc** (QueryProvider → `zod-csp`, FlagsProvider → queries) nên cả trang marketing cũng tải |
| `@formatjs/*` + `intl-messageformat` | ~9 | next-intl phân tích ICU lúc chạy |
| sonner, tailwind-merge, lucide-react | ~32 | Toast toàn cục, `cn()`, icon (đã tree-shake) |
| TanStack Query core | ~13 | |
| Mã ứng dụng (stats, plan, tutor, ui, shell…) | ~40 | |

## 3. Đòn bẩy còn lại (chưa làm – S225)

1. **Zod khỏi JS lần đầu** (~60 KB gzip mọi trang, ~20 % dashboard): chỉ kiểm schema phản hồi ở dev/test, hoặc chuyển client sang
   `zod/mini`; tách FlagsProvider/QueryProvider khỏi layout gốc cho marketing. Đụng 62 tệp + hành vi `transform`/`default` của
   schema → làm riêng, có E2E đầy đủ.
2. **Biên dịch sẵn ICU** (`next-intl` 4.14 `experimental.messages.precompile`, ~9 KB gzip + định dạng nhanh hơn): cần chuyển
   messages sang catalog do plugin nạp; hiện `@allingo/i18n` gộp sâu bản nháp ja/ko/th lúc chạy và dùng chung với app mobile.
3. **Dashboard RSC**: dữ liệu đang tải ở client (TanStack Query + cookie httpOnly của API khác origin) – chuyển sang server cần
   chuyển tiếp cookie từ Next tới API; lợi chủ yếu là LCP, không phải dung lượng JS.
4. Lighthouse mobile trên staging (workflow `lighthouse.yml`) – chưa có số thật vì chưa có staging.
