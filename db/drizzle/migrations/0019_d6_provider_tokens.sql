-- Migration 0019 (spec v1.1 – Đợt 6): ops.provider_tokens – token OAuth cấp hệ thống của nhà cung cấp (Zalo OA cho ZNS OTP).
-- Refresh token Zalo dùng một lần, xoay vòng sau mỗi lần làm mới → lưu bền ở DB (Redis Basic không bền), mã hoá SecretBox.
-- KHÔNG sửa tay sau khi phát hành; thay đổi tiếp theo = migration mới + cập nhật docs/spec/allingo-schema.sql.

CREATE TABLE ops.provider_tokens (
  provider           text PRIMARY KEY,
  secret_enc         text NOT NULL,
  access_expires_at  timestamptz NOT NULL,
  refresh_expires_at timestamptz,
  bootstrap_hash     text,
  rotated_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TRIGGER trg_provider_tokens_updated BEFORE UPDATE ON ops.provider_tokens FOR EACH ROW EXECUTE FUNCTION ops.set_updated_at();
