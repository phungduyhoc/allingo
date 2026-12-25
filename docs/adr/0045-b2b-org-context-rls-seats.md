# ADR-0045: B2B – ngữ cảnh tổ chức + RLS thật, seat theo subscription, lời mời băm, giao bài tự hoàn thành

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-17
- **Nguồn:** Kế hoạch triển khai phần còn lại – Đợt 3 (chủ dự án duyệt 16/11/2026); CLAUDE.md §5.1, §5.6, §5.10; SPEC-ISSUES S124;
  FEATURE-STATUS nhóm J

## Context
- DDL đã có `iam.organizations`, `iam.classes`, `iam.org_memberships`, `learn.assignments`, `learn.assignment_submissions` (có RLS)
  và helper `withRls` (`SET LOCAL app.user_id/org_id/role`), nhưng API chưa dùng ở đâu. Dev/test chạy bằng owner `allingo` nên
  RLS chưa từng được kiểm thật. Ba bảng billing có `org_id` chưa bật RLS (S124).
- Spec có 6 operation B2B thiếu response/lỗi, chưa có lời mời, xem/sửa tổ chức, `GET /me/assignments`, nguồn seat, quyền của học
  viên tổ chức. Bán gói B2B (báo giá, hợp đồng, hoá đơn tổ chức) để Đợt 6 theo nguyên tắc thu phí sau cùng.

## Decision
1. **Ngữ cảnh tổ chức ở service** (`OrgAccessService`, module b2b): vai trò lấy từ `iam.org_memberships` của chính người gọi
   (`org_admin` | `teacher` | `learner`); admin/superadmin nền tảng = `platform_admin`. Không là thành viên → **404** (không lộ tồn
   tại); sai vai trò → 403 `org_role_required`; giáo viên chỉ thao tác lớp mình phụ trách → 403 `not_class_teacher`. Mọi truy vấn
   B2B chạy trong `withRls({ userId, orgId, role })` (platform admin → role `admin`; job/sự kiện → role `service`).
   `org_admin` là **khách hàng**, không phải nhân sự Allingo (bỏ khỏi STAFF ở admin users – A225).
2. **RLS thật trong kiểm thử**: `bootTestApp({ appRole: true })` cấp quyền rồi chạy API bằng `allingo_app` (NOBYPASSRLS) – các
   integration test B2B chạy toàn luồng dưới RLS. Production/staging bắt buộc API chạy bằng `allingo_app`.
3. **RLS billing (S124)**: `billing.orders`, `billing.subscriptions`, `billing.credit_ledger` bật RLS, policy USING + WITH CHECK
   `org_id IS NULL OR role ∈ {admin, superadmin, service} OR org_id = app.org_id` → dòng B2C (org_id null) không đổi hành vi.
4. **Seat = subscription của tổ chức**: `billing.subscriptions` (`org_id`, `user_id` null, plan `b2b_seat`, `seats`,
   `current_period_end`); bản active mới nhất là nguồn số seat + hạn. Seat dùng = học viên + lời mời học viên đang chờ (lời mời
   giữ chỗ). Admin Allingo cấp/gia hạn qua `POST /admin/orgs/{orgId}/seats` (ghi chú bắt buộc, audit) – tạm thay hợp đồng B2B.
5. **Quyền của học viên theo seat**: `billing.entitlements` `source = org`, `source_id = org_id`, tính năng của gói `b2b_seat`
   (như Pro), chương trình của lớp (null = mọi chương trình), hạn = hạn seat; gỡ khỏi tổ chức → hết hạn ngay; cấp seat mới → gia
   hạn mọi học viên. Quota/feature gate hiện có đọc entitlement như cũ (không nhánh B2B riêng).
6. **Lời mời** (`iam.org_invites`, migration 0016, có RLS): token 32 byte ngẫu nhiên (base64url) chỉ xuất hiện trong email, DB lưu
   **sha256**; hạn 14 ngày; một lời mời đang chờ cho mỗi (tổ chức, email); chấp nhận phải đăng nhập đúng email (khách → 403), khoá
   `FOR UPDATE` dòng tổ chức + kiểm lại seat trong cùng transaction. Thông báo `b2b.org_invite` (email + in-app nếu đã có tài khoản).
7. **Quỹ credit tổ chức**: `credit_balances.owner_type = org`; admin cấp kèm seat; org admin chia cho thành viên
   (`POST /orgs/{orgId}/credits/allocate`: ledger tổ chức −, người dùng + lý do `b2b_pool`, một transaction). Chưa trừ trực tiếp
   quỹ tổ chức khi học viên chấm bài được giao (S203).
8. **Giao bài**: `full_test` / `part_drill` (test set đã phát hành, đúng loại `full` | `part_drill`/`mini`), `lesson`, `writing` /
   `speaking` (câu lẻ) – cùng chương trình của lớp; thông báo `b2b.assignment_new`. **Tự hoàn thành** khi nhận sự kiện
   `attempt.graded` (đề), `submission.graded` (bài luyện lẻ đã chấm, khớp `question_version_id` → câu), `lesson.completed` – cả bản
   cục bộ (`local.*`) lẫn outbox, upsert `learn.assignment_submissions` (mốc hoàn thành giữ lần đầu, kết quả = lần gần nhất;
   idempotent); chỉ tính sự kiện đến sau khi giao (không quét ngược việc đã làm trước đó).
9. **Báo cáo lớp** `GET /classes/{classId}/report` (khoảng ≤ 366 ngày, `format=csv` UTF-8 BOM + CRLF): hoàn thành bài giao,
   điểm ước tính gần nhất, lượt làm, phút học, hoạt động gần nhất – tổng hợp qua API công khai của test-engine (`progressSummary`),
   không truy vấn chéo bảng.
10. **Web**: `/org` (tổ chức của tôi + tạo), `/org/{orgId}` (lớp, thành viên/lời mời, seat & credit), `/org/{orgId}/classes/{classId}`
    (học viên + mời, giao bài, báo cáo + CSV), `/assignments` + thẻ trên "Hôm nay" cho học viên, `/org-invites/{token}`, tab
    "Tổ chức" trong admin billing; biểu tượng header khi đã thuộc tổ chức, liên kết trong Cài đặt.

## Alternatives considered
- Guard/interceptor toàn cục suy `org_id` từ route: nhiều route chỉ có `classId`/`token`; service rõ ràng hơn và kiểm được vai trò
  theo lớp. Có thể gom thành decorator khi số module B2B tăng.
- Bảng seat riêng: trùng với `billing.subscriptions.seats` đã có trong DDL; dùng subscription giữ một nguồn hạn/gia hạn với billing.
- Lưu token lời mời thô: lộ DB = dùng được lời mời; băm như mã beta (ADR-0035).
- Ghi hoàn thành bằng job quét định kỳ: trễ và tốn truy vấn; nghe sự kiện sẵn có là đủ.

## Consequences
- Mọi đường đọc/ghi B2B và billing có org_id đi qua RLS; lỗi thiếu ngữ cảnh lộ ra trong test (vai trò allingo_app) thay vì
  production. Sau khi merge: `pnpm db:migrate` (0016), `pnpm db:seed --set core` (gói `b2b_seat`), API chạy bằng `allingo_app`.
- Chưa có: xoá/sửa bài giao, chuyển học viên giữa lớp, trừ thẳng quỹ credit tổ chức, bán gói B2B (S202–S205).
