# ADR-0044: Đề IELTS đầy đủ 4 kỹ năng – ghép đồng hồ kỹ năng (C3) với cơ chế bước (C7)

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-17
- **Nguồn:** Kế hoạch triển khai phần còn lại – Đợt 2 (chủ dự án duyệt 16/11/2026); nối tiếp ADR-0039 (IELTS R/L trên máy tính,
  đồng hồ theo kỹ năng), ADR-0040/0041 (chấm Writing/Speaking AI), ADR-0042 (đề TOEIC S&W theo bước); FEATURE-STATUS "Đề IELTS
  đầy đủ 4 kỹ năng"

## Context
- C3 có đề IELTS Listening / Reading riêng (đồng hồ theo kỹ năng, nghe một lần, band L/R); overall chỉ tính khi đủ 4 kỹ năng nên
  chưa bao giờ có. C4/C5 chấm Writing/Speaking từng bài luyện lẻ; C7 có cơ chế đề theo BƯỚC (chỉ đi tiếp, chấm từng câu bất đồng
  bộ) nhưng chặn cứng `program === 'toeic'`.
- Cần một lượt Exam Mode L → R → W → S với band 4 kỹ năng + band tổng, dùng lại tối đa cơ chế đã có, không thêm bảng.

## Decision
1. **Hai cơ chế nối tiếp trong một attempt** (`learn.attempts.draft_state`): `ielts_format` (C3) chạy đồng hồ Listening → Reading;
   `toeic_sw` (C7, giữ tên trường) có `kind = ielts_ws` + `after_skills = true` cho Writing → Speaking theo bước. Writing/Speaking
   không vào kế hoạch đồng hồ kỹ năng. Áp dụng cho đề IELTS `full` có câu W/S, chỉ Exam Mode.
2. **Bước dùng chung có `skill` riêng**; bước đầu (Writing – Task 1 + 2 một bước 60′) bắt đầu khi người học kết thúc Reading (sự
   kiện `step_start` bước đầu) hoặc muộn nhất lúc hết giờ Reading – không cộng thêm thời gian; có mốc ghi nhận → L/R khoá. Speaking
   mỗi Part một bước/một ghi âm, được dừng sớm. `toeicSwWindows` nhận mốc bắt đầu bước đầu (null = chưa tới).
3. **Nộp một lần**: L/R tự chấm ngay trong transaction nộp (tách `autoGrade` dùng chung với đề thường), mỗi Task/Part thành một bài
   chấm AI (`AttemptGradingService`, credit theo bài khi chấm xong); attempt `submitted` → hợp nhất khi mọi bài xong
   (`IeltsFullService.finalize` nghe `submission.graded/failed`) → `graded`, `scaled_score` = band tổng, `attempt.graded` một lần
   (payload L/R chốt lúc nộp).
4. **Band (ước tính, A332)**: Writing = (Task 1 + 2 × Task 2) / 3; Speaking = trung bình từng tiêu chí qua các Part; overall =
   trung bình 4 band – quy tắc làm tròn .25/.75 (`@allingo/scoring`, `scoreByProgram.extra_bands`).
5. **Web**: mỗi kỹ năng L/R một màn (`AttemptRunner` chế độ "kết thúc phần" thay cho nộp; đánh số Listening/Reading riêng 1–40),
   sau đó `SwExamRunner` cho các bước W/S; phần hiện tại suy từ trạng thái server (tải lại giữa chừng vẫn đúng phần). Kết quả: band
   tổng + 4 band + band từng Task/Part (liên kết bài chấm chi tiết), xem lại L/R mở ngay khi nộp.

## Alternatives considered
- Cơ chế bước cho cả L/R: phải viết lại Listening liên tục/nghe một lần của C3 – rủi ro cao, không thêm giá trị.
- Bốn attempt riêng nối bằng "phiên thi": thêm bảng + logic hợp nhất ngoài test engine; khó giữ hạn chung/khoá chỉ đi tiếp.
- Đổi tên `toeic_sw` → tên trung tính: đổi hợp đồng API đã dùng ở web/mock – để khi nâng major (S200).

## Consequences
- Đề 4 kỹ năng chạy được với nội dung có sẵn (dùng lại câu L/R); credit/quyền/kill-switch như bài chấm lẻ.
- `AttemptsService.submit` tách phần chấm tự động; luồng đề thường không đổi (test C3/S3–S5 giữ nguyên).
- Speaking mỗi Part một ghi âm (không phỏng vấn từng câu như thi thật – S201); band là ước tính, cần hiệu chỉnh bằng bài có điểm
  giáo viên (T5).

## Kiểm chứng
- `apps/api/test/integration/d2-ielts-full.test.ts` (mở đề: 403/402/400, kế hoạch bước, đánh số; L → R → W → S → band 4 kỹ năng;
  Writing tự bắt đầu khi hết giờ Reading); `packages/scoring/test/ielts-full.test.ts`; `packages/schemas/test/ielts-ws.test.ts`;
  E2E mock `apps/web/e2e/ielts-full4.spec.ts`.
