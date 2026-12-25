# @allingo/mobile – app iOS/Android (Expo SDK 58, ADR-0018, ADR-0050)

App học dùng chung `@allingo/schemas`, `@allingo/api-client` (chế độ bearer), `@allingo/i18n` (5 ngôn ngữ, nhánh `mobile`) với web.
Không bán gói trong app (không IAP – ADR-0018): đăng ký/mua gói mở web.

## Màn hình (Expo Router)
| Tab / route | Nội dung | API |
| --- | --- | --- |
| `/login` | Đăng nhập email/mật khẩu (`X-Client: mobile` → access + refresh token trong body); "Quên mật khẩu?" mở web đăng nhập bằng mã email, "Đăng ký" mở web theo ngôn ngữ app (R4) | `POST /auth/login`, `GET /me` |
| Hôm nay (`/`) | Chuỗi ngày học, phút còn lại, việc của lộ trình | `GET /me/plan/today` |
| Luyện tập | Đề luyện Part / mini → làm bài (`/attempt/[id]`) → kết quả + xem lại (`/result/[id]`) | `GET /programs/{p}/test-sets`, `POST /attempts`, `PUT …/answers`, `POST …/submit`, `GET …/result`, `GET …/review` |
| Ôn từ | Thẻ FSRS đến hạn, lật thẻ, Again/Hard/Good/Easy | `GET /me/srs/due`, `POST /me/srs/review` |
| Nói | Đề Speaking → ghi âm (expo-audio, m4a) → tải lên URL ký → chấm AI | `POST /uploads/presign`, `POST /submissions`, `GET /submissions/{id}` |
| Tài khoản | Chương trình, ngôn ngữ, thông báo, đồng bộ ngoại tuyến, năm ra mắt (không mua bán), Điều khoản/Quyền riêng tư/Xoá tài khoản (web), đăng xuất, **Xoá tài khoản** (R4: xác nhận → xoá push token → `DELETE /me` 72 giờ → đăng xuất) | `PATCH /me`, `POST /auth/logout`, `DELETE /me` |

Câu hỏi: hỗ trợ `mcq_single` (TOEIC Part 1–7 và câu một đáp án của IELTS/JLPT/HSK, có audio); dạng khác hiện "làm trên web".

## Phát hành cửa hàng (v1.2 – R4)
- `app.json` (tĩnh: icon, splash `expo-splash-screen`, adaptive icon + monochrome, icon thông báo, quyền) + `app.config.ts` (env: `DOMAIN`,
  `EXPO_PUBLIC_*`, `EAS_PROJECT_ID`, `EXPO_OWNER`, `APP_VARIANT`, `GOOGLE_SERVICES_JSON` → associated domains/intent filter App Links,
  privacy manifest iOS, iPhone-only) + `eas.json` (development/preview/production, `appVersionSource: remote`). Kiểm tra:
  `DOMAIN=<miền> pnpm --filter @allingo/mobile config:check`, `npx expo-doctor`.
- Asset trong `assets/` sinh bằng `pnpm --filter @allingo/web icons:build` (không sửa tay).
- Buộc cập nhật: `src/app-version.tsx` đọc `GET /flags` → `app_min_version` (cờ `ff.app.min_version`), kiểm khi mở/về foreground.
- Universal/App Links: `app/+native-intent.tsx` → `src/deep-link.ts` (mẫu ở `src/link-patterns.ts`, khớp web `/.well-known/*`).
- Các bước tài khoản Apple/Google/Expo, App Privacy, Data safety: `docs/runbooks/mobile-release.md`.

## Ngoại tuyến
`src/offline/queue.ts`: lượt ôn SRS (idempotent theo `reviewed_at`) và đáp án bài làm (PUT ghi đè, gộp theo attempt) vào hàng đợi
AsyncStorage khi mất mạng; gửi lại khi có mạng (NetInfo) hoặc app về foreground. Dữ liệu đọc (danh sách đề, thẻ) chưa cache ngoại tuyến.

## Thông báo đẩy (Đợt 6 – S216)
`src/push.ts`: Tài khoản → *Bật thông báo* hỏi quyền hệ thống → `getExpoPushTokenAsync({ projectId })` → `POST /me/push-tokens`;
mở app khi đã có quyền → đăng ký lại (không hỏi); đăng xuất → `DELETE /me/push-tokens/{id}`. Bấm thông báo → `pushTargetRoute(data.url)`
(đường dẫn web → tab Hôm nay / Ôn từ / Luyện tập / Nói / Tài khoản, kết quả bài) – không có màn tương ứng thì mở web.
Cần **EAS projectId** trong `app.json` → `extra.eas.projectId` (trống → trạng thái "chưa cấu hình") và khoá APNs / FCM v1 trong
dự án EAS; máy ảo không nhận push (`expo-device`). Server: `EXPO_PUSH_MODE`, `EXPO_ACCESS_TOKEN` (runbook credentials).

## Chạy
```bash
pnpm --filter './packages/*' build          # gói dùng chung (dist)
pnpm --filter @allingo/mobile start         # Expo dev server – Expo Go / dev build
EXPO_PUBLIC_API_URL=http://<ip-máy>:4000/v1 pnpm --filter @allingo/mobile start
pnpm --filter @allingo/mobile typecheck && pnpm --filter @allingo/mobile lint && pnpm --filter @allingo/mobile test
pnpm --filter @allingo/mobile export:check  # Metro đóng gói JS Android (không cần Android SDK)
```
Android emulator gọi API máy chủ qua `10.0.2.2` (mặc định `app.json` → `extra.apiUrl`). Build phát hành (EAS) cần tài khoản Expo,
Apple Developer, Google Play – Đợt 6.

## Chưa làm (SPEC-ISSUES S217–S218, S226)
Biên nhận giao push (`getReceipts`) và thử trên máy thật (S226), cache đọc ngoại tuyến, các dạng câu ngoài
mcq_single, IELTS/TOEIC Writing, voice realtime trên app, đăng nhập Google/Apple.
