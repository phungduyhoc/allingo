# grading
Pipeline chấm Writing/Speaking: `submissions` → job BullMQ `grade.writing|grade.speaking` → AiGateway (`grade_writing_*`, `grade_speaking_*`) → `grading_results` + `phrasing_fixes`; hoàn credit khi lỗi; redo. Phụ thuộc: ai-gateway, speech, billing, catalog, iam.

Sprint 2 – `POST /v1/uploads/presign` (`uploads.controller.ts`): recording → `learn.recordings` (bucket `recordings`, `expires_at` 90/365 ngày theo gói), image → `catalog.media_assets` `uploading` (bucket `recordings`, qua `MediaAssetsService` của speech). URL PUT ký `Content-Type` + `Content-Length`, hạn 10 phút; client phải gửi đúng `Content-Type` đã khai báo.

C4 – Writing (ADR-0040):
- `writing/writing-tasks.service.ts` – `GET /programs/{program}/writing-tasks`, `GET /writing-tasks/{questionId}`: câu `essay` đã phát hành, cấu hình theo `WRITING_TASKS` (`@allingo/schemas/api/writing`), `my_last`.
- `submissions.service.ts` – `POST /submissions` (kind `writing`), `/submissions/{id}/redo`, `GET /submissions/{id}`, `GET /me/submissions`; kiểm tra theo thứ tự kill-switch `ff.grading.writing` → phiên bản đề → Exam Mode → quyền `grade_writing` → số từ → credit → quota; Idempotency-Key; `expires_at` 90/365 ngày; purger `grading.submissions`; `purgeExpired` cho `ops.retention_cleanup`.
- `writing/writing-grader.service.ts` – job `grade.writing` (hàng `grading`): `runTask` + persist (kết quả, trạng thái, outbox `submission.graded`) cùng transaction trừ credit; lỗi → `failed` + `error_code`, hoàn quota, outbox `submission.failed`; phát `local.submission.graded` → Socket.IO.
- `writing/writing-result.ts` – thuần: biến prompt (bài viết chỉ trong `<user_input>`), chuẩn hoá đầu ra (band tính lại, trần theo cờ, định vị lỗi), DTO (gợi ý sửa ẩn tới khi `fixed`/lần thứ 3).
- `writing/phrasing.service.ts` – `POST /grading-results/{id}/phrasing-fixes` (gate `phrasing_fix`, Exam Mode 403, AI lỗi → 503 + hoàn quota).

C5/C6 – Speaking, Shadowing, chép chính tả (ADR-0041):
- `speaking/speaking-tasks.service.ts` – `GET /programs/{program}/speaking-tasks`, `GET /speaking-tasks/{questionId}`: câu `speaking` đã phát hành, cấu hình `SPEAKING_TASKS` (`@allingo/schemas/api/speech`), `my_last`.
- `submissions.service.ts` – `POST /submissions` kind `speaking` (`recording_id`) và redo: kill-switch `ff.grading.speaking` → phiên bản đề → Exam Mode → quyền `grade_speaking` → ghi âm của chính người học, đủ dài, đã tải lên, chưa dùng (409 `recording_in_use`) → credit → quota → job `grade.speaking`. DTO có `recording_url` (ký 10 phút), transcript, điểm phát âm.
- `speaking/speaking-grader.service.ts` – job `grade.speaking`: `SpeechAnalysisService` (module speech) → transcript lưu `learn.recordings` → `runTask(grade_speaking_*)` → persist cùng transaction trừ credit (`grading_results` + `pronunciation_scores`); lỗi `no_speech`/`unsupported_audio`/`speech_failed` → không trừ credit, hoàn quota.
- `speaking/speaking-result.ts` – thuần: biến prompt (`pa_summary`, từ đệm, tốc độ nói; transcript chỉ trong `<user_input>`), chuẩn hoá IELTS (band phát âm từ PA, band tổng tính lại) / TOEIC (điểm nguyên trong thang câu), hàng/DTO phát âm.
- `speaking/shadowing.service.ts` – `GET /videos`, `GET /videos/{id}` (bộ câu `source = tts`, tiến độ), `POST /shadowing/score`, `POST /pronunciation/score` (đồng bộ, gate `shadowing`, kill-switch `ff.speech.shadowing`, không credit).
- `speaking/dictation.service.ts` – `GET /programs/{program}/dictation-items`, `POST /dictation/check`: câu từ transcript có mốc thời gian của audio Listening đã phát hành, so khớp `diffDictation`, không AI/credit/quota.
- D8 – luyện nói JLPT (phần thi `speaking` chỉ luyện tập, A420–A425): `jlpt_read_aloud|self_intro|situational|retell` → `grade_speaking_jlpt` (thang 0–5, `normalizeJlptSpeaking`: `feedback.dimension_notes`, `model_answer_meta.ruby`); đề giữ chú âm, văn bản mẫu PA/prompt bỏ chú âm; `listen_text` bí mật (chỉ `audio`); cờ ra mắt tối `ff.grading.speaking_cjk` chặn danh sách/nộp JLPT và chấm shadowing/phát âm ja-JP/zh-CN (503, trước khi tiêu lượt).

C7 – đề TOEIC Speaking/Writing đầy đủ (ADR-0042):
- `attempt-grading.service.ts` – public API cho test-engine: `assertRecordingUsable` (ghi âm của chính người học, đã tải lên), `enqueue(tx, …)` tạo bài chấm từng câu (`learn.submissions.attempt_id`) trong transaction nộp attempt + `dispatch()` xếp job sau commit (câu bỏ trống / ghi âm không hợp lệ / dưới số từ nhận chấm không gọi AI), `rowsOf(attemptId)` trạng thái + điểm câu.
- Job chấm phát `attempt_id` trong `submission.graded|failed` (local + outbox) → test-engine hợp nhất điểm đề. Bài chấm của đề không vào `GET /me/submissions`; câu của đề `full` không vào danh sách luyện lẻ (`publishedBank(…, { excludeTestSetKinds: ['full'] })`).
