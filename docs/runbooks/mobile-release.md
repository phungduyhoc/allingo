# Runbook: phát hành app iOS/Android (Expo/EAS) và PWA / Microsoft Store – bản 1.0

> Dành cho chủ dự án dùng **tài khoản nhà phát triển CÁ NHÂN**. Mã đã sẵn sàng (v1.2 – R4): icon/splash, `apps/mobile/app.config.ts`,
> `apps/mobile/eas.json`, xoá tài khoản trong app + trang công khai, buộc cập nhật (`ff.app.min_version`), Universal/App Links, PWA
> (manifest, ảnh chụp, banner cài đặt). Năm ra mắt **không bán gì trong app** (ADR-0055) → không cần IAP. Chưa có miền: mọi URL lấy từ
> env (`DOMAIN` …) – không sửa mã khi có miền.

## 0. Thứ tự và thời gian (đọc trước)

| Tuần | Việc | Vì sao sớm |
| --- | --- | --- |
| T0 | Mua miền, chạy production (bộ VPS – `docs/runbooks/deploy-vps.md`), đăng ký Apple Developer + Google Play Console + Expo | Apple duyệt tài khoản 1–2 ngày; Google xác minh danh tính vài ngày |
| T0 + 1 | Build Android đầu tiên → **closed testing với ≥ 12 người thử liên tục 14 ngày** | Tài khoản Play cá nhân (tạo sau 11/2023) **không được lên production** khi chưa xong bước này – bắt đầu càng sớm càng tốt |
| T0 + 1 | Build iOS → TestFlight (nội bộ) | Song song |
| T0 + 3 | Nộp App Review (iOS), xin quyền production (Play) sau đủ 14 ngày | Review iOS thường 1–3 ngày, Play "production access" ~7 ngày |
| Bất kỳ | PWA cài từ trình duyệt (không cần cửa hàng); Microsoft Store qua PWABuilder | Không phụ thuộc hai cửa hàng trên |

## 1. Chuẩn bị chung (một lần)

1. **Miền + production chạy ổn**: `https://app.<DOMAIN>` (web), `https://api.<DOMAIN>/v1` (API) theo bố cục Caddy của bộ VPS.
2. **Biến môi trường web** (`.env` production của web – đọc lúc chạy, không cần build lại):

   | Biến | Giá trị | Dùng cho |
   | --- | --- | --- |
   | `IOS_TEAM_ID` | Team ID 10 ký tự (Apple Developer → Membership) | `/.well-known/apple-app-site-association` |
   | `IOS_BUNDLE_ID` | để trống (= `vn.allingo.app`) | như trên |
   | `ANDROID_PACKAGE` | để trống (= `vn.allingo.app`) | `/.well-known/assetlinks.json` |
   | `ANDROID_SHA256_CERT_FINGERPRINTS` | SHA-256 khoá ký Play App Signing (+ khoá upload EAS), phân cách dấu phẩy | như trên |
   | `PLAY_STORE_APP_ID` / `APP_STORE_URL` | điền **sau khi** app lên cửa hàng | manifest PWA `related_applications` |
   | `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | `pnpm --filter @allingo/api push:vapid` | Web Push của PWA (thiếu → 503 `server_disabled`) |
   | `EXPO_PUSH_MODE` / `EXPO_ACCESS_TOKEN` (API) | `expo` / token Expo (tuỳ chọn – bật "Enhanced security") | gửi push tới app |

   Kiểm tra: `curl -sI https://app.<DOMAIN>/.well-known/apple-app-site-association` → `200`, `content-type: application/json`, **không**
   chuyển hướng; `curl -s https://app.<DOMAIN>/.well-known/assetlinks.json`. Chưa điền env → 404 (đúng thiết kế).
3. **Trang bắt buộc của cửa hàng** (đã có, chỉ cần miền):
   - Chính sách quyền riêng tư: `https://app.<DOMAIN>/vi/legal/privacy` (bản tiếng Anh `/en/legal/privacy`).
   - Điều khoản: `https://app.<DOMAIN>/vi/legal/terms`.
   - Xoá tài khoản (Google Play bắt buộc): `https://app.<DOMAIN>/vi/legal/account-deletion`.
   - Hỗ trợ: `https://app.<DOMAIN>/vi/contact`.
