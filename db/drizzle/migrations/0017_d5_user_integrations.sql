-- Migration 0017 (spec v1.1 – Đợt 5, ADR-0047): iam.user_integrations – tích hợp Google Calendar (token mã hoá AES-256-GCM,
-- lịch phụ "Allingo", trạng thái đồng bộ chênh lệch). Bảng mới, chưa có dữ liệu.
-- KHÔNG sửa tay sau khi phát hành; thay đổi tiếp theo = migration mới + cập nhật docs/spec/allingo-schema.sql.

CREATE TABLE iam.user_integrations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES iam.users(id) ON DELETE CASCADE,
  provider          text NOT NULL,
  status            text NOT NULL DEFAULT 'active',
  scope             text NOT NULL,
  refresh_token_enc text NOT NULL,
  access_token_enc  text,
  access_expires_at timestamptz,
  external_ref      text,
  sync_state        jsonb NOT NULL DEFAULT '{}',
  last_synced_at    timestamptz,
  last_error        text,
  connected_at      timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_integrations_user_id_provider_key UNIQUE (user_id, provider),
  CONSTRAINT user_integrations_provider_check CHECK (provider = 'google_calendar'::text),
  CONSTRAINT user_integrations_status_check CHECK (status = ANY (ARRAY['active'::text, 'error'::text, 'revoked'::text]))
);
--> statement-breakpoint
CREATE TRIGGER trg_user_integrations_updated BEFORE UPDATE ON iam.user_integrations FOR EACH ROW EXECUTE FUNCTION ops.set_updated_at();
