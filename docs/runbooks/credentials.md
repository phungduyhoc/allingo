# Runbook: cấp credential nhà cung cấp & kiểm kết nối (Đợt 6 – T2)

Liên quan: [secrets.md](secrets.md) (bảng biến, Key Vault, xoay vòng) · [deploy-staging.md](deploy-staging.md) · `apps/api/src/ops/provider-check/`.

## 1. Kiểm bằng `ops:check`

```bash
pnpm ops:check                         # đọc .env (cục bộ) – bảng kết quả
pnpm ops:check --only=payments,esms    # chỉ một số mục/nhóm (id ở bảng §2 hoặc nhóm: infra, auth, messaging, ai, speech, payments, invoice, observability, integrations)
pnpm ops:check --static                # chỉ luật cấu hình (không gọi mạng) – dùng trong CI trước khi deploy
pnpm ops:check --json --strict         # JSON cho job; --strict: cảnh báo cũng trả mã 1
```

Trên Container Apps (cùng image api, cùng env/secret): `node dist/provider-check.js --json` – chạy bằng job `opscheck` (Terraform, T3) hoặc
`az containerapp exec`. Mã thoát: 0 đạt · 1 có lỗi (hoặc cảnh báo khi `--strict`) · 2 công cụ lỗi.

**Kết quả**: `OK` · `CẢNH BÁO` (chạy được nhưng cần xem lại) · `LỖI` · `BỎ QUA` (chưa cấu hình – chỉ là lỗi nếu mục bắt buộc ở môi trường đó, đánh `*`).
Ở staging/production còn có nhóm **Cấu hình**: luật tĩnh (secret yếu, cookie không Secure, URL http, OTP cố định, provider mock…), production chặt hơn staging.

**Công cụ chỉ đọc**: đổi code giả (Google/Apple trả `invalid_grant` khi client hợp lệ), truy vấn giao dịch không tồn tại (VNPay `91`, MoMo `42`), liệt kê
model AI, xin token Azure Speech/MISA, số dư eSMS, thông tin mẫu ZNS, HeadBucket S3, `PING` Redis. Không gửi email/SMS/ZNS, không tạo đơn, không gọi
model sinh nội dung. Riêng Zalo: lấy access token có thể làm mới token (ghi `ops.provider_tokens` – giống lúc gửi OTP). Không in giá trị secret
(chi tiết còn được che lần hai) – có thể đính JSON vào ticket.

## 2. Bảng nhà cung cấp