4. **Tài khoản demo cho người duyệt**: đăng ký trên web production một tài khoản (email + mật khẩu ≥ 12 ký tự), làm vài đề để có dữ liệu.
   Không dùng tài khoản thật của bạn.
5. **Phiên bản tối thiểu**: seed core đã tạo `ff.app.min_version = {ios: 1.0.0, android: 1.0.0}`. Khi phải buộc cập nhật (đổi API
   không tương thích): `PUT /v1/admin/flags/ff.app.min_version` body `{"enabled": true, "rules": {"config": {"ios": "1.1.0",
   "android": "1.1.0", "message": {"vi": "…", "en": "…"}, "ios_store_url": "https://apps.apple.com/app/id<số>"}}}`. Sai định dạng → 400.

## 2. Expo / EAS (miễn phí)

```bash
npm i -g eas-cli          # hoặc: pnpm dlx eas-cli …
eas login                 # tài khoản Expo cá nhân
cd apps/mobile
eas init                  # tạo project → in ra projectId (UUID)
```

- Ghi `projectId` vào `app.json` → `expo.extra.eas.projectId` (không phải bí mật, nên commit) **hoặc** đặt env `EAS_PROJECT_ID` ở máy và
  trên EAS. Đặt `EXPO_OWNER=<tên tài khoản Expo>` nếu `eas` báo thiếu owner.
- Biến môi trường build (theo `environment` của profile trong `eas.json`):

```bash
eas env:create --environment production --name DOMAIN --value <DOMAIN> --visibility plaintext
eas env:create --environment production --name EAS_PROJECT_ID --value <projectId> --visibility plaintext
# preview (staging) – nếu có máy chủ thử:
eas env:create --environment preview --name EXPO_PUBLIC_API_URL --value https://api.staging.<DOMAIN>/v1 --visibility plaintext
eas env:create --environment preview --name EXPO_PUBLIC_WEB_URL --value https://app.staging.<DOMAIN> --visibility plaintext
```

- Kiểm tra cấu hình trước mỗi build: `DOMAIN=<DOMAIN> pnpm --filter @allingo/mobile config:check` và `npx expo-doctor` (A497: cảnh báo
  "duplicate react" là đã biết, bỏ qua).
- Profile: `development` (dev client, id `.dev`), `preview` (cài nội bộ – APK Android / ad-hoc iOS), `production` (cửa hàng – AAB, số build
  tự tăng trên EAS: `cli.appVersionSource = remote`). Tăng phiên bản người dùng thấy: sửa `expo.version` trong `app.json` (1.0.1…).
- Monorepo: EAS tự cài pnpm workspace; script `eas-build-post-install` build `@allingo/schemas`, `api-client`, `i18n`, `fsrs` trước khi
  Metro đóng gói.

## 3. iOS – Apple Developer Program cá nhân ($99/năm)

1. **Đăng ký**: <https://developer.apple.com/programs/enroll/> → "Individual / Sole Proprietor" bằng Apple ID có xác thực 2 bước. Tên hiển
   thị trên App Store là **họ tên thật** của bạn (tài khoản cá nhân). Không cần D-U-N-S.
2. **Identifier**: Certificates, Identifiers & Profiles → Identifiers → `vn.allingo.app` với capability **Push Notifications** và
   **Associated Domains** (EAS có thể tự tạo ở bước build – kiểm tra lại capability).
3. **App Store Connect → My Apps → +**: iOS, tên `Allingo` (nếu trùng: `Allingo – Luyện thi AI`), ngôn ngữ chính **Vietnamese**, bundle
   `vn.allingo.app`, SKU `allingo-ios`. Ghi **Apple ID** của app (dãy số ở App Information) → thêm vào `apps/mobile/eas.json`:
   `"submit": {"production": {"ios": {"ascAppId": "<số>"}}}`.
