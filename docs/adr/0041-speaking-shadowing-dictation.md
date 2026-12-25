# ADR-0041: Speaking chấm AI, Shadowing và chép chính tả – ghi âm web, `SpeechAnalysisService`, job `grade.speaking`

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-16
- **Nguồn:** Backlog C5 + C6 (HANDOFF §5a); prompt `grade_speaking_ielts`, `grade_speaking_toeic` (docs/spec/allingo-prompts.yaml);
  CLAUDE.md §5.2–5.9, §9; ASSUMPTIONS A282–A295; SPEC-ISSUES S180–S187; nối tiếp ADR-0040 (bài nộp, job chấm), ADR-0025 (media, presign),
  ADR-0027 (job inline), ADR-0028 (Exam Mode)

## Context
- Đã có `learn.recordings` (bucket `recordings`, `expires_at` 90/365 ngày), `learn.pronunciation_scores`, `learn.shadowing_progress`,
  `catalog.videos`/`video_sentences`, presign ghi âm (Sprint 2) và `SpeechProvider` (Azure + mock) chỉ có đánh giá phát âm ở mức từ.
- Prompt `grade_speaking_*` cần transcript, thời lượng, tốc độ nói, từ đệm và tóm tắt đánh giá phát âm (`pa_summary`), nhưng API Azure
  REST "short audio" chỉ nhận ≤ 30 s trong khi IELTS Part 2 nói tới 2 phút.
- `catalog.videos` thiết kế cho YouTube (bản quyền, cần phụ đề); chưa có nội dung shadowing tự biên soạn.
- Audio Listening đã phát hành có transcript với mốc thời gian (seed:media) – đủ để làm chép chính tả mà không tạo nội dung mới.

## Decision
1. **`SpeechProvider` mở rộng** (module `speech`): `transcribe()` (STT có đoạn + mốc thời gian), đánh giá phát âm mức âm vị
   (`Granularity: Phoneme`, `PronunciationWord.phonemes`). Mock sinh âm vị giả theo nhóm nguyên âm/phụ âm và 3 transcript tự viết.
2. **`SpeechAnalysisService.analyze()`** – điểm vào duy nhất cho module nghiệp vụ (§5.2): nhận dạng chữ ký tệp → WAV PCM 16 kHz mono (ffmpeg,
   `-protocol_whitelist file`) → đo thời lượng → cắt đoạn ≤ 28 s (`splitWav`, `-f segment -c copy`) → mỗi đoạn STT + PA (bài đọc to một
   đoạn: PA theo văn bản mẫu; còn lại theo lời nhận dạng) → gộp điểm theo thời lượng, cộng dồn mốc thời gian; bài đọc to dài: completeness
   = độ phủ văn bản mẫu. Không có ffmpeg + provider mock (dev/test) → dùng nguyên tệp. Không log lời nói (§9).
3. **Cấu hình nhiệm vụ** (`SPEAKING_TASKS`, `@allingo/schemas/api/speech`): IELTS Part 1/2/3, TOEIC Q1–2/3–4/5–7/8–10/11 → chương trình,
   tác vụ AI, rubric, thời gian chuẩn bị/nói, thời lượng nhận chấm tối thiểu, ngưỡng "quá ngắn", thang (band / 0–3 / 0–5), credit (TOEIC
   7/câu; IELTS theo route). Nội dung `speaking` thêm `questions`, `reading_text`, `info_text`, `image_description` (JSONB, không đổi DDL).
4. **Nộp Speaking** dùng chung `POST /submissions` (`kind = speaking`, `recording_id`) và redo của C4: kill-switch `ff.grading.speaking`
   → đề đang phát hành → Exam Mode 403 → quyền `grade_speaking` 403 → ghi âm của chính người học → quá ngắn 400 (không tiêu lượt) → chưa
   tải lên 400 → đã dùng 409 `recording_in_use` → credit 402 → quota 429 → insert + outbox → job `grade.speaking` → 202.
