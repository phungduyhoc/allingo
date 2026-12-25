# ADR-0055: Ra mắt chính thức 1.0 – năm ra mắt miễn phí toàn bộ tính năng

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-20
- **Nguồn:** Chủ dự án yêu cầu "đổi thành bản chính thức, không còn là bản beta; triển khai miễn phí các gói đầy đủ tính năng cho
  người dùng trải nghiệm; sau 1 năm sẽ nâng cấp và triển khai thu phí theo gói". Kế hoạch đã duyệt ngày 20/11/2026. Thay phần beta
  kín của GATE-2 (ADR-0036/kế hoạch phát hành `docs/runbooks/release.md`) và phần bán gói của S7–S8 trong năm đầu.

## Context
- Allingo chưa từng phát hành: không có tag, CHANGELOG ghi `0.9.0-beta` "chưa phát hành". GATE-2 "chưa đủ điều kiện" vì chưa có
  beta kín 300 người.
- Gói Free/Pro, credit, quota, thanh toán VNPay/MoMo/ZaloPay, hoá đơn MISA và báo giá B2B đã có đủ mã và test, nhưng giá vẫn là
  số tạm.
- App iOS/Android có nút "Mua gói" mở trang giá trên web. App Store và Google Play không cho dẫn ra ngoài mua nội dung số
  (ngoài thị trường Mỹ), nên app sẽ phải có IAP.
- Mọi quyết định cấp tính năng đi qua `EntitlementService.getContext`. Khoảng 20 service kiểm quyền qua `FeatureGateService`,
  một số service kiểm thẳng `isPro`/`planKind`.

## Decision
1. **Phiên bản 1.0.0** cho web, API, CMS, mobile và bộ cài. Không mở beta kín; cờ `ff.growth.beta_gate` giữ tắt; bỏ link
   "Beta kín" và trang `/beta`. Mã API beta giữ nguyên, nằm sau cờ.
2. **Năm ra mắt** bằng cờ công khai `ff.billing.launch_access`, `rules.config = { ends_at, plan_kind, reference_plan,
   monthly_credits, org_seats }`. Mặc định `ends_at` = 30/11/2027 23:59 (+07:00), một mốc chung cho mọi người. Thiếu config thì
   lấy env `LAUNCH_ACCESS_ENDS_AT`.
   - Trong năm ra mắt, `getContext` coi mọi tài khoản thật (không tính khách) là Pro:
     - tính năng = gói tham chiếu (mọi chương trình) ∪ quyền thật;
     - `planKind` lấy mức cao hơn (quota như Pro).
   - `/me/entitlements` trả `access_source = launch` và `access_ends_at`.
   - Hết hạn thì tự về Free, không cần thao tác.
3. **Credit theo mức Pro:** mỗi tháng và khi đăng ký cấp `monthly_credits` (5 000), qua ledger append-only. Quota ngày giữ như Pro
   để chặn lạm dụng. Có thể hạ mức credit bằng config cờ khi chi phí AI vượt ngân sách.
4. **Không bán hàng trong năm ra mắt:**
   - `ff.billing.checkout` tắt; chấp nhận báo giá B2B cũng tắt theo cờ này;
   - web ẩn trang giá và mọi lời mời nâng cấp, thay bằng thông báo "Miễn phí toàn bộ đến …";
   - app mobile bỏ nút mua, nên năm đầu không cần IAP;
   - mã thanh toán giữ nguyên để bật lại.
5. **B2B miễn phí:** tổ chức dùng được mà không cần báo giá hay thanh toán, giới hạn ghế theo `org_seats`.
6. **Mở cả 4 chương trình** TOEIC, IELTS, JLPT, HSK cùng luyện nói CJK (`ff.catalog.program.*`, `ff.grading.speaking_cjk` bật ở
   production). JLPT/HSK gắn nhãn "Nội dung đang hoàn thiện" (`content_status: preview`). Ngôn ngữ giao diện production giữ vi, en.
7. **Văn bản pháp lý hiển thị bản chính thức** (env `LEGAL_DOCS_STATUS`, mặc định `published`). Thêm điều khoản năm ra mắt:
   - miễn phí đến ngày kết thúc;
   - công bố giá trước ít nhất 30 ngày;
   - không tự động thu tiền;
   - dữ liệu học giữ nguyên.

## Consequences
- **Tích cực:**
  - Một chỗ quyết định, tự hết hạn, không phải tạo hàng loạt bản ghi quyền.
  - Gói trả phí và B2B bật lại chỉ bằng cờ và cấu hình.
  - App mobile qua được vòng duyệt store năm đầu mà không cần IAP.
- **Tiêu cực / rủi ro (chủ dự án chấp nhận):**
  - Chi phí AI và Azure không có doanh thu: trần khoảng $3–4/tháng cho một người dùng rất tích cực.
  - JLPT/HSK và luyện nói CJK lên production khi chưa có người bản ngữ duyệt (S231).
  - Văn bản pháp lý chưa qua luật sư (S131).
  - Bỏ qua GATE-2 (beta kín), nên không có số liệu thật trước ra mắt.
- **Việc sau năm ra mắt (riêng):**
  - chốt bảng giá;
  - bật `ff.billing.checkout`;
  - IAP cho iOS/Android (App Review 3.1.1/3.1.3(b)) và Google Play Billing;
  - thông báo người dùng trước 30 ngày;
  - quyết định cách chuyển người dùng sang Free hoặc Pro.