| `ops:check` | Nhà cung cấp | Lấy ở đâu | Biến | Thử ở đâu | Ghi chú |
| --- | --- | --- | --- | --- | --- |
| `postgres` | Azure PostgreSQL Flexible | Terraform (`envs/*`) | `DATABASE_URL` | – | Phải là vai trò `allingo_app` (NOBYPASSRLS) sau job `dbtools`; kiểm extension vector/citext/pg_trgm |
| `redis` | Azure Cache for Redis | Terraform | `REDIS_URL` | – | `maxmemory-policy` phải `noeviction` (BullMQ) |
| `storage` | Cloudflare R2 | Terraform (token R2) | `S3_*` | – | HeadBucket media/recordings/invoices |
| `meilisearch` | Meilisearch (Container App nội bộ) | Terraform | `MEILISEARCH_HOST/API_KEY` | – | Chưa có index → `search:reindex` |
| `google_oauth` | Google Cloud Console → APIs & Services → Credentials (OAuth client "Web") | `GOOGLE_CLIENT_ID/SECRET`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Dự án Google "testing" (≤ 100 người thử) | Calendar: bật Calendar API, scope `calendar.app.created`, URI chuyển hướng `…/api/integrations/google-calendar/callback`; xác minh ứng dụng có thể mất vài tuần (S213) |
| `apple_signin` | Apple Developer → Identifiers (Services ID) + Keys (Sign in with Apple, p8) | `APPLE_CLIENT_ID`, `APPLE_TEAM_ID/KEY_ID/PRIVATE_KEY` | – | Cần Apple Developer Program |
| `facebook_login` | Meta for Developers → App → Facebook Login | `FACEBOOK_CLIENT_ID/SECRET` | App chế độ Development | Chuyển Live cần chính sách riêng tư công khai |
| `turnstile` | Cloudflare → Turnstile | `TURNSTILE_SECRET`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Khoá thử của Cloudflare | |
| `email` | SMTP / Resend / Amazon SES | `EMAIL_PROVIDER`, `SMTP_*` / `RESEND_API_KEY` / `SES_*` | Mailpit (dev) | Xác minh tên miền gửi (SPF/DKIM/DMARC) trước beta |
| `esms` | eSMS.vn → Quản lý API + đăng ký brandname | `ESMS_API_KEY/SECRET_KEY/BRANDNAME`, `ESMS_OTP_TEMPLATE` | `ESMS_SANDBOX=true` | Brandname + mẫu OTP phải được nhà mạng duyệt (vài ngày); kiểm brandname chỉ có khi gửi thật |
| `zalo_zns` | Zalo for Developers (app) + Zalo OA + ZNS | `ZALO_APP_ID/APP_SECRET`, `ZALO_ZNS_REFRESH_TOKEN`, `ZALO_ZNS_OTP_TEMPLATE_ID` | `ZALO_ZNS_MODE=development` | Xem §3 |
| `expo_push` | Expo (EAS) → Project → Credentials → *Enhanced push security* | `EXPO_PUSH_MODE`, `EXPO_ACCESS_TOKEN` | – | App cần `extra.eas.projectId` (EAS) + APNs key / FCM v1 cấu hình trong EAS; token thiết bị đăng ký qua `POST /me/push-tokens` |
| `web_push` | Tự sinh | `VAPID_PUBLIC_KEY/PRIVATE_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | – | `pnpm --filter @allingo/api push:vapid`; đổi khoá = mọi trình duyệt đăng ký lại |
| `gemini` | Google AI Studio / Vertex | `GOOGLE_GENERATIVE_AI_API_KEY` | – | Kiểm có model `GEMINI_*` (cả Live khi bật voice) |
| `anthropic` | Anthropic Console | `ANTHROPIC_API_KEY` | – | |
| `openai` | OpenAI Platform | `OPENAI_API_KEY` | – | |
| `langfuse` | Langfuse Cloud / tự host | `LANGFUSE_PUBLIC_KEY/SECRET_KEY/BASE_URL` | – | `user_id` băm trong trace |
| `azure_speech` | Azure Portal → AI Speech (region `southeastasia`) | `AZURE_SPEECH_KEY/REGION` | Gói F0 (giới hạn 20 TTS/phút) | Kiểm giọng `TTS_DEFAULT_VOICE`, ja-JP-Nanami, zh-CN-Xiaoxiao |
| `livekit` | LiveKit Cloud → Project → Keys | `LIVEKIT_URL/API_KEY/API_SECRET` | `livekit-server --dev` (compose profile `voice`) | Webhook `…/v1/webhooks/livekit` cấu hình ở dashboard; agent chạy `start:voice-agent` |
| `vnpay` | VNPay (hợp đồng merchant) | `VNPAY_TMN_CODE/HASH_SECRET`, `VNPAY_*_URL` | sandbox.vnpayment.vn | Production: đổi URL, công cụ báo lỗi nếu còn sandbox |
| `momo` | MoMo Business | `MOMO_PARTNER_CODE/ACCESS_KEY/SECRET_KEY`, `MOMO_ENDPOINT` | test-payment.momo.vn | |
| `zalopay` | ZaloPay Merchant | `ZALOPAY_APP_ID/KEY1/KEY2`, `ZALOPAY_ENDPOINT` | sb-openapi.zalopay.vn | Phản hồi lạ cho giao dịch không tồn tại → cảnh báo kiểm tay |
| `misa` | MISA meInvoice (tài khoản tích hợp) | `MISA_MEINVOICE_*`, `EINVOICE_SELLER_*` | testapi.meinvoice.vn | Ký hiệu hoá đơn + kiểu ký theo đăng ký với CQT (runbook invoices) |
| `posthog`, `posthog_api` | PostHog → Project settings / Personal API keys | `POSTHOG_KEY/HOST`, `POSTHOG_PERSONAL_API_KEY/PROJECT_ID` | – | Personal key chỉ cần quyền đọc (báo cáo beta) |
| `sentry` | Sentry → Project → Client Keys (DSN) | `SENTRY_DSN` (+ `NEXT_PUBLIC_SENTRY_DSN`) | – | Chỉ kiểm định dạng + máy chủ phản hồi |
| `otel` | Collector (Container App nội bộ) | `OTEL_ENABLED`, `OTEL_EXPORTER_OTLP_ENDPOINT` | – | |
| `youtube` | Google Cloud Console → YouTube Data API v3 → API key (giới hạn theo API) | `YOUTUBE_API_KEY` | – | Quota mặc định 10.000 đơn vị/ngày |

Expo/EAS (push app mobile) và tài khoản Apple Developer/Google Play cho app: xem `apps/mobile/README.md`.

## 3. Zalo OA – cấp token lần đầu & cấp lại

1. Tạo app ở Zalo for Developers, liên kết Official Account, bật sản phẩm ZNS; tạo mẫu OTP (tham số mã đặt tên `otp` hoặc đổi
   `ZALO_ZNS_OTP_PARAM`) và chờ duyệt → lấy `template_id`.
2. Cấp quyền OA cho app theo OAuth v4 (authorization code + PKCE) → nhận **refresh token** (sống 3 tháng, dùng một lần).
3. Đặt Key Vault `zalo-app-secret`, `zalo-zns-refresh-token`; TF đặt `ZALO_APP_ID`, `ZALO_ZNS_OTP_TEMPLATE_ID` → triển khai revision mới.
4. `pnpm ops:check --only=zalo_zns` (hoặc job `opscheck`): lần đầu API dùng refresh token ban đầu, nhận cặp token mới và lưu **mã hoá** ở
   `ops.provider_tokens`; từ đó tự làm mới khi access token còn < 5 phút (~25 giờ/lần), mỗi lần làm mới kéo dài hạn refresh token.
5. **Cấp lại** khi `ops:check` báo `refresh_failed`/`no_refresh_token` hoặc cảnh báo còn < 14 ngày (OA không gửi tin > 3 tháng, app bị thu hồi
   quyền, đổi `INTEGRATION_ENCRYPTION_KEY`): làm lại bước 2, cập nhật secret `zalo-zns-refresh-token`, triển khai revision mới – API nhận ra
   giá trị mới (băm khác `bootstrap_hash`) và dùng thay token đã xoay.
6. Trong lúc ZNS lỗi, OTP qua Zalo tự gửi lại bằng SMS (`OTP_ZALO_FALLBACK_SMS=true`, cần eSMS) – response trả `channel: sms`.

## 4. Thứ tự đề xuất trước beta

1. Hạ tầng staging (Terraform) → `postgres`, `redis`, `storage`, `meilisearch` OK; nhóm **Cấu hình** không còn LỖI.
2. Email + kênh OTP số điện thoại (eSMS, ZNS) – đăng nhập không mật khẩu phụ thuộc vào đây.
3. Google/Apple/Facebook; Turnstile.
4. Khoá AI → chạy eval (`pnpm eval:run`) trước khi bật model thật; Azure Speech.
5. Cổng thanh toán sandbox → thanh toán thử trên staging; MISA test.
6. Sentry, OTel, PostHog; cuối cùng LiveKit + Gemini Live, YouTube, Google Calendar.

## 5. Lưu ý bảo mật

- Không dán secret vào chat/ticket/PR; đặt thẳng vào Key Vault (runbook secrets §2). `ops:check` không in giá trị secret.
- Credential production chỉ người có vai trò DevOps đọc được; staging dùng tài khoản sandbox riêng của từng nhà cung cấp.
- Sau khi xoay một secret: chạy lại `ops:check --only=<id>` để xác nhận trước khi thu hồi khoá cũ.
