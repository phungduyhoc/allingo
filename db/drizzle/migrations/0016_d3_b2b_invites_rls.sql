-- Migration 0016 (spec v1.1 – Đợt 3, B2B): lời mời vào tổ chức (iam.org_invites) + RLS cho 3 bảng billing có org_id (S124/T8)
-- + index phục vụ seat/giao bài. Hàng billing của cá nhân (org_id NULL) không bị giới hạn bởi policy (luồng B2C lọc theo user_id ở
-- service như trước); hàng của tổ chức chỉ thấy/ghi khi app.org_id khớp hoặc app.role thuộc admin/superadmin/service.
-- KHÔNG sửa tay sau khi phát hành; thay đổi tiếp theo = migration mới + cập nhật docs/spec/allingo-schema.sql.

CREATE TABLE iam.org_invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES iam.organizations(id) ON DELETE CASCADE,
  email       citext NOT NULL,
  role        iam.org_role NOT NULL,
  class_id    uuid REFERENCES iam.classes(id) ON DELETE SET NULL,
  token_hash  text NOT NULL UNIQUE,
  invited_by  uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  status      text NOT NULL DEFAULT 'pending',
  expires_at  timestamptz NOT NULL,
  accepted_by uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT org_invites_status_check CHECK (status = ANY (ARRAY['pending'::text, 'accepted'::text, 'revoked'::text]))
);
--> statement-breakpoint
CREATE UNIQUE INDEX ux_org_invites_pending ON iam.org_invites (org_id, email) WHERE status = 'pending';
--> statement-breakpoint
CREATE INDEX ix_org_invites_class ON iam.org_invites (class_id) WHERE status = 'pending';
--> statement-breakpoint
ALTER TABLE iam.org_invites ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY org_scope_invites ON iam.org_invites
  USING (current_setting('app.role', true) IN ('admin','superadmin','service') OR org_id::text = current_setting('app.org_id', true))
  WITH CHECK (current_setting('app.role', true) IN ('admin','superadmin','service') OR org_id::text = current_setting('app.org_id', true));
--> statement-breakpoint
-- migration-guard: allow index trên bảng giao bài B2B chưa có dữ liệu ở môi trường nào (chưa có endpoint ghi trước Đợt 3)
CREATE INDEX ix_assignments_class ON learn.assignments (class_id, created_at DESC);
--> statement-breakpoint
-- migration-guard: allow index trên bảng nộp bài giao B2B chưa có dữ liệu ở môi trường nào (chưa có endpoint ghi trước Đợt 3)
CREATE INDEX ix_assignment_submissions_user ON learn.assignment_submissions (user_id);
--> statement-breakpoint
-- migration-guard: allow index một phần trên subscription của tổ chức (org_id NOT NULL – chưa có hàng nào trước Đợt 3, index rỗng)
CREATE INDEX ix_subscriptions_org_status ON billing.subscriptions (org_id, status) WHERE org_id IS NOT NULL;
--> statement-breakpoint
ALTER TABLE billing.orders ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE billing.subscriptions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE billing.credit_ledger ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY org_scope_orders ON billing.orders
  USING (org_id IS NULL OR current_setting('app.role', true) IN ('admin','superadmin','service') OR org_id::text = current_setting('app.org_id', true))
  WITH CHECK (org_id IS NULL OR current_setting('app.role', true) IN ('admin','superadmin','service') OR org_id::text = current_setting('app.org_id', true));
--> statement-breakpoint
CREATE POLICY org_scope_subscriptions ON billing.subscriptions
  USING (org_id IS NULL OR current_setting('app.role', true) IN ('admin','superadmin','service') OR org_id::text = current_setting('app.org_id', true))
  WITH CHECK (org_id IS NULL OR current_setting('app.role', true) IN ('admin','superadmin','service') OR org_id::text = current_setting('app.org_id', true));
--> statement-breakpoint
CREATE POLICY org_scope_credit_ledger ON billing.credit_ledger
  USING (org_id IS NULL OR current_setting('app.role', true) IN ('admin','superadmin','service') OR org_id::text = current_setting('app.org_id', true))
  WITH CHECK (org_id IS NULL OR current_setting('app.role', true) IN ('admin','superadmin','service') OR org_id::text = current_setting('app.org_id', true));