5. **Job `grade.speaking`** (`SpeakingGraderService`): tải ghi âm → `SpeechAnalysisService` → lưu transcript vào `learn.recordings` →
   `AiGateway.runTask(grade_speaking_*)` (transcript chỉ trong `<user_input>`, không PII) → persist cùng transaction trừ credit:
   `grading_results` + `pronunciation_scores` + submission `graded` + outbox `submission.graded`. IELTS: band Pronunciation do server đặt từ
   PA (`paToIeltsBand`), band tổng tính lại (`ieltsSpeakingBand`); TOEIC: điểm nguyên trong thang câu. Không nhận dạng được lời nói → `failed no_speech`;
   tệp hỏng → `unsupported_audio`; lỗi dịch vụ → `speech_failed`; mọi lỗi: không trừ credit, hoàn quota, outbox `submission.failed`.
6. **Shadowing** (`ShadowingService`): bộ câu là `catalog.videos` với `source = 'tts'` + `voice` (migration 0014, `youtube_id` nullable,
   CHECK nguồn) – audio mẫu từng câu qua `GET /tts`; `POST /shadowing/score` và `POST /pronunciation/score` chấm **đồng bộ** (câu ngắn,
   một đoạn ≤ 28 s) – submission `shadowing_sentence`/`pronunciation` + `pronunciation_scores` + điểm cao nhất mỗi câu
   (`learn.shadowing_progress`). Gate `shadowing` (Pro + quota), không credit (không dùng AI sinh văn bản), kill-switch `ff.speech.shadowing`.
7. **Chép chính tả** (`DictationService`): câu = đoạn có mốc thời gian của audio Listening đã phát hành (3–30 từ), `item_id =
   <question_version_id>:<chỉ số đoạn>`, đáp án chỉ đọc ở server lúc chấm; `diffDictation` (dùng chung web/server) căn chỉnh quy hoạch
   động: correct / close (sai ≤ 1 ký tự, nửa điểm) / wrong / missing + `extra`. Không AI, không credit/quota.
8. **Hợp đồng v1.1** (`1.1.0-c6`): `GET /programs/{program}/speaking-tasks`, `GET /speaking-tasks/{questionId}`,
   `GET /programs/{program}/dictation-items`, `POST /dictation/check`; `ShadowingScore`, `SpeakingTask`, `DictationItem`,
   `DictationResult`; `PronunciationScore` thêm âm vị/mốc thời gian/band; `Video` thêm `source`, `voice`, `youtube_id` nullable,
   `progress` số 0–1; `GradingResult.connectors_used`, `pronunciation`; `SubmissionRedo.recording_id`.
9. **Web**: `useRecorder` (MediaRecorder, chọn mime theo trình duyệt, lỗi quyền/thiết bị), `RecorderPanel` (đếm ngược chuẩn bị – hết giờ tự
   ghi như phòng thi, giới hạn thời gian nói, nghe lại, ghi lại), trang `/[program]/speaking`, `/speaking/[id]`, `/shadowing`,
   `/shadowing/[id]`, `/dictation`; kết quả Speaking dùng chung `/submissions/[id]` (ghi âm URL ký 10 phút, điểm phát âm từng từ/âm vị,
   transcript, từ nối). Lối vào từ trang Luyện tập. E2E dùng micro giả của Chromium.

## Consequences
- Một đường đi duy nhất tới Azure Speech (`SpeechProvider` qua `SpeechAnalysisService`); đổi nhà cung cấp chỉ đụng module `speech`.
- Bài nói dài tốn nhiều lượt REST (2 phút ≈ 5 đoạn); khi lưu lượng lớn cân nhắc Azure batch/continuous recognition (S186).
- Shadowing đồng bộ lệch quy tắc "> 2 giây là job" khi Azure chậm (S185); có timeout của provider, đo p95 trước khi mở rộng.
- Mock STT không phản ánh lời thật → kiểm thử chỉ xác nhận luồng; chất lượng cần eval với ghi âm thật + band giáo viên.
- JLPT/HSK chưa dùng được (locale cố định `en-US`, không có thanh điệu/pitch accent – S184).
