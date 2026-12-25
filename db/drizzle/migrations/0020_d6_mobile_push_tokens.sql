-- Migration 0020 (spec v1.1 – Đợt 6, S216): ops.mobile_push_tokens – token Expo push của app mobile (iOS/Android).
-- Tách khỏi ops.push_subscriptions (Web Push VAPID bắt buộc endpoint + p256dh/auth). Token duy nhất toàn hệ thống: đăng nhập
-- người khác trên cùng máy → token chuyển sang người dùng mới. Xoá khi Expo báo DeviceNotRegistered hoặc xoá tài khoản.
-- KHÔNG sửa tay sau khi phát hành; thay đổi tiếp theo = migration mới + cập nhật docs/spec/allingo-schema.sql.

CREATE TABLE ops.mobile_push_tokens (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES iam.users(id) ON DELETE CASCADE,
  token           text NOT NULL UNIQUE,
  platform        text NOT NULL,
  app_version     text,
  locale          text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  last_success_at timestamptz,
  failure_count   smallint NOT NULL DEFAULT 0,
  CONSTRAINT mobile_push_tokens_platform_check CHECK (platform IN ('ios','android'))
);
--> statement-breakpoint
CREATE INDEX ix_mobile_push_tokens_user ON ops.mobile_push_tokens(user_id);
--> statement-breakpoint
CREATE TRIGGER trg_mobile_push_tokens_updated BEFORE UPDATE ON ops.mobile_push_tokens FOR EACH ROW EXECUTE FUNCTION ops.set_updated_at();
