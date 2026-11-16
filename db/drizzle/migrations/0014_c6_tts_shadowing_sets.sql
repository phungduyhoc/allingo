-- Migration 0014 (spec v1.1 – C6): bộ câu shadowing đọc bằng TTS (không có video YouTube).
-- catalog.videos.source: 'youtube' (mặc định – video dán link, tách câu theo phụ đề; GĐ sau) | 'tts' (bộ câu tự biên soạn, audio mẫu
-- sinh bằng TtsService theo từng câu); youtube_id chỉ bắt buộc với source = 'youtube'; voice = giọng TTS (Azure Neural) của bộ câu.
-- KHÔNG sửa tay sau khi phát hành; thay đổi tiếp theo = migration mới + cập nhật docs/spec/allingo-schema.sql.

ALTER TABLE catalog.videos ALTER COLUMN youtube_id DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE catalog.videos ADD COLUMN source text NOT NULL DEFAULT 'youtube';
--> statement-breakpoint
ALTER TABLE catalog.videos ADD COLUMN voice text;
--> statement-breakpoint
-- migration-guard: allow CHECK trên bảng videos chưa có dữ liệu ở môi trường nào (chưa có endpoint ghi video trước C6)
ALTER TABLE catalog.videos ADD CONSTRAINT videos_source_check CHECK (source = ANY (ARRAY['youtube'::text, 'tts'::text]) AND (source = 'tts' OR youtube_id IS NOT NULL));
