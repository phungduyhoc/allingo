-- Migration 0013 (spec v1.1 – C4): vòng đời bài Writing/Speaking của người học (CLAUDE.md §9 – dữ liệu cá nhân, 90/365 ngày).
-- learn.submissions.expires_at: đặt lúc nộp theo gói (Free 90 ngày, Pro 365 ngày – cùng quy tắc learn.recordings.expires_at);
-- job ops.retention_cleanup xoá bài quá hạn (cascade grading_results, phrasing_fixes, pronunciation_scores, error_log_entries).
-- NULL (dữ liệu cũ/hệ thống) = không tự xoá. Xoá theo yêu cầu (iam.deletion_requests) vẫn đi qua PersonalDataRegistry.
-- KHÔNG sửa tay sau khi phát hành; thay đổi tiếp theo = migration mới + cập nhật docs/spec/allingo-schema.sql.

ALTER TABLE learn.submissions ADD COLUMN expires_at timestamptz;
--> statement-breakpoint
-- migration-guard: allow index một phần trên cột expires_at vừa thêm ở trên (mọi hàng NULL → index rỗng, tạo tức thì; không tạo trước CONCURRENTLY được)
CREATE INDEX IF NOT EXISTS ix_submissions_expiry ON learn.submissions(expires_at) WHERE expires_at IS NOT NULL;
