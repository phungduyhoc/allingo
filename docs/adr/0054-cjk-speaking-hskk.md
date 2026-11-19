# ADR-0054: Nghe/nói tiếng Nhật và tiếng Trung – luyện nói JLPT, đề HSKK theo bước, công cụ nghe CJK

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-19
- **Nguồn:** Chủ dự án hỏi "luyện nghe, luyện nói còn thiếu gì" sau khi dùng thử bản cài (19/11/2026) và chọn: HSK làm **đề HSKK
  đầy đủ**, JLPT làm **shadowing + bài nói ngắn**. Nối tiếp ADR-0041 (Speaking/shadowing/chép chính tả), ADR-0042 (đề TOEIC S&W
  theo bước), ADR-0046 (JLPT/HSK); giải quyết phần lớn S184.

## Context
- Trước D8, mọi tính năng nghe/nói chỉ dùng được cho TOEIC/IELTS:
  - `SPEECH_LOCALE = 'en-US'` cố định khi chấm Speaking;
  - đếm từ bằng `split(/\s+/)`, nên một câu tiếng Nhật/Trung chỉ tính là 1 từ (chép chính tả JLPT/HSK = 0 câu);
  - registry JLPT/HSK không có kỹ năng nói, nên web ẩn thẻ Speaking/Shadowing;
  - mock giọng nói chỉ có tiếng Anh;
  - lời thoại không có furigana/pinyin.
- JLPT thật **không có** phần thi nói. HSK có kỳ thi nói riêng là **HSKK** (Sơ cấp, Trung cấp, Cao cấp), thang 100 điểm.
- Thử thật Azure Pronunciation Assessment (G0, commit 29e78ce, fixture `apps/api/test/fixtures/azure-pa-{zh,ja}.json`):
  - **zh-CN:** âm vị của mỗi từ là âm tiết pinyin **có số thanh** (`mai 3`). Đọc 卖 thay 买 (cùng âm tiết, chỉ khác thanh) làm âm
    tiết tụt 100 → 68 mà không có ErrorType. Khác âm tiết hoặc bỏ chữ cho `Omission`, và âm tiết kề bên cũng tụt (~69).
  - **ja-JP:** tên âm vị rỗng, chỉ có điểm. 飴 thay 雨 (chỉ khác trọng âm cao độ) cho điểm **y hệt**. Sai mora あみ chỉ tụt 85 → 79,
    và STT tự sửa thành 雨.
  - **Prosody** với zh/ja vẫn HTTP 200 và có điểm, nhưng không phân biệt đúng/sai (63 vs 62,7) và kéo PronScore xuống.
  - Tài liệu Microsoft: chấm phát âm có ja-JP, zh-CN. Prosody và cấp âm tiết chỉ có cho en-US. Không có điểm thanh điệu hay trọng
    âm cao độ.

## Decision
1. **Locale theo chương trình.**
   - `speechLocaleOf(program)` lấy từ `target_language` của registry (en-US, ja-JP, zh-CN).
   - Shadowing chọn locale theo thứ tự: giọng TTS → `catalog.videos.language` → chương trình.
   - Prosody chỉ bật cho en-US. Band Pronunciation IELTS chỉ gắn với tiếng Anh (A412, A413).
2. **"Nghi sai thanh" tiếng Trung** (`speech/tones.ts`).
   - `tones` = mọi âm tiết pinyin + thanh theo văn bản mẫu, kèm điểm; `detected` luôn null.
   - `tone_issues` = âm tiết điểm < 75, trừ từ có Omission/Insertion và từ kề bên.
   - Gửi vào `pa_summary` của prompt chấm. Giao diện chỉ nói "có thể sai thanh" (A414, A427).
   - Tiếng Nhật chỉ phản hồi theo từ. **Không chấm trọng âm cao độ** (S233).
3. **Đơn vị CJK = mỗi chữ Hán/kana** (`packages/schemas/src/text/cjk.ts`).
   - Áp dụng cho đếm, độ phủ văn bản mẫu và tốc độ nói (chữ/phút). Đoạn ghép không chèn khoảng trắng.
   - Từ đệm theo ngôn ngữ (A415, A416).