4. **Chứng chỉ + push**: `eas credentials -p ios` → để EAS tạo Distribution Certificate + Provisioning Profile; mục **Push
   Notifications** → tạo **APNs Key** (.p8 – tối đa 2 khoá/tài khoản, EAS giữ hộ).
5. **Team ID** → `IOS_TEAM_ID` của web (mục 1.2) → AASA trả 200. Apple lấy AASA qua CDN (có thể trễ vài giờ):
   `curl -s https://app-site-association.cdn-apple.com/a/v1/app.<DOMAIN>`.
6. **Build + TestFlight**:

```bash
cd apps/mobile
eas build -p ios --profile production
eas submit -p ios --latest          # tải lên App Store Connect → TestFlight
```

   TestFlight → Internal Testing: thêm chính bạn (tối đa 100 người nội bộ, không cần duyệt). Thử: đăng nhập, làm đề, ghi âm Speaking,
   bật thông báo (nhận push), mở liên kết `https://app.<DOMAIN>/vi/toeic/dashboard` từ Notes/Mail → mở thẳng app, Tài khoản → Xoá tài
   khoản (dùng tài khoản thử).
7. **App Privacy** (App Store Connect → App Privacy) – trả lời đúng như sau; **không dùng dữ liệu để theo dõi (Tracking: No)**:

   | Loại dữ liệu | Thu thập | Liên kết với danh tính | Mục đích |
   | --- | --- | --- | --- |
   | Contact Info → Email Address | Có (đăng nhập) | Có | App Functionality |
   | Identifiers → User ID | Có (mã tài khoản) | Có | App Functionality |
   | Identifiers → Device ID | Có (push token của thiết bị, khi bật thông báo) | Có | App Functionality |
   | User Content → Audio Data | Có (ghi âm Speaking/phát âm – xử lý bằng Azure AI Speech + mô hình AI) | Có | App Functionality |
   | User Content → Other User Content | Có (đáp án, bài làm) | Có | App Functionality |
   | Usage Data → Product Interaction | Có (tiến độ học, lượt ôn, bài đã làm) | Có | App Functionality, Analytics |
   | Mọi loại khác (Location, Contacts, Health, Financial, Browsing, Search, Diagnostics, Purchases…) | Không | – | – |

   Privacy manifest đã khai trong `app.config.ts` (A495). Privacy Policy URL: `https://app.<DOMAIN>/vi/legal/privacy`.
8. **Thông tin cửa hàng**: Category **Education**; Price **Free**; không In-App Purchase. Age rating: trả lời bảng câu hỏi trung thực (không
   bạo lực/người lớn/cờ bạc; có **nội dung do AI tạo / trò chuyện với AI** – chọn "Có" nếu được hỏi) và chấp nhận mức Apple tính.
   Export compliance: đã khai `usesNonExemptEncryption: false` → không hỏi.
9. **Ảnh chụp**: bắt buộc iPhone **6.9"** (1320 × 2868 hoặc 1290 × 2796), 3–10 ảnh – chụp trên Simulator iPhone 16/17 Pro Max (bản
   `development-simulator` hoặc TestFlight). Không cần iPad (`supportsTablet: false`).
