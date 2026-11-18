# Runbook: bán gói B2B – báo giá, chấp thuận, chuyển khoản, gia hạn (Đợt 6 – ADR-0052)

Ai làm: **nhân viên kinh doanh/kế toán Allingo** (vai trò admin, MFA) và **quản trị tổ chức** (org_admin). Màn hình: Admin → Billing →
Tổ chức (`/admin/billing/orgs`, nút **Báo giá**) · tổ chức: `/org/<orgId>` → tab **Báo giá & thanh toán**.

## 1. Lập và gửi báo giá
1. Admin → Billing → Tổ chức → **Báo giá** ở dòng tổ chức. Nhập số ghế, số tháng; để trống đơn giá (= giá niêm yết gói ghế, hiện
   99.000 đ/ghế/tháng – A396) và chiết khấu (= bậc: ≥ 50 ghế 10 %, ≥ 200 ghế 15 %, ≥ 12 tháng +5 %, tối đa 30 %) hoặc ghi đè theo
   thoả thuận. Phần "Xem trước" hiện tổng.
2. Chọn "Gửi ngay" (hoặc lưu nháp rồi **Gửi**): quản trị tổ chức nhận email + thông báo trong app (`b2b.quote_sent`).
3. Báo giá có hạn (mặc định 14 ngày); quá hạn job `b2b.quotes` chuyển "Hết hạn" – lập báo giá mới nếu khách cần.

## 2. Khách chấp thuận (hợp đồng điện tử)
Quản trị tổ chức nhập thông tin xuất hoá đơn (tên đơn vị, **MST**, địa chỉ, email nhận hoá đơn), tick đồng ý điều khoản B2B phiên bản
`B2B_TERMS_VERSION` → **Chấp thuận**. Hệ thống ghi người/thời điểm/phiên bản (audit `b2b.quote.accept`) và tạo **đơn hàng** của người
chấp thuận. Tải PDF báo giá/xác nhận hợp đồng ở cùng màn hình.

Đổi điều khoản: tăng `B2B_TERMS_VERSION` (Key Vault/TF) → báo giá đang chờ phải chấp thuận lại với bản mới (409 `terms_outdated`).

## 3. Thanh toán
- **Chuyển khoản** (mặc định): khách chuyển đúng số tiền với nội dung `ALLINGO <số báo giá không gạch>` tới tài khoản `B2B_BANK_*`.
  Kế toán đối chiếu sao kê → Admin → **Báo giá** → dòng "Chờ thanh toán" → nhập **mã giao dịch ngân hàng** → **Xác nhận đã nhận tiền**.
  Sai số tiền → 409 `amount_mismatch` (liên hệ khách, không xác nhận một phần). Xác nhận lặp cùng mã → không ghi trùng.
- **Online**: khách bấm "Thanh toán online" → trang đơn hàng → VNPay/MoMo/ZaloPay (hạn mức cổng có thể thấp hơn giá trị báo giá).

Sau thanh toán (tự động): ghế của tổ chức (subscription `b2b_seat`, kỳ = số tháng; báo giá gia hạn nối tiếp cuối kỳ cũ), học viên
đang học được gia hạn quyền, **hoá đơn điện tử theo MST** (pipeline hoá đơn – runbook invoices), thông báo `b2b.quote_paid`.

## 4. Gia hạn
Job `b2b.quotes` tạo **báo giá gia hạn** 30 ngày (`B2B_RENEWAL_DAYS`) trước khi ghế hết hạn (cùng số ghế/kỳ/đơn giá/chiết khấu của báo
giá gốc) và gửi cho quản trị tổ chức. Muốn đổi số ghế: huỷ báo giá gia hạn, lập báo giá mới. Cấp ghế tay (`Cấp seat`) vẫn dùng cho
hợp đồng ký ngoài hệ thống – khi đó job không tạo báo giá gia hạn trùng (đã có kỳ nối tiếp).

## 5. Sự cố
| Tình huống | Xử lý |
| --- | --- |
| Đã xác nhận nhưng ghế chưa tăng | Xem outbox `order.paid` / `b2b_quote.paid` (runbook queues-dlq); listener chạy lại idempotent |
| Khách chuyển khoản sau khi báo giá/đơn hết hạn | Vẫn xác nhận được trên đơn cũ (đơn `expired` được chấp nhận) – ghế cấp theo báo giá đó, báo giá chuyển `paid` |
| Cần huỷ báo giá đã chấp thuận chưa trả | **Huỷ báo giá** – đơn chưa trả bị huỷ theo |
| Hoàn tiền B2B | Theo runbook payments (hoàn tay) – chưa có luồng thu hồi ghế tự động |