4. **Chép chính tả và lời thoại CJK.**
   - Lời thoại nghe JLPT viết ruby `{漢字|かな}`. TTS và prompt dùng bản không ruby (A417).
   - Chấm theo chữ: một nhóm ruby được tính đúng khi gõ chữ Hán **hoặc** kana (A418).
   - Danh sách câu không trả văn bản hay ruby, để không lộ đáp án (A419).
5. **Luyện nói JLPT là kỹ năng chỉ luyện tập.**
   - Registry thêm `practice_only` (phần thi) và `practice_skills` (chương trình). JLPT có phần `speaking` với level null.
   - `skills`, thang 0–180, mục tiêu và đề không đổi. `validateTestSetStructure` chặn phần này trong đề (A420).
   - 4 dạng câu (đọc to, tự giới thiệu, tình huống, nghe rồi kể lại), chấm bằng prompt `grade_speaking_jlpt` thang 0–5. Đây là
     điểm luyện tập, không phải điểm JLPT (A421–A423, A425).
6. **HSKK thuộc chương trình `hsk`.**
   - Kỹ năng speaking với `step_skills: ['speaking']` (TOEIC/IELTS khai báo tương tự). Phần `hskk_*` theo cấp
     `hskk_beginner` / `hskk_intermediate`.
   - 6 dạng câu dùng `grade_speaking_hskk`: nhắc lại / nghe trả lời 0–4; trả lời câu hỏi / nhìn tranh 0–10.
   - Đề đầy đủ dùng engine đề theo bước của TOEIC S&W, có bảng chiến lược theo loại đề (`toeic_sw`, `hskk`).
   - "Nghe một lần" được ép ở server: chỉ bước đang trong cửa sổ nghe mới có URL audio.
   - Đề HSKK chỉ làm ở chế độ thi. Exam Mode chặn gia sư (§5.8).
7. **Quy đổi HSKK 0–100 là ước tính** (`packages/scoring/src/hskk.ts`).
   - Mỗi phần: tỉ lệ điểm × trọng số. Sơ cấp 30/30/40, Trung cấp 30/35/35. Đạt ≥ 60.
   - Câu nhắc lại có độ đầy đủ PA < 50 bị chặn tối đa 2/4.
   - Thời gian chuẩn bị/nói theo bảng `HSKK_TIMING` (A428–A438, S232).
8. **Ra mắt tối** bằng cờ `ff.grading.speaking_cjk`: bật ở dev/test và bản cài dùng thử, tắt ở staging/production cho đến khi
   người bản ngữ duyệt nội dung (A360, A424, S231).
9. **Nội dung tự biên soạn** (`source = 'human'`):
   - JLPT: 12 bài nói N3;
   - shadowing: 2 bộ tiếng Nhật, 2 bộ tiếng Trung;
   - HSKK: đề Sơ cấp 27 câu, đề Trung cấp 14 câu, ngân hàng luyện 22 câu, 4 tranh SVG;
   - furigana cho lời thoại nghe JLPT N3.

## Consequences
- **Tích cực:**
  - JLPT/HSK có đủ chép chính tả, shadowing, chấm phát âm đúng ngôn ngữ, luyện nói và đề HSKK.
  - TOEIC/IELTS giữ nguyên hành vi; test hồi quy xanh.
  - Không cần migration: dùng lại `pronunciation_scores.tones` và `video_sentences.reading`.
- **Tiêu cực / giới hạn:**
  - Lỗi thanh điệu chỉ là suy luận từ điểm âm tiết; có thể bỏ sót, hoặc báo nhầm khi phụ âm/vần sai.
  - Tiếng Nhật không có phản hồi trọng âm cao độ. STT có thể "sửa" lỗi mora.
  - Điểm HSKK và JLPT chưa hiệu chỉnh bằng bài có điểm giáo viên. Eval mới là bộ kiểm khói 12 bài (T5).
  - Một đề 27 câu gọi Azure 27 lần; gói F0 giới hạn 20 lượt/phút, đã có retry.
  - Tên `toeic_sw` của engine giờ còn phục vụ HSKK (S200).
- **Ngoài phạm vi:**
  - HSKK Cao cấp (S234);
  - trọng âm cao độ;
  - đề JLPT N5/N4/N2/N1;
  - ruby trên app mobile (S235);
  - hội thoại giọng nói thời gian thực trong bộ cài.
