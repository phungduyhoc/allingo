# ADR-0047: Đồng bộ lộ trình học sang Google Calendar – OAuth code + state JWT, lịch phụ "Allingo", đồng bộ chênh lệch

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-18
- **Nguồn:** Kế hoạch triển khai phần còn lại – Đợt 5 (chủ dự án duyệt 18/11/2026); OpenAPI `POST/DELETE /integrations/google-calendar`
  (v1.0); FEATURE-STATUS #59; ADR-0032 (lộ trình), ADR-0036 (outbox), MFA S12 (mã hoá secret AES-256-GCM)

## Context
- Spec v1.0 có `POST /integrations/google-calendar {code, redirect_uri}` và `DELETE` nhưng không có trạng thái, không có cách chống
  CSRF/gắn nhầm tài khoản, DDL không có bảng lưu token. Web dùng `localePrefix: 'always'` (5 locale) – Google yêu cầu URI chuyển hướng
  đăng ký chính xác.
- Lộ trình (learning) là nguồn dữ liệu; growth (tầng 4) được gọi API công khai của learning, không đọc bảng `learn.*`.
- Đồng bộ ~21 lời gọi HTTP → phải là job (CLAUDE.md §5.5); Google có thể lỗi tạm, người dùng có thể thu hồi quyền hoặc xoá lịch.

## Decision
1. **OAuth code flow** (`access_type=offline`, `prompt=consent`, `include_granted_scopes=false`): `POST …/authorize` trả URL đồng ý
   kèm `state` = JWT HS256 (khoá dẫn xuất `AUTH_SECRET`, `sub` = người dùng, 10 phút). Google trả về **một** URI không theo locale
   `${WEB}/api/integrations/google-calendar/callback` (route handler Next, ngoài middleware next-intl) → chuyển tiếp 303
   (`Referrer-Policy: no-referrer`) sang `/{locale}/settings/integrations?gcal_code&gcal_state` → trang gửi `{code, state}` lên API
   bằng phiên đăng nhập hiện tại; API kiểm `state.sub === user.id` (400 `invalid_state`), `redirect_uri` (nếu gửi) trùng URI đăng
   ký, scope được cấp (Google cho bỏ tích từng quyền → 400 `scope_missing`, thu hồi token vừa cấp), có refresh token (400
   `no_refresh_token`). Lỗi 400 dùng `validation_failed` + `details.reason`. Khách/impersonate → 403.
2. **Scope tối thiểu** `https://www.googleapis.com/auth/calendar.app.created` (cấu hình `GOOGLE_CALENDAR_SCOPE`): Allingo tạo lịch phụ
   "Allingo" và chỉ có quyền với lịch đó – không đọc lịch khác. Ngắt kết nối = xoá cả lịch phụ + thu hồi refresh token.
3. **Lưu trữ** `iam.user_integrations` (migration 0017, growth sở hữu như `iam.referrals`): `provider` (google_calendar), `status`
   active|error|revoked, token **mã hoá AES-256-GCM** (`SecretBox` dùng chung với MFA – `shared/crypto/secret-box.ts`, khoá
   `INTEGRATION_ENCRYPTION_KEY` hoặc dẫn xuất `AUTH_SECRET`), `external_ref` = id lịch phụ, `sync_state.events` = {id sự kiện → hash
   nội dung}, `last_error` là mã (không lưu phản hồi Google). Không bao giờ trả token cho client, không log token.
4. **Mô hình sự kiện**: một sự kiện / ngày học / chương trình trong cửa sổ **21 ngày** từ hôm nay (giờ người học): bắt đầu theo giờ
   nhắc học của lộ trình (mặc định 19:00, múi giờ lộ trình/người dùng), dài = tổng phút việc còn lại (kẹp 15–240), mô tả liệt kê
   nhiệm vụ (✓ đã xong) + liên kết `/{program}/today`; ngày chỉ còn việc bỏ qua/hết hạn → xoá sự kiện. **Id sự kiện xác định**
   `allingo<program><yyyymmdd>` (base32hex) → upsert idempotent (PUT, 404 → POST với id, 409 → PUT lại; PUT khôi phục sự kiện đã huỷ).
   Sự kiện ngày đã qua giữ ở Google (lịch sử học), bỏ khỏi sổ theo dõi. Chuỗi hiển thị vi/en (ngôn ngữ khác → en, như mẫu thông báo).
   Free chỉ đồng bộ tuần hiện tại (cùng quy tắc khoá tuần của GET /me/plan); Pro đủ 21 ngày.