10. **Review notes** (App Review Information) – mẫu:

    > Allingo is a free exam-prep app (TOEIC/IELTS/JLPT/HSK). During our launch year every feature is free; there are no purchases and no
    > links to purchase. Demo account: `<email>` / `<mật khẩu>`. Microphone is used only when the user taps Record in the Speaking tab.
    > Push notifications are optional (Account → Enable notifications). Account deletion: Account tab → Delete account (or
    > https://app.<DOMAIN>/en/legal/account-deletion). Registration is also available on our website.

    Rủi ro đã biết: người duyệt có thể yêu cầu **đăng ký ngay trong app** (hiện đăng ký mở web – Guideline 5.1.1). Nếu bị từ chối: thêm màn
    đăng ký gọi `POST /auth/register` (API đã hỗ trợ `X-Client: mobile`). Nếu sau này thêm đăng nhập Google trong app → phải thêm **Sign in
    with Apple** (Guideline 4.8).
11. **Submit for Review** → chọn build TestFlight → phát hành thủ công sau khi duyệt.

## 4. Android – Google Play Console cá nhân ($25 một lần)

1. **Đăng ký**: <https://play.google.com/console/signup> → loại **Personal**, xác minh danh tính (CCCD/hộ chiếu) và xác minh bằng **thiết bị
   Android thật** (ứng dụng Play Console). Địa chỉ liên hệ hiển thị công khai.
2. **Create app**: tên `Allingo`, ngôn ngữ mặc định **Vietnamese – vi-VN**, App, **Free**, đồng ý các cam kết.
3. **Firebase (push FCM v1)**: <https://console.firebase.google.com> → tạo project → Add app Android `vn.allingo.app` → tải
   `google-services.json` (KHÔNG commit – `.gitignore`):

```bash
eas env:create --environment production --type file --name GOOGLE_SERVICES_JSON --value ./google-services.json
# Khoá dịch vụ FCM v1: Firebase → Project settings → Service accounts → Generate new private key (JSON), rồi:
eas credentials -p android     # → Push Notifications: FCM V1 → upload JSON
```

4. **Build + tải lên lần đầu (làm tay – API Play chỉ dùng được sau lần đầu)**:

```bash
cd apps/mobile
eas build -p android --profile production     # AAB; EAS tạo khoá upload
```

   Play Console → Testing → **Internal testing** → Create release → tải `.aab` từ trang build EAS → Save → Review → Rollout.
5. **Vân tay khoá ký** (App Links): Play Console → Test and release → Setup → **App signing** → copy **SHA-256** của "App signing key" (+
   "Upload key" nếu muốn bản cài nội bộ cũng mở liên kết) → `ANDROID_SHA256_CERT_FINGERPRINTS` của web. Kiểm tra trên máy:
   `adb shell pm get-app-links vn.allingo.app` → `verified`.
6. **Closed testing ≥ 12 người × 14 ngày liên tục (bắt buộc với tài khoản cá nhân)**: Testing → Closed testing → tạo track → Testers:
   Google Group hoặc danh sách email (mời 15–20 người để dự phòng) → gửi link tham gia → mọi người **opt-in và giữ app cài** suốt 14 ngày.
   Sau đó Dashboard → **Apply for production** (trả lời bảng hỏi về đợt thử) → chờ duyệt (~7 ngày).
7. **Data safety** (App content → Data safety):

   | Mục | Trả lời |
   | --- | --- |
   | Thu thập/chia sẻ dữ liệu người dùng? | Có thu thập; **không chia sẻ** (nhà cung cấp xử lý hộ – Azure, Google/Anthropic/OpenAI – không tính là "sharing") |
   | Mã hoá khi truyền | Có (HTTPS) |
   | Người dùng yêu cầu xoá dữ liệu | Có – trong app (Tài khoản → Xoá tài khoản) và URL `https://app.<DOMAIN>/vi/legal/account-deletion` |
   | Personal info → Email address | Thu thập, bắt buộc – Account management, App functionality |
   | Personal info → User IDs | Thu thập, bắt buộc – Account management, App functionality |
   | Audio → Voice or sound recordings | Thu thập, **tuỳ chọn** – App functionality (chấm Speaking/phát âm) |
   | App activity → App interactions; Other user-generated content | Thu thập, bắt buộc – App functionality, Analytics |
   | Device or other IDs | Thu thập, tuỳ chọn (push token khi bật thông báo) – App functionality |
   | Location, Contacts, Financial, Health, Photos, Files, Web history… | Không |

8. **Các mục App content khác**: Privacy policy URL; **App access** – "All or some functionality is restricted" → nhập tài khoản demo;
   **Ads**: No; **Content rating** (IARC): Education/Reference, không bạo lực… → thường "Everyone/3+"; **Target audience**: chọn **13+**
   (không chọn dưới 13 để không thuộc chương trình Families); News app: No; Government/Financial/Health: No; **Account deletion**: URL ở
   mục 7.
9. **Store listing**: tên ≤ 30 ký tự, mô tả ngắn ≤ 80, mô tả đầy đủ; icon 512 × 512 (dùng `apps/web/public/icons/icon-512.png`); feature
   graphic 1024 × 500; ≥ 2 ảnh điện thoại (16:9 hoặc 9:16, cạnh 320–3840 px).
10. **Gửi tự động lần sau**: tạo service account trong Google Cloud, cấp quyền "Release manager" trong Play Console → Users and permissions,
    lưu JSON ở `apps/mobile/.secrets/google-play-service-account.json` (gitignore) **hoặc** tải lên EAS (`eas credentials`) rồi bỏ dòng
    `serviceAccountKeyPath` trong `eas.json`:

```bash
eas submit -p android --profile production --latest     # vào track internal (bản nháp) – promote trong Play Console
```

## 5. PWA – cài từ trình duyệt (không cần cửa hàng)

Hướng dẫn cho người dùng (đưa vào trang trợ giúp/FAQ nếu cần):

| Nền tảng | Cách cài |
| --- | --- |
| Android (Chrome/Edge/Samsung Internet) | Mở `https://app.<DOMAIN>` → banner "Cài Allingo" (từ lần truy cập thứ 2) hoặc menu ⋮ → **Cài đặt ứng dụng** |
| iPhone/iPad (Safari, iOS 16.4+) | Safari → nút **Chia sẻ** → **Thêm vào MH chính** (banner trong web hướng dẫn) – nhận thông báo đẩy sau khi mở từ MH chính |
| Windows (Edge/Chrome) | Biểu tượng **Cài đặt** trên thanh địa chỉ hoặc menu → Apps → Install Allingo |
| macOS | Chrome/Edge: biểu tượng cài trên thanh địa chỉ; Safari 17+: File → **Add to Dock** |

Kiểm tra trước khi công bố: Chrome DevTools → Application → Manifest (không lỗi, có icon maskable + screenshots), Lighthouse/PWABuilder
report; `pnpm --filter @allingo/web exec playwright test e2e/pwa.spec.ts`. Ảnh chụp manifest: `PWA_SHOTS=1 pnpm exec playwright test
e2e/store-screenshots.spec.ts --project=chromium` (trong `apps/web`). Icon: `pnpm --filter @allingo/web icons:build`.

## 6. Microsoft Store qua PWABuilder (tài khoản cá nhân – miễn phí)

1. **Partner Center**: <https://partner.microsoft.com/dashboard/registration> → đăng ký tài khoản nhà phát triển **Individual** (Microsoft
   miễn phí phí đăng ký cho cá nhân từ 2025; xác minh danh tính).
