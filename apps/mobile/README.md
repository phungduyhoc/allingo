# @allingo/mobile – app iOS/Android (Expo SDK 58, ADR-0018, ADR-0050)

App học dùng chung `@allingo/schemas`, `@allingo/api-client` (chế độ bearer), `@allingo/i18n` (5 ngôn ngữ, nhánh `mobile`) với web.
Không bán gói trong app (không IAP – ADR-0018): đăng ký/mua gói mở web.

## Màn hình (Expo Router)
| Tab / route | Nội dung | API |
| --- | --- | --- |
| `/login` | Đăng nhập email/mật khẩu (`X-Client: mobile` → access + refresh token trong body) | `POST /auth/login`, `GET /me` |
| Hôm nay (`/`) | Chuỗi ngày học, phút còn lại, việc của lộ trình | `GET /me/plan/today` |
| Luyện tập | Đề luyện Part / mini → làm bài (`/attempt/[id]`) → kết quả + xem lại (`/result/[id]`) | `GET /programs/{p}/test-sets`, `POST /attempts`, `PUT …/answers`, `POST …/submit`, `GET …/result`, `GET …/review` |
| Ôn từ | Thẻ FSRS đến hạn, lật thẻ, Again/Hard/Good/Easy | `GET /me/srs/due`, `POST /me/srs/review` |
| Nói | Đề Speaking → ghi âm (expo-audio, m4a) → tải lên URL ký → chấm AI | `POST /uploads/presign`, `POST /submissions`, `GET /submissions/{id}` |
| Tài khoản | Chương trình, ngôn ngữ, đồng bộ ngoại tuyến, xem gói trên web, đăng xuất | `PATCH /me`, `POST /auth/logout` |

Câu hỏi: hỗ trợ `mcq_single` (TOEIC Part 1–7 và câu một đáp án của IELTS/JLPT/HSK, có audio); dạng khác hiện "làm trên web".

## Ngoại tuyến
`src/offline/queue.ts`: lượt ôn SRS (idempotent theo `reviewed_at`) và đáp án bài làm (PUT ghi đè, gộp theo attempt) vào hàng đợi
AsyncStorage khi mất mạng; gửi lại khi có mạng (NetInfo) hoặc app về foreground. Dữ liệu đọc (danh sách đề, thẻ) chưa cache ngoại tuyến.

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

## Chưa làm (SPEC-ISSUES S216–S218)
Push notification (cần EAS projectId + endpoint lưu Expo push token + sender ở growth), cache đọc ngoại tuyến, các dạng câu ngoài
mcq_single, IELTS/TOEIC Writing, voice realtime trên app, đăng nhập Google/Apple.
