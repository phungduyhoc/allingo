-- Migration 0015 (spec v1.1 – Đợt 1, SPEC-ISSUES S176): "Dàn ý của tôi" của bài Writing (SubmissionCreate.outline).
-- learn.submissions.outline jsonb {thesis?, main_points[], conclusion?} – dữ liệu người học, theo vòng đời của bài nộp (expires_at,
-- xoá theo yêu cầu qua PersonalDataRegistry 'grading.submissions'); prompt chấm nhận dàn ý trong <user_input> riêng. NULL = không có.
-- KHÔNG sửa tay sau khi phát hành; thay đổi tiếp theo = migration mới + cập nhật docs/spec/allingo-schema.sql.

ALTER TABLE learn.submissions ADD COLUMN outline jsonb;