2. **Giữ tên**: Apps and games → New product → **MSIX or PWA app** → đặt tên `Allingo` → ghi lại *Package/Identity/Name*, *Publisher*
   (`CN=…`) và *Publisher display name* (Product management → Product identity).
3. **PWABuilder**: <https://www.pwabuilder.com> → nhập `https://app.<DOMAIN>` → xem điểm manifest/SW (đã có icon 512 any + maskable,
   screenshots, shortcuts, `display_override`, `launch_handler`) → **Package for stores → Windows** → điền 3 giá trị ở bước 2, Version
   `1.0.0.0` → tải gói (`.msixbundle` + `.classic.appxbundle`).
4. **Submission**: Pricing Free; Properties – Category **Education**, Privacy policy URL; Age ratings (IARC); Packages – tải gói bước 3;
   Store listing – mô tả + ít nhất 1 ảnh chụp (≥ 1366 × 768; dùng `apps/web/public/screenshots/wide-*.png` phóng lớn hoặc chụp mới) →
   Submit (duyệt 1–3 ngày).
5. Cập nhật nội dung web **không cần** nộp lại; chỉ đóng gói lại khi đổi manifest/icon/tên.

## 7. Biến môi trường – tổng hợp

| Biến | Nơi đặt | Ghi chú |
| --- | --- | --- |
| `DOMAIN` | EAS env (production) / shell local | API `https://api.<DOMAIN>/v1`, web `https://app.<DOMAIN>`, liên kết app `app.<DOMAIN>` |
| `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_WEB_URL` | EAS env (preview/staging) | ghi đè suy luận từ `DOMAIN` |
| `EAS_PROJECT_ID`, `EXPO_OWNER` | EAS env + shell | hoặc ghi projectId vào `app.json` |
| `APP_LINK_HOST` | EAS env (tuỳ chọn) | khi web không ở `app.<DOMAIN>` |
| `EXPO_PUBLIC_IOS_STORE_URL`, `EXPO_PUBLIC_ANDROID_STORE_URL` | EAS env (sau khi có trang cửa hàng) | nút "Cập nhật ngay" (Android mặc định trang Play theo package) |
| `GOOGLE_SERVICES_JSON` | EAS env kiểu **file** | FCM v1 cho push Android |
| `IOS_TEAM_ID`, `IOS_BUNDLE_ID`, `ANDROID_PACKAGE`, `ANDROID_SHA256_CERT_FINGERPRINTS` | env web production | `/.well-known/*` |
| `PLAY_STORE_APP_ID`, `APP_STORE_URL` | env web production | manifest `related_applications` |
| `VAPID_*` | env API | Web Push PWA |
| `EXPO_PUSH_MODE`, `EXPO_ACCESS_TOKEN` | env API | push app (runbook credentials) |

