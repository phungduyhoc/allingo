# ADR-0052: Bán gói B2B bằng báo giá ghế – hợp đồng điện tử, đơn của người chấp thuận, chuyển khoản do nhân viên xác nhận

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-18
- **Nguồn:** Kế hoạch Đợt 6 ("Bán gói B2B – báo giá, hợp đồng, hoá đơn tổ chức"); SPEC-ISSUES S204; ADR-0045 (B2B, RLS, ghế), ADR-0012
  (webhook-first), ADR-0030 (hoá đơn điện tử)

## Context
- Đợt 3: ghế = subscription `b2b_seat` của tổ chức, chỉ admin Allingo cấp tay (`POST /admin/orgs/{orgId}/seats`) – không có luồng
  bán: báo giá, chấp thuận, thanh toán, hoá đơn theo MST tổ chức, gia hạn.
- `billing.orders`/`subscriptions`/`credit_ledger` có RLS theo `org_id` (S124). Luồng thanh toán, đối soát, hoá đơn, hết hạn đơn đọc
  `billing.orders` **không** đặt ngữ cảnh RLS → dưới vai trò `allingo_app` (production) đơn có `org_id` là vô hình với các luồng này.
- Khách B2B ở VN thường trả bằng **chuyển khoản** theo hoá đơn; giá trị lớn vượt hạn mức ví/cổng.

## Decision
1. **Báo giá** `billing.b2b_quotes` (migration 0021, RLS theo org_id): nhân viên lập (`draft`) → gửi (`sent`, thông báo quản trị tổ
   chức) → quản trị tổ chức **chấp thuận** (`accepted`) kèm thông tin xuất hoá đơn (tên đơn vị, MST 10 hoặc 10-3 số, địa chỉ, email)
   + phiên bản điều khoản B2B (`B2B_TERMS_VERSION`, gửi sai → 409 `terms_outdated`) + người/thời điểm → đó là **hợp đồng điện tử**
   (click-wrap, audit); → `paid` khi đơn đã trả; `expired`/`cancelled`. Tổng = ghế × tháng × đơn giá − chiết khấu (làm tròn đồng); đơn
   giá mặc định = giá niêm yết gói `b2b_seat`, chiết khấu mặc định theo bậc (A396), nhân viên ghi đè được.
2. **Đơn hàng của người chấp thuận, `org_id` NULL**: chấp thuận tạo `billing.orders` (gói `b2b_seat`, quantity = ghế, tổng = báo
   giá, `buyer_info` doanh nghiệp, hạn thanh toán = hạn báo giá, idempotency `b2b-quote:<id>`). Nhờ vậy thanh toán qua cổng
   (`/orders/{id}/pay`), webhook, đối soát, hoá đơn MISA theo MST, hết hạn đơn chạy **nguyên luồng B2C** – không phải sửa RLS của các
   luồng đó. Liên kết tổ chức nằm ở báo giá (có RLS). `POST /orders` vẫn từ chối gói `b2b_seat` (chỉ qua báo giá).
3. **Chuyển khoản**: nhân viên xác nhận `POST /admin/orders/{orderId}/confirm-transfer` (mã giao dịch ngân hàng = `provider_txn_id`
   của payment `bank_transfer` → idempotent theo UNIQUE; số tiền phải đúng tổng) – dùng chung `markPaid` với webhook (tách ra từ
   `PaymentsService.confirm`): đơn `paid` → outbox `order.paid`.
4. **Cấp ghế sau thanh toán**: `FulfillmentService` không cấp quyền cá nhân cho đơn `b2b_seat`; `B2BQuotesListener` (local + outbox
   `order.paid`) gọi `B2BQuotesService.fulfillPaidOrder` trong ngữ cảnh RLS `service`: subscription ghế của tổ chức (báo giá gia hạn
   bắt đầu ở cuối kỳ được gia hạn), gia hạn quyền học viên hiện có tới hạn mới, báo giá `paid`, outbox `b2b_quote.paid` → thông báo.
5. **Gia hạn ghế (S204)**: job `b2b.quotes` (giờ một lần): báo giá `sent`/`accepted` quá hạn → `expired`; subscription ghế hết hạn trong
   `B2B_RENEWAL_DAYS` (30) ngày, chưa có kỳ nối tiếp và chưa có báo giá gia hạn mở → **báo giá gia hạn** đã gửi (cùng ghế/kỳ/đơn giá/
   chiết khấu của báo giá gốc). Unique index một báo giá gia hạn mở / subscription. Không tự trừ tiền (không lưu thẻ doanh nghiệp).
6. **PDF** `GET /orgs/{orgId}/quotes/{quoteId}/pdf`: báo giá / xác nhận hợp đồng một trang (PDF tối giản, chữ không dấu như hoá đơn
   giả lập) – thông tin người mua, điều khoản đã chấp thuận, hướng dẫn chuyển khoản.
7. **Quyền**: quản trị tổ chức xem/chấp thuận/tải PDF (giáo viên/học viên 403, không là thành viên 404); nhân viên Allingo (admin/
   superadmin, MFA) lập/gửi/huỷ/xác nhận; nhân viên không chấp thuận thay tổ chức.

## Consequences
- (+) Bán B2B trọn vòng không sửa luồng thanh toán/hoá đơn đã kiểm; RLS tổ chức giữ ở báo giá; test integration chạy bằng `allingo_app`.
- (+) Thanh toán qua cổng vẫn dùng được cho báo giá nhỏ (cùng đơn).
- (−) Đơn B2B thuộc người chấp thuận: quản trị khác của tổ chức không thấy đơn ở "Đơn hàng của tôi" (thấy trạng thái qua báo giá).
- (−) Chưa đối soát sao kê ngân hàng tự động – nhân viên nhập mã giao dịch (S227).
- (−) Điều khoản B2B mới là bản tóm tắt trên trang báo giá; văn bản đầy đủ chờ luật sư (T6). PDF không dấu.
- (−) Bảng giá B2B chính thức chưa có – đơn giá/chiết khấu mặc định là giả định (A396).
