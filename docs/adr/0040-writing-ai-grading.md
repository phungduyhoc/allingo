# ADR-0040: Chấm Writing bằng AI – bài nộp, job `grade.writing`, server hợp nhất band, Upgrade your phrasing

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-16
- **Nguồn:** Backlog C4 (HANDOFF §5a); prompt `grade_writing_ielts`, `grade_writing_toeic`, `upgrade_phrasing` (docs/spec/allingo-prompts.yaml);
  CLAUDE.md §5.2–5.9, §9; ASSUMPTIONS A268–A281; SPEC-ISSUES S174–S179; bổ sung ADR-0007 (AI Gateway), ADR-0010/0011 (quota/credit),
  ADR-0027 (job inline), ADR-0028 (Exam Mode)

## Context
- Spec đã có bảng `learn.submissions`, `learn.grading_results`, `learn.phrasing_fixes`, hợp đồng `POST /submissions`, `GET /submissions/{id}`,
  redo, phrasing-fixes và 3 prompt; module `grading` mới chỉ có `POST /uploads/presign`. Nội dung `essay` đã có `task_type`, `word_limit`,
  `image_asset_id` nhưng thiếu dữ liệu cho prompt (mô tả biểu đồ, 2 từ khoá TOEIC Q1–5, e-mail Q6–7, gạch đầu dòng thư GT).
- Zod sinh từ JSON Schema bỏ qua `$ref` (`z.any()`) → phần nhận xét theo tiêu chí không được validate (mock `grade_speaking_ielts` sai kiểu
  mà không ai thấy).
- Prompt yêu cầu model KHÔNG tự đếm từ, tính overall theo quy tắc .25/.75, và "server tìm vị trí ký tự từ (quote, occurrence)".

## Decision
1. **Cấu hình nhiệm vụ** (`WRITING_TASKS`, `@allingo/schemas/api/writing`): 6 loại (`ielts_task1_academic|general`, `ielts_task2`,
   `toeic_w_q1_5|q6_7|q8`) → chương trình, phần thi, tác vụ AI, `prompt_type`, `rubric_code`, số từ tối thiểu, thời gian, thang, số từ tối
   thiểu NHẬN chấm, credit (TOEIC 40/8 câu = 5/câu; IELTS theo route). Nội dung essay thêm `image_description`, `keywords`, `request_text`,
   `bullets` (JSONB – không đổi DDL; CMS dùng cùng Zod).
2. **Tiện ích dùng chung web/server**: `countEssayWords` (đếm từ duy nhất – biến `word_count` của prompt), `locateQuote` (khớp chính xác →
   khớp lỏng hoa thường/khoảng trắng/nháy cong; không thấy → `span = null`), `sentenceAround` (câu gốc cho upgrade_phrasing).
3. **Luồng nộp** (`SubmissionsService`): kill-switch `ff.grading.writing` → đề hợp lệ, phiên bản ĐANG phát hành (redo dùng phiên bản bài gốc –
   §5.9; `prompt_ref_id` = question_version_id) → Exam Mode 403 → quyền `grade_writing` 403 → số từ nhận chấm 400 (không tiêu lượt) → đủ
   credit 402 → quota 429 → insert `queued` + outbox `submission.created` (một transaction) → job `grade.writing` (jobId = submission id) →
   202. Idempotency-Key: cùng khoá + cùng body → cùng bài; body khác → 409 `idempotency_key_reused`.
4. **Job chấm** (`WritingGraderService`): `AiGateway.runTask` (Zod → repair → fallback – §5.3) với `creditsCost` ghi đè (tham số mới của
   `RunTaskInput`); callback persist trong CÙNG transaction với trừ credit: `grading_results` + submission `graded` + outbox
   `submission.graded`. Thất bại → `failed` + `error_code`, không trừ credit, hoàn quota (`FeatureGateService.refund` – mới), outbox
   `submission.failed`; không ném lại (gateway đã retry/fallback). Chạy lại khi đã có kết quả → chỉ chốt trạng thái (không gọi model lần hai).
