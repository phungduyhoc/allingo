# ADR-0049: Voice realtime – phòng WebRTC LiveKit + agent Gemini Live, hạn mức phút, ngoại lệ có kiểm soát của AiGateway

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-18
- **Nguồn:** Kế hoạch Đợt 5; chủ dự án chốt nhà cung cấp "LiveKit + Gemini Live" (18/11/2026); OpenAPI `POST /ai/realtime/token`
  (v1.0); FEATURE-STATUS #42; CLAUDE.md §5.2 (mọi lời gọi AI qua AiGateway), §5.5, §5.7, §5.8, §9; S180 (consent giọng nói)

## Context
- Spec v1.0 chỉ có `POST /ai/realtime/token` (LiveKit) với response tối thiểu; DDL có sẵn feature `voice_minutes` và task_code
  `realtime` trong chú thích nhưng chưa có bảng phiên, quota, prompt, agent.
- Hội thoại giọng nói là luồng âm thanh hai chiều dài vài phút – không thể đi qua `runTask/streamTask` (request/response văn bản +
  structured output). Cần kiểm soát chi phí theo phút, consent sinh trắc học, Exam Mode, và không lưu dữ liệu giọng nói.

## Decision
1. **Kiến trúc**: web ↔ phòng LiveKit (WebRTC, `livekit-client` nạp động) ↔ agent `allingo-voice` (tiến trình riêng
   `src/voice-agent.ts`, LiveKit Agents JS 1.9.5 + plugin Google: `voice.AgentSession` + `google.realtime.RealtimeModel`, Gemini Live
   `gemini-live-2.5-flash-native-audio`, giọng `Kore`). Agent được dispatch theo tên qua `roomConfig.agents` trong token người học;
   tiến trình con prewarm một Nest context (`VoiceAgentModule`) để đọc phiên/prompt/quota.
2. **Ngoại lệ AiGateway có kiểm soát**: model realtime do plugin gọi trực tiếp, nhưng gateway vẫn là nơi quyết định –
   `AiGatewayService.realtimeConfig()` lấy prompt `realtime_tutor` từ registry (canary theo người dùng, YAML trước), render
   `instructions` + chỉ dẫn mở đầu, chọn model/giọng theo route (`params.model|voice` ghi đè env); `recordRealtimeUsage()` ghi
   `ai.ai_tasks` (token vào/ra từ metrics `realtime_model_metrics`, chi phí theo bảng giá alias `google:gemini-live`, không trừ
   credit). Nội dung người học: chủ đề gợi ý bọc `<user_input>`; không đưa họ tên/email/user_id vào prompt.
3. **Cấp token** (`POST /ai/realtime/token`, 201): khách 403 → kill-switch `ff.ai.voice_realtime` → `@ExamLocked` (403) → đồng ý
   `voice_processing` đúng phiên bản (403 `consent_required`) → gate `voice_realtime` → còn ≥ 1 phút `voice_minutes` (429) → kịch
   bản hợp chương trình (400 `scenario_unavailable`) → một phiên mở/người (khoá advisory, 409 `session_open`). `max_seconds` =
   min(trần kịch bản, phút còn lại × 60). Token HS256 tự ký bằng `jose` (iss = API key, sub = `learner-<sha256 16 hex>` – không lộ
   user_id), grant chỉ vào đúng phòng `allingo-rt-<session_id>`, chỉ phát micro, hết hạn sau 120 giây vào phòng + max_seconds.
4. **Kịch bản**: free_talk (mọi chương trình), ielts_part1/2/3 + mock_examiner (IELTS), toeic_q11 (TOEIC); trần 3–15 phút. Ngôn ngữ
   hội thoại theo `target_language` của chương trình (en/ja/zh).
5. **Tính phút** (`learn.voice_sessions`, migration 0018, learning sở hữu): created → active khi agent bắt đầu hoặc webhook
   `participant_joined` của người học; kết thúc (client `POST …/end`, webhook `participant_left`/`room_finished`, agent hết giờ, lỗi) →
   giây = kết thúc − started_at, làm tròn lên phút, ≤ max_seconds, < 5 giây = 0; idempotent bằng khoá dòng; tiêu `voice_minutes`
   (Free 5/tháng, Pro 60/tháng – seed, admin sửa được); outbox `voice_session.ended` cùng transaction; đóng phòng (Twirp DeleteRoom).
   Agent nhắc sắp hết giờ trước 30 giây và dừng cứng ở max_seconds. Job `voice.sessions_sweep` (mỗi phút ở worker): quá hạn vào phòng
   → expired (0 phút); active quá max_seconds + 2′ (mất webhook) → kết thúc theo trần.
6. **Webhook** `POST /webhooks/livekit` (công khai): `Authorization` JWT HS256 (LIVEKIT_API_SECRET) + claim `sha256` =
   base64(SHA-256(thân thô)) – bootstrap giữ `req.rawBody` cho `application/json` và `application/webhook+json`.
7. **Riêng tư**: không ghi âm, không lưu transcript; `usage` chỉ số token/model; purger `learning.voice_sessions` khi xoá tài khoản.
8. **Chế độ** `VOICE_REALTIME_MODE=auto`: đủ LIVEKIT_URL/KEY/SECRET → LiveKit; thiếu → phòng giả lập (dev/test – web `MockVoiceRoom`,
   không có âm thanh) hoặc tắt (production). Dev thật: `docker compose --profile voice up -d livekit` (livekit-server v1.13.10 `--dev`).

## Alternatives considered
- OpenAI Realtime qua WebRTC trực tiếp từ trình duyệt (khoá tạm) – ràng client vào một nhà cung cấp, khó đo phút/chặn ở server;
  `livekit-server-sdk` cho token/webhook – chỉ cần ~60 dòng `jose`, tránh thêm phụ thuộc trực tiếp bản rất mới.
- Tính phút theo token model – không ổn định giữa nhà cung cấp; người học hiểu "phút" dễ hơn.

## Consequences
- Bật thật cần: dự án LiveKit (Cloud hoặc tự host) + cấu hình webhook tới `/v1/webhooks/livekit`, khoá Google AI có quyền Live API,
  triển khai tiến trình `start:voice-agent` (Terraform/Đợt 6), theo dõi chi phí/phút thực tế để chỉnh hạn mức và bảng giá.
- E2E chỉ kiểm phòng giả lập; luồng âm thanh thật (độ trễ, ngắt lời, chất lượng phản hồi) cần thử thủ công trên môi trường có
  LiveKit + Gemini và người duyệt nội dung kịch bản.
