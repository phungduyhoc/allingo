# speech
`SpeechProvider` (ADR-0008, ADR-0025): TTS + Pronunciation Assessment qua Azure AI Speech REST; `MockSpeechProvider` ở dev/test. STT (`transcribe`) bổ sung ở S6/S9.

- `tts.service.ts` – `TtsService.forScript(text, voice?, locale)` cache `ai.tts_cache`, tệp `media/tts/<hh>/<hash>.mp3`; `createAsset()` tạo `catalog.media_assets` audio `ready`.
- `media/` – vòng đời `catalog.media_assets` (uploading → processing → ready | failed), job `media.process` (queue `media`, jobId = asset id): audio → MP3 48 kbps mono + duration + waveform 200 đỉnh; ảnh → WebP + thumbnail 320 px. ffmpeg/ffprobe: `media/ffmpeg.ts`.
- `pronunciation.ts` – PA → band IELTS qua `@allingo/scoring.paToIeltsBand`.
- D8 (tiếng Nhật/Trung): locale theo chương trình `speechLocaleOf` (@allingo/schemas – en-US/ja-JP/zh-CN); header PA chỉ bật prosody cho en-US; `tones.ts` – thanh điệu zh-CN suy từ âm vị pinyin có số thanh của PA (`toneScores`, `toneIssues` – loại từ Omission/Insertion và từ liền kề); ja-JP chỉ điểm theo từ. Mock CJK: mỗi chữ một từ, bảng pinyin nhỏ, bài nói mẫu ja-JP/zh-CN.
- API nội bộ cho CMS (`X-Internal-Token`, ngoài OpenAPI): `POST /v1/internal/media/presign`, `POST /v1/internal/media/process` (202), `GET /v1/internal/media/:id`, `POST /v1/internal/media/tts`.
