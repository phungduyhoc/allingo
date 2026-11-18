-- Migration 0018 (spec v1.1 – Đợt 5, ADR-0049): learn.voice_sessions – phiên voice realtime (LiveKit + Gemini Live), hạn mức
-- phút voice_minutes. Bảng mới, chưa có dữ liệu.
-- KHÔNG sửa tay sau khi phát hành; thay đổi tiếp theo = migration mới + cập nhật docs/spec/allingo-schema.sql.

CREATE TABLE learn.voice_sessions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES iam.users(id) ON DELETE CASCADE,
  program_code   text NOT NULL REFERENCES catalog.programs(code),
  scenario       text NOT NULL,
  status         text NOT NULL DEFAULT 'created',
  provider       text NOT NULL,
  room           text NOT NULL UNIQUE,
  max_seconds    integer NOT NULL,
  started_at     timestamptz,
  ended_at       timestamptz,
  billed_seconds integer,
  billed_minutes integer,
  end_reason     text,
  usage          jsonb NOT NULL DEFAULT '{}',
  ai_task_id     uuid,
  expires_at     timestamptz NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT voice_sessions_status_check CHECK (status IN ('created','active','ended','expired','failed')),
  CONSTRAINT voice_sessions_provider_check CHECK (provider IN ('livekit','mock')),
  CONSTRAINT voice_sessions_scenario_check CHECK (scenario IN ('free_talk','ielts_part1','ielts_part2','ielts_part3','toeic_q11','mock_examiner'))
);
--> statement-breakpoint
CREATE INDEX ix_voice_sessions_user ON learn.voice_sessions(user_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX ix_voice_sessions_open ON learn.voice_sessions(expires_at) WHERE status IN ('created','active');
