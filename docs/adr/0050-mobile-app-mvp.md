# ADR-0050: App mobile MVP – Expo SDK 58 + Expo Router, token bearer trong kho an toàn, hàng đợi ngoại tuyến idempotent

- **Trạng thái:** Accepted
- **Ngày:** 2026-11-18
- **Nguồn:** Kế hoạch Đợt 5; ADR-0018 (Expo dùng chung packages/*, không IAP năm 1); FEATURE-STATUS #92

## Context
- ADR-0018 chọn Expo nhưng chưa có `apps/mobile`. API đã hỗ trợ `X-Client: mobile` (refresh token trong body) và bearer.
- Monorepo pnpm (cách ly node_modules), React của web 19.3.1; React Native cần bộ phiên bản khớp SDK.

## Decision
1. **Expo SDK 58** (expo 58.0.23, React Native 0.88.1, React 19.3.0) + **Expo Router** (file-based, tab + stack); phiên bản thư viện
   native do `expo install` chọn theo SDK. Metro mặc định của SDK cho monorepo (`unstable_enablePackageExports`); gói dùng chung đọc
   từ `dist`. Kiểm `expo export --platform android` (Metro → Hermes) thay cho build native trong CI.
2. **Xác thực**: `@allingo/api-client` chế độ `bearer` (tự refresh 1 lần khi 401), header `X-Client: mobile` + `Accept-Language`;
   access token chỉ trong bộ nhớ, refresh token trong `expo-secure-store` (Keychain/Keystore) – không AsyncStorage, không log.
   Đăng ký/mua gói mở web (không IAP).
3. **i18n**: `use-intl` (lõi của next-intl, cùng bản 4.14.9) với `messages` của `@allingo/i18n` (5 ngôn ngữ, fallback như web),
   nhánh mới `mobile`; ngôn ngữ = hồ sơ người dùng → máy.
4. **Ngoại tuyến**: hàng đợi AsyncStorage cho thao tác idempotent – lượt ôn SRS (khoá `(card_id, reviewed_at)` của server) và đáp
   án bài làm (PUT ghi đè, gộp theo attempt, bản mới nhất thắng); gửi theo thứ tự khi có mạng/foreground; mạng/5xx/429 → giữ,
   4xx khác → bỏ. Nộp bài gửi hết hàng đợi trước.
5. **Phạm vi MVP**: Hôm nay, Luyện tập (mcq_single + audio, phản hồi chế độ practice, kết quả + xem lại), Ôn từ FSRS, Speaking
   (expo-audio m4a → presign → submissions, consent `voice_processing` hỏi khi 403), Tài khoản. Test: Jest `jest-expo` + Testing
   Library (logic + render), typecheck strict, ESLint chung.

## Alternatives considered
- `node-linker=hoisted` cho cả repo – phá cách ly phụ thuộc của web/API; React Navigation thuần – Expo Router giảm mã điều hướng.
- Lưu cả access token vào SecureStore – không cần (15 phút, refresh khi mở app).

## Consequences
- Push notification chưa có: cần EAS projectId (`getExpoPushTokenAsync`), endpoint lưu Expo push token và sender Expo trong growth
  (ops.push_subscriptions hiện chỉ cho Web Push VAPID) – làm khi có tài khoản Expo/Apple/Google (Đợt 6).
- Chưa kiểm trên thiết bị thật/emulator; build phát hành (EAS Build/Submit) và chính sách cửa hàng ở Đợt 6.
