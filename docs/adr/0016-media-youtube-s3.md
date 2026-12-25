# ADR-0016: Video shadowing chỉ nhúng YouTube

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-01
- **Nguồn:** Thiết kế kỹ thuật v1.0 (ADR-16) 

## Context
Quyết định này nằm trong bộ quyết định kiến trúc nền tảng của Allingo (monorepo TypeScript, modular monolith, PostgreSQL 6 schema, AI Gateway).

## Decision
Video shadowing chỉ nhúng YouTube; media tự có trên S3 với signed URL; transcript tự tạo.

## Alternatives considered
Host video.

## Consequences
Đúng ToS, chi phí băng thông thấp.

## Phụ lục (2026-11-16, Đợt 1 – gói 1.8)
Chủ dự án chốt khi duyệt kế hoạch phần còn lại: giữ "chỉ nhúng", **không** tự lấy phụ đề/STT từ video YouTube.
- Người học (hoặc biên tập viên) dán link + phụ đề WebVTT/SRT có mốc thời gian (`POST /videos`); server tách câu theo mốc → `catalog.video_sentences`, kiểm metadata qua YouTube Data API v3 (`YOUTUBE_API_KEY`: ≤ 10 phút, cho phép nhúng; không có khoá → giả lập khi dev).
- Web nhúng `youtube-nocookie.com/embed` với `start`/`end` theo từng câu (không tải IFrame API script; CSP `frame-src` thêm youtube-nocookie) – không tải, không lưu, không xử lý luồng video/âm thanh của YouTube; chấm phát âm dùng ghi âm của người học so với câu phụ đề.
- Video người dán là bản nháp (`status = draft`, `category = user_link`) chỉ chủ video thấy tới khi biên tập duyệt (S198); dịch phụ đề là job `video.translate` (quota `video_translate`). Giả định A326–A329.
