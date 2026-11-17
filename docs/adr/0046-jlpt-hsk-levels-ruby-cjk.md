# ADR-0046: JLPT & HSK – quy đổi điểm theo cấp đề, chú âm `{chữ|đọc}`, câu trả lời chữ Hán bằng bộ gõ, chấm HSK Writing

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-17
- **Nguồn:** Kế hoạch triển khai phần còn lại – Đợt 4 (chủ dự án duyệt 16/11/2026); ADR-0038 (registry đa chương trình), ADR-0040
  (chấm Writing AI); FEATURE-STATUS K "JLPT", "HSK"; SPEC-ISSUES S184

## Context
- Registry đã khai báo JLPT (0–180) và HSK (0–300) nhưng `scale.implemented = false`: `scoreByProgram` trả `value = null`. Seed core
  ghi thang HSK `'hsk3'` lệch registry; phần thi JLPT/HSK theo cấp (mã giống nhau ở mọi cấp) nhưng chưa có thời lượng/số câu.
- Dạng `ordering`, `dictation`, `handwriting` có schema + chấm nhưng web rơi vào "chưa hỗ trợ"; `handwriting` chỉ nhận nét vẽ (chấm
  thủ công) và nội dung công khai trả cả chữ đích (lộ đáp án). Chưa có cách ghi furigana/pinyin trong nội dung.
- Chưa có đề JLPT/HSK, chưa có prompt chấm Writing tiếng Trung; đếm từ coi cả cụm chữ Hán liền nhau là một từ.

## Decision
1. **Quy đổi theo cấp đề** (`@allingo/scoring` jlpt-hsk, `catalog.test_sets.level` → `ProgramScoreInput.level`): JLPT N1–N3 ba phần
   tính điểm (kiến thức ngôn ngữ, đọc, nghe) × 60, N4–N5 gộp kiến thức + đọc 0–120 + nghe 0–60; điểm đỗ N1 100 · N2 90 · N3 95 · N4 90
   · N5 80, sàn mỗi phần 19 (phần gộp 38). HSK 2.0: cấp 1–2 Nghe + Đọc × 100 (đỗ 120/200), cấp 3–6 + Viết (đỗ 180/300), không sàn;
   HSK 7–9 chưa quy đổi. Điểm phần **tuyến tính** theo số câu đúng (ước tính – thi thật dùng equating). Tổng + đỗ/trượt chỉ khi đủ
   phần; đề một phần → điểm phần; thiếu nhiều phần → null. `AttemptResult.scale` mang `level, total, total_max, pass_mark, passed,
   partial, sections{scaled,max,min_pass,meets_min,raw}`.
2. **Seed core**: thang HSK `points` max 300 (sửa 'hsk3', cả DDL spec); thời lượng/số câu phần thi JLPT N3 và HSK 1–6 theo cấu trúc
   công khai; test registry ↔ seed kiểm loại thang + điểm tối đa.
3. **Chú âm** trong văn bản nội dung: cú pháp `{chữ gốc|cách đọc}` (`question/ruby.ts`: parse, plain, paren). Web dựng `<ruby>` ở đề,
   lựa chọn, đoạn văn, câu sắp xếp; nút **Furigana/Pinyin** trên thanh công cụ làm bài (JLPT/HSK) ẩn `<rt>` bằng CSS theo tuỳ chọn lưu
   trình duyệt. AI nhận dạng "chữ（đọc）" (`describeQuestion`); so khớp/đếm dùng chữ gốc. Tác giả chỉ chú âm chỗ đề thật có chú âm.
4. **Viết chữ Hán/Kanji bằng bộ gõ**: `handwriting` nhận `{ text }` → tự chấm (NFKC, bỏ khoảng trắng, dị thể `answer_key.accept`),
   vào `AUTO_GRADABLE_TYPES`; bài chỉ có nét vẽ vẫn chấm thủ công. `target` không còn trong nội dung công khai (Review lấy từ
   `correct_answer`). Chép chính tả tiếng Nhật/Trung tách token theo ký tự, không dung sai Levenshtein cho token một chữ.
5. **Renderer web**: `ordering` (bấm thêm/bỏ từ – không kéo thả, dùng được bằng bàn phím), `dictation`, `handwriting` (ô nhập có
   `lang`, hiện cách đọc/nghĩa, không hiện chữ đích).
6. **Nội dung** (`packages/schemas/src/content/cjk`, dùng chung seed demo + web mock): JLPT N3 đầy đủ 102 câu (đúng số câu từng mondai,
   140′) + mini 17; HSK 3 đầy đủ 80 câu (90′) + mini 14 – mini là tập con nhóm câu (không nhân bản). Mỗi câu nghe một lời thoại TTS
   (`seed:media` giọng Azure ja-JP / zh-CN). Seed demo bật cờ `ff.catalog.program.jlpt|hsk` (core vẫn tắt). Nội dung chờ người duyệt
   bản ngữ trước production.
7. **Chấm HSK Writing** (`grade_writing_hsk`, YAML trước): HSK 4 đặt câu với từ cho sẵn 0–3, HSK 5 đoạn ~80 chữ dùng đủ từ 0–5; độ
   dài đếm theo chữ (`countEssayWords` tính mỗi chữ Hán/kana một đơn vị; `WritingTaskDef.length_unit = chars`), trần số chữ ở code
   (`hskWritingQuestionScore`), credit 5/câu; bộ eval kiểm khói 12 bài.
8. **Exam Mode bắt buộc** chỉ cho đề Writing/Speaking theo bước của TOEIC/IELTS (API `exam_only`); Viết HSK 3 tự chấm luyện tập được.

## Alternatives considered
- Bảng quy đổi phi tuyến "giống thật": không có bảng công khai đáng tin; tuyến tính minh bạch, ghi rõ ước tính (S206).
- Trường furigana/pinyin riêng cho từng câu: phải đổi schema mọi dạng câu; cú pháp nội tuyến đi được qua CMS, nhập Excel, AI soạn đề.
- Bảng viết tay nhận dạng nét: cần mô hình nhận dạng + thiết bị cảm ứng – để sau (S209); bộ gõ phủ người học máy tính/điện thoại.
- Prompt chấm HSK chung với TOEIC: rubric, ngôn ngữ đầu ra và đếm chữ khác hẳn.

## Consequences
- JLPT/HSK "học được" khi bật cờ + có đề; điểm/đỗ ước tính hiện trên trang kết quả (thẻ điểm theo cấp, vạch điểm sàn); biểu đồ thống
  kê theo thang chương trình.
- Đếm từ của văn bản có chữ Hán/kana thay đổi (mỗi chữ một đơn vị) – không ảnh hưởng TOEIC/IELTS.
- Chưa có: đề các cấp khác (N5/N4/N2/N1, HSK 1–2, 4–6), HSK 3.0 / 7–9, Speaking JLPT/HSK (S184), lựa chọn nghe chỉ đọc (S208).
