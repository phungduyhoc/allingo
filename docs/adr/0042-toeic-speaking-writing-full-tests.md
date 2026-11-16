# ADR-0042: Đề TOEIC Speaking & Writing đầy đủ – Exam Mode theo bước, chấm bất đồng bộ từng câu, quy đổi 0–200

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-16
- **Nguồn:** Backlog C7 (HANDOFF §5a); `scoring_rules.toeic_speaking_scaled` / `toeic_writing_scaled` (docs/spec/allingo-prompts.yaml);
  CLAUDE.md §5.1, §5.5–5.9; ASSUMPTIONS A296–A306; SPEC-ISSUES S188–S194; nối tiếp ADR-0039 (đồng hồ theo kỹ năng C3), ADR-0040
  (chấm Writing), ADR-0041 (chấm Speaking)

## Context
- Đã có chấm Writing/Speaking TỪNG CÂU (`POST /submissions`, job grade.writing / grade.speaking) nhưng chỉ cho bài luyện lẻ;
  `learn.submissions.attempt_id` có sẵn trong DDL mà chưa dùng; test engine chấm tự động đồng bộ (attempt `in_progress → graded`).
- Registry/seed core đã khai báo 8 phần thi S&W của TOEIC (thời lượng, số câu); `AnswerInput` có biến thể `essay`/`speaking`.
- Định dạng thi: mỗi câu Speaking có thời gian chuẩn bị/nói riêng, Writing Q1–5 chung 8 phút, không quay lại câu trước.
- `toPublicContent` không bỏ `image_description` (mô tả tranh cho AI) → lộ qua GET /attempts khi câu essay/speaking nằm trong đề.

## Decision
1. **Kế hoạch bước dùng chung** (`@allingo/schemas/api/toeic-sw`): `toeicSwPlan()` dựng bước từ thứ tự câu của đề thuần MỘT kỹ năng
   Speaking hoặc Writing (đề khác → null, luồng cũ); `toeicSwWindows()` tính `started_at/ends_at/locked` (khoá khi đã có bước sau
   bắt đầu hoặc quá hạn + dung sai) – server chặn lưu đáp án, client vẽ đồng hồ/tự chuyển bước. `draft_state.toeic_sw`,
   `Attempt.sw_format` (trường riêng – không đụng `exam_format` IELTS), sự kiện `step_start`.
2. **Mở attempt** (`ToeicSwService.prepare`): chỉ Exam Mode (400 `exam_only`), kill-switch `ff.grading.speaking|writing` (503), quyền
   `grade_speaking|grade_writing` (403), đủ credit cho mọi câu (402) – TRƯỚC khi tiêu quota `full_test`; hạn chung ≥ tổng bước + 180 s.
3. **Lưu đáp án**: khoá theo bước (409 `section_locked` + `step`), lần lưu đầu của bước kế tiếp = bắt đầu bước đó; ghi âm phải của
   chính người học và đã tải lên (`AttemptGradingService.assertRecordingUsable`).
4. **Nộp** (cùng transaction): mỗi câu đã trả lời → `learn.submissions` (`attempt_id`) qua public API mới của module grading
   (`AttemptGradingService.enqueue` – test-engine không ghi bảng của grading, §5.1); câu bỏ trống/ghi âm không hợp lệ/bài viết dưới số
   từ nhận chấm không gọi AI (0 điểm); attempt `submitted`, `score_breakdown.toeic_sw.status = grading`; gỡ khoá Exam Mode; xếp job
   sau commit (§5.5).
5. **Hợp nhất điểm** (`ToeicSwService.finalize`, idempotent, khoá hàng attempt): kích hoạt bởi `submission.graded` / `submission.failed`
   có `attempt_id` (local và outbox – job có thể chạy ở worker khác tiến trình) và ngay sau khi nộp; khi không còn bài chờ → điểm câu
   (kẹp thang câu, lỗi = 0), điểm thô, `toeicSwScaled` 0–200 bước 10, `toeicSwLevel` (Speaking 1–8 theo spec, Writing 1–9 – A297),
   attempt `graded` + outbox `attempt.graded` (XP, lộ trình, thống kê như đề thường). Credit trừ theo câu trong job chấm (§5.6).
6. **Không trộn thang**: điểm S&W KHÔNG ghi `learn.attempts.scaled_score` (10–990 của L&R – lịch sử điểm, thống kê) mà ở
   `score_breakdown.toeic_sw`; danh sách đề lấy điểm 0–200 qua `coalesce`. `AttemptResult.toeic_sw` (cả khi đang chấm – GET /result 200).
7. **Giữ đề nguyên vẹn**: câu thuộc đề `full` không vào danh sách luyện lẻ (`publishedBank(…, { excludeTestSetKinds: ['full'] })`);
   bài chấm của đề không vào `GET /me/submissions`; `image_description` bỏ khỏi nội dung công khai mọi dạng câu.
8. **Web**: runner riêng (`SwExamRunner`) – Speaking tự đọc → chuẩn bị → ghi âm đúng thời gian nói → tải lên (không nghe lại/ghi lại),
   Writing tự lưu + hết giờ tự chuyển; kết quả `SwResultView` (0–200, mức, điểm từng câu, liên kết bài chấm chi tiết) tự làm mới khi
   đang chấm; hộp thoại bắt đầu chỉ có Exam Mode cho đề S&W (`TestSetSummary.skills`).
9. **Đề mẫu tự biên soạn** dùng chung seed + mock web (`@allingo/schemas/content/toeic-sw-full`): Speaking 11 câu, Writing 8 câu,
   7 tranh SVG tự vẽ, tên riêng hư cấu.

## Consequences
- Một đường chấm duy nhất cho câu lẻ và câu trong đề (cùng prompt, credit, lưu trữ, retention 90/365 ngày, xoá theo yêu cầu).
- Kết quả đề phụ thuộc outbox relay khi job chạy ở worker (như S177); web dự phòng polling 2,5 s.
- Câu lỗi kỹ thuật tính 0 điểm – chưa có chấm lại (S190). Dashboard/thống kê chưa vẽ tiến bộ S&W (S192).
- `test-engine` phụ thuộc `grading` (cùng lớp, không vòng) – thêm điểm nối cần giữ ổn định khi sửa module chấm.