5. **Server hợp nhất điểm** (`@allingo/scoring/writing`): trần TR/TA (too_short ≤ 5 – server tự đặt khi `word_count < min_words`; off_topic
   ≤ 4), band tổng tính lại bằng `ieltsOverall`, tiêu chí yếu nhất, hạ confidence theo cờ, danh sách cảnh báo; TOEIC: điểm nguyên trong
   thang câu, trần số từ Q8. Model `overall` chỉ lưu tham khảo (`feedback.model_overall`).
6. **Lưu trữ**: `grading_results.feedback` = nhận xét + `flags`, `warnings`, `scale`, `max_score`, `word_count`, `min_words`; `errors` lưu bản
   sửa (`correction`) nhưng API chỉ trả `suggestion` khi lỗi được sửa `fixed` hoặc từ lần tự sửa thứ 3 (quy tắc server, không dựa vào
   `reveal_suggestion` của model). Hợp đồng v1.1: `ErrorSpan` + `quote/severity/suggestion/fix`, `span` nullable; `GradingResult` +
   `max_score/scale/flags/warnings/graded_at`; `Submission` + `error_code`, `prompt` = WritingTask; endpoint mới
   `GET /programs/{program}/writing-tasks`, `GET /writing-tasks/{questionId}`.
7. **Upgrade your phrasing** (`PhrasingService`, đồng bộ): chủ bài, Exam Mode 403, gate mới `phrasing_fix` (quyền `grade_writing`, quota ngày
   Pro 50 – `DEFAULT_QUOTAS`, credit `upgrade_phrasing`); ghi `learn.phrasing_fixes` trong transaction trừ credit; AI lỗi → 503 + hoàn quota.
8. **Dữ liệu cá nhân** (§9): `learn.submissions.expires_at` (migration 0013) = lúc nộp + 90/365 ngày theo gói (cùng quy tắc ghi âm);
   `ops.retention_cleanup` xoá bài quá hạn TRƯỚC ghi âm (gỡ liên kết parent của bài làm lại còn hạn); purger `grading.submissions` trong
   `PersonalDataRegistry` cho xoá tài khoản. Bài viết đi vào prompt chỉ qua `<user_input>`; không có PII trong biến prompt.
9. **Realtime**: `submission.graded` qua EventEmitter local → `RealtimeGateway`; web dừng polling (2 → 5 → 15 s). Job chạy ở worker không có
   Socket.IO server → client dựa vào polling (S177).
10. **Bộ sinh Zod** giải `$ref: '#/$defs/…'` trước `json-schema-to-zod` → `criterionFeedback` được validate; sửa mock `grade_speaking_ielts`
    (how_to_improve là mảng). Mock writing bám nội dung bài (trích lỗi nguyên văn, cờ theo số từ, điểm TOEIC theo từ khoá).
11. **Web**: `/[program]/writing` (đề theo nhiệm vụ + lịch sử), `/[program]/writing/[questionId]` (đếm từ cùng quy tắc server, đồng hồ luyện
    tập không tự nộp, nháp localStorage, `?redo=`), `/submissions/[id]` (chờ chấm, band/tiêu chí tên chính thức + giải nghĩa, cảnh báo, bài tô
    lỗi → tự sửa, bài mẫu tô cụm, làm lại); lối vào từ trang Luyện tập (thanh điều hướng giữ 8 mục).

## Consequences
- Chấm Writing chỉ Pro (seed); learner_pro demo được cấp thêm Pro IELTS (`promo`) để thử IELTS.
- Credit TOEIC tính theo câu (5); khi làm đề TOEIC Writing 8 câu (C7) tổng = 40 như prompt registry.
- Model thật chưa chạy eval Writing (ielts_writing_v1/toeic_writing_v1 chưa có dữ liệu giáo viên – T5); mock chỉ để luồng chạy.
- `outline` của SubmissionCreate được nhận nhưng chưa lưu (không có cột) – S176.