## 8. Checklist ra mắt

| # | Hạng mục | Kiểm tra | Xong |
| --- | --- | --- | --- |
| 1 | Production web/API chạy trên `app.`/`api.<DOMAIN>` | `/v1/health/ready` 200 | ☐ |
| 2 | `/.well-known/apple-app-site-association` và `assetlinks.json` 200 JSON | `curl -sI` không redirect | ☐ |
| 3 | Trang privacy / terms / account-deletion / contact mở được (vi + en) | trình duyệt | ☐ |
| 4 | `ff.app.min_version` = 1.0.0/1.0.0, `ff.billing.checkout` tắt | `GET /v1/flags` | ☐ |
| 5 | Tài khoản demo có dữ liệu | đăng nhập app | ☐ |
| 6 | EAS projectId + env production | `DOMAIN=… pnpm --filter @allingo/mobile config:check` | ☐ |
| 7 | iOS: build production → TestFlight thử đủ luồng (đăng nhập, đề, Speaking, push, link, xoá TK) | TestFlight | ☐ |
| 8 | iOS: App Privacy, age rating, ảnh 6.9", review notes, URL privacy | App Store Connect | ☐ |
| 9 | Android: AAB lên internal testing (tay), FCM v1 hoạt động | Play Console | ☐ |
| 10 | Android: closed testing ≥ 12 người × 14 ngày → Apply for production | Play Console | ☐ |
| 11 | Android: Data safety, content rating, target audience 13+, account deletion URL, App access | Play Console | ☐ |
| 12 | App Links `verified`, Universal Links mở app | `adb shell pm get-app-links`, Notes trên iPhone | ☐ |
| 13 | PWA: manifest không lỗi, cài được trên Android/Windows/macOS/iOS | DevTools + thiết bị | ☐ |
| 14 | Microsoft Store: gói PWABuilder đã nộp | Partner Center | ☐ |
| 15 | Sau khi lên cửa hàng: `PLAY_STORE_APP_ID`, `APP_STORE_URL`, `EXPO_PUBLIC_*_STORE_URL` | manifest + màn cập nhật | ☐ |

## 9. Phát hành bản cập nhật

1. Sửa `expo.version` trong `apps/mobile/app.json` (semver – người dùng thấy); số build do EAS tự tăng.
2. `eas build -p all --profile production` → `eas submit -p ios --latest` và `eas submit -p android --latest`.
3. Nếu API thay đổi không tương thích bản cũ: sau khi bản mới đã duyệt trên cả hai cửa hàng, nâng `ff.app.min_version` (mục 1.5).
