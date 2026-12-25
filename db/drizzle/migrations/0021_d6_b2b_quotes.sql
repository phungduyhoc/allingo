-- Migration 0021 (spec v1.1 – Đợt 6, S204): billing.b2b_quotes – báo giá ghế B2B (nhân viên Allingo lập, quản trị tổ chức chấp
-- thuận kèm thông tin xuất hoá đơn theo MST = hợp đồng điện tử), liên kết đơn hàng (đơn của người chấp thuận – org_id NULL để luồng
-- thanh toán/hoá đơn dùng chung) và subscription ghế khi đã thanh toán; báo giá gia hạn trỏ subscription được gia hạn. RLS theo org_id.
-- KHÔNG sửa tay sau khi phát hành; thay đổi tiếp theo = migration mới + cập nhật docs/spec/allingo-schema.sql.

CREATE TABLE billing.b2b_quotes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES iam.organizations(id) ON DELETE CASCADE,
  number          text NOT NULL UNIQUE,
  status          text NOT NULL DEFAULT 'draft',
  seats           integer NOT NULL,
  months          integer NOT NULL,
  unit_price      numeric(14,2) NOT NULL,
  discount_pct    numeric(5,2) NOT NULL DEFAULT 0,
  subtotal        numeric(14,2) NOT NULL,
  discount        numeric(14,2) NOT NULL DEFAULT 0,
  total           numeric(14,2) NOT NULL,
  currency        char(3) NOT NULL DEFAULT 'VND',
  valid_until     timestamptz NOT NULL,
  notes           text,
  renewal_of      uuid REFERENCES billing.subscriptions(id) ON DELETE SET NULL,
  terms_version   text,
  buyer           jsonb,
  created_by      uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  sent_at         timestamptz,
  accepted_by     uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  accepted_at     timestamptz,
  order_id        uuid UNIQUE REFERENCES billing.orders(id),
  subscription_id uuid REFERENCES billing.subscriptions(id) ON DELETE SET NULL,
  paid_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT b2b_quotes_status_check CHECK (status IN ('draft','sent','accepted','paid','expired','cancelled')),
  CONSTRAINT b2b_quotes_seats_check CHECK (seats BETWEEN 1 AND 100000),
  CONSTRAINT b2b_quotes_months_check CHECK (months BETWEEN 1 AND 36)
);
--> statement-breakpoint
CREATE INDEX ix_b2b_quotes_org ON billing.b2b_quotes(org_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX ix_b2b_quotes_open ON billing.b2b_quotes(valid_until) WHERE status IN ('sent','accepted');
--> statement-breakpoint
CREATE UNIQUE INDEX ux_b2b_quotes_renewal ON billing.b2b_quotes(renewal_of) WHERE renewal_of IS NOT NULL AND status IN ('draft','sent','accepted');
--> statement-breakpoint
CREATE TRIGGER trg_b2b_quotes_updated BEFORE UPDATE ON billing.b2b_quotes FOR EACH ROW EXECUTE FUNCTION ops.set_updated_at();
--> statement-breakpoint
ALTER TABLE billing.b2b_quotes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY org_scope_b2b_quotes ON billing.b2b_quotes
  USING (current_setting('app.role', true) IN ('admin','superadmin','service') OR org_id::text = current_setting('app.org_id', true))
  WITH CHECK (current_setting('app.role', true) IN ('admin','superadmin','service') OR org_id::text = current_setting('app.org_id', true));
