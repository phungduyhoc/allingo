# grading
Pipeline chấm Writing/Speaking: `submissions` → job BullMQ `grade.writing|grade.speaking` → AiGateway (`grade_writing_*`, `grade_speaking_*`) → `grading_results` + `phrasing_fixes`; hoàn credit khi lỗi; redo. Phụ thuộc: ai-gateway, speech, billing, catalog, iam.

Sprint 2 – `POST /v1/uploads/presign` (`uploads.controller.ts`): recording → `learn.recordings` (bucket `recordings`, `expires_at` 90/365 ngày theo gói), image → `catalog.media_assets` `uploading` (bucket `recordings`, qua `MediaAssetsService` của speech). URL PUT ký `Content-Type` + `Content-Length`, hạn 10 phút; client phải gửi đúng `Content-Type` đã khai báo.

C4 – Writing (ADR-0040):
- `writing/writing-tasks.service.ts` – `GET /programs/{program}/writing-tasks`, `GET /writing-tasks/{questionId}`: câu `essay` đã phát hành, cấu hình theo `WRITING_TASKS` (`@allingo/schemas/api/writing`), `my_last`.
- `submissions.service.ts` – `POST /submissions` (kind `writing`), `/submissions/{id}/redo`, `GET /submissions/{id}`, `GET /me/submissions`; kiểm tra theo thứ tự kill-switch `ff.grading.writing` → phiên bản đề → Exam Mode → quyền `grade_writing` → số từ → credit → quota; Idempotency-Key; `expires_at` 90/365 ngày; purger `grading.submissions`; `purgeExpired` cho `ops.retention_cleanup`.
- `writing/writing-grader.service.ts` – job `grade.writing` (hàng `grading`): `runTask` + persist (kết quả, trạng thái, outbox `submission.graded`) cùng transaction trừ credit; lỗi → `failed` + `error_code`, hoàn quota, outbox `submission.failed`; phát `local.submission.graded` → Socket.IO.
- `writing/writing-result.ts` – thuần: biến prompt (bài viết chỉ trong `<user_input>`), chuẩn hoá đầu ra (band tính lại, trần theo cờ, định vị lỗi), DTO (gợi ý sửa ẩn tới khi `fixed`/lần thứ 3).
- `writing/phrasing.service.ts` – `POST /grading-results/{id}/phrasing-fixes` (gate `phrasing_fix`, Exam Mode 403, AI lỗi → 503 + hoàn quota).