5. **Đồng bộ chênh lệch** (`planSync`): chỉ gọi Google khi hash đổi; sổ lưu dần sau mỗi lời gọi thành công (lỗi giữa chừng không
   mất phần đã xong). Lịch phụ bị người dùng xoá (`CalendarMissingError`) → tạo lại + đồng bộ toàn bộ. Google lỗi tạm → `status =
   error`, `last_error = google_unavailable`, job ném lỗi để BullMQ thử lại. Refresh `invalid_grant` / 401 → `status = revoked`,
   xoá access token, thông báo `growth.calendar_disconnected` (in-app + email); `POST …/sync` → 409 `reconnect_required`; kết nối lại
   giữ lịch cũ.
6. **Kích hoạt đồng bộ**: job `calendar.sync` (hàng notify) khi kết nối, khi bấm "Đồng bộ ngay" (mốc gom 5 giây), khi outbox
   `plan.generated` / `plan.adjusted` / `plan_task.completed` (trễ 30 giây, jobId theo mốc 30 giây – các thay đổi liền nhau chạy một
   lần), và job hằng đêm `calendar.sync_all` (giờ VN `CALENDAR_SYNC_HOUR_VN`) cuộn cửa sổ. `JobsService.dispatch` thêm `delayMs` và
   `removeOnComplete` – job lặp theo người dùng không bị jobId của lần đã xong chặn.
7. **Chế độ** `GOOGLE_CALENDAR_MODE=auto`: đủ `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` → Google thật (client HTTP tối giản, không
   kéo SDK googleapis); thiếu → giả lập trong process ở dev/test (`code=mock_*`, URL đồng ý trỏ thẳng về callback web), **tắt** ở
   production (GET trả `available: false`, các thao tác 503 `feature_disabled`).
8. **Xoá dữ liệu**: `PersonalDataRegistry` purger `growth.calendar` (xoá lịch ở Google + thu hồi token khi còn được, rồi xoá bản ghi);
   FK `ON DELETE CASCADE` dự phòng. Audit `integration.connected|reconnected|disconnected`.

## Alternatives considered
- Callback tại API (`GET /v1/integrations/google-calendar/callback`) – không gắn được với phiên web (cookie khác origin), dễ bị gắn nhầm
  tài khoản; state lưu Redis – cần dọn và không cần thiết khi JWT ký đủ ràng buộc người dùng + hạn.
- Scope `calendar.events` (đọc/ghi mọi lịch) – rộng hơn cần, xác minh Google khó hơn; một sự kiện cho mỗi nhiệm vụ – nhiều lời gọi,
  lịch rối; SDK `googleapis` – nặng, chỉ cần 7 lời gọi.

## Consequences
- Bật thật cần: Google Cloud project bật Calendar API, màn đồng ý OAuth khai báo scope `calendar.app.created` + URI chuyển hướng
  `${WEB}/api/integrations/google-calendar/callback`, có thể phải qua xác minh ứng dụng của Google (vài tuần) trước khi người dùng
  ngoài danh sách thử nghiệm kết nối được. Đổi `INTEGRATION_ENCRYPTION_KEY` = mọi người dùng phải kết nối lại.
- Lịch Google hiển thị theo giờ nhắc học, không theo giờ học thực tế; nhiệm vụ đổi ngày → sự kiện cập nhật sau ≤ 30 giây (hoặc
  đêm), không đồng bộ ngược từ Google về Allingo.
