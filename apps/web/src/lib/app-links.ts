/**
 * v1.2 – R4: Universal Links (iOS) / App Links (Android) cho app Expo `apps/mobile` – nội dung hai tệp xác minh miền phục vụ ở
 * `/.well-known/apple-app-site-association` và `/.well-known/assetlinks.json` của web (`app.<DOMAIN>`). Thuần – có test.
 *
 * Mọi giá trị lấy từ env lúc chạy (chưa có miền/tài khoản nhà phát triển → 404, không ghi cứng):
 *  - IOS_TEAM_ID (10 ký tự, Apple Developer → Membership), IOS_BUNDLE_ID (mặc định vn.allingo.app);
 *  - ANDROID_PACKAGE (mặc định vn.allingo.app), ANDROID_SHA256_CERT_FINGERPRINTS (danh sách phân cách dấu phẩy – khoá ký app của
 *    Google Play App Signing + khoá upload/EAS nếu muốn bản cài thử cũng mở được liên kết).
 *
 * Chỉ "nhận" các đường dẫn app có màn tương ứng (app/+native-intent.tsx của mobile ánh xạ giống pushTargetRoute) – thận trọng: KHÔNG
 * nhận trang đăng nhập/đăng ký/pháp lý/cài đặt/thanh toán (app mở trình duyệt cho các trang này; nhận nhầm → vòng lặp app ↔ web).
 */
export interface AppLinksEnv {
  IOS_TEAM_ID?: string;
  IOS_BUNDLE_ID?: string;
  ANDROID_PACKAGE?: string;
  ANDROID_SHA256_CERT_FINGERPRINTS?: string;
}

export const DEFAULT_APP_ID = 'vn.allingo.app';

/**
 * Đường dẫn web mở trong app (mẫu AASA `components`: `?` = đúng 1 ký tự, `*` = chuỗi bất kỳ). Web luôn có tiền tố locale 2 ký tự
 * (`localePrefix: always`) và chương trình: `/vi/toeic/dashboard`, `/en/ielts/practice`, `/vi/attempts/<id>/result`.
 */
export const APP_LINK_PATTERNS = [
  { path: '/??/*/dashboard', comment: 'Hôm nay' },
  { path: '/??/*/today', comment: 'Hôm nay' },
  { path: '/??/*/plan', comment: 'Hôm nay (lộ trình)' },
  { path: '/??/*/practice', comment: 'Luyện tập' },
  { path: '/??/*/test-sets', comment: 'Luyện tập' },
  { path: '/??/*/vocab/review', comment: 'Ôn từ' },
  { path: '/??/*/speaking', comment: 'Nói' },
  { path: '/??/attempts/*/result', comment: 'Kết quả bài làm' },
  { path: '/??/attempts/*/review', comment: 'Xem lại bài làm' },
] as const;

/** Mẫu Android `pathPattern` tương ứng (`.` = 1 ký tự, `.*` = chuỗi bất kỳ) – dùng ở apps/mobile/app.config.ts */
export const ANDROID_PATH_PATTERNS = APP_LINK_PATTERNS.map((p) => p.path.replace(/\?/g, '.').replace(/\*/g, '.*'));

const TEAM_ID_RE = /^[A-Z0-9]{10}$/;
const APP_ID_RE = /^[a-zA-Z][\w-]*(\.[a-zA-Z][\w-]*)+$/;

const clean = (v: string | undefined): string => (v ?? '').trim();

/** `IOS_TEAM_ID.IOS_BUNDLE_ID` hợp lệ hoặc null (chưa cấu hình) */
export function iosAppId(env: AppLinksEnv): string | null {
  const team = clean(env.IOS_TEAM_ID).toUpperCase();
  const bundle = clean(env.IOS_BUNDLE_ID) || DEFAULT_APP_ID;
  if (!TEAM_ID_RE.test(team) || !APP_ID_RE.test(bundle)) return null;
  return `${team}.${bundle}`;
}

/** Chuẩn hoá vân tay SHA-256 (`AA:BB:…` 32 byte; chấp nhận viết liền 64 hex, chữ thường); sai định dạng → bỏ */
export function normalizeFingerprints(raw: string | undefined): string[] {
  const out: string[] = [];
  for (const part of clean(raw).split(/[,\s]+/)) {
    const hex = part.replace(/:/g, '').toUpperCase();
    if (!/^[0-9A-F]{64}$/.test(hex)) continue;
    const fp = hex.match(/.{2}/g)!.join(':');
    if (!out.includes(fp)) out.push(fp);
  }
  return out;
}

/** apple-app-site-association (iOS 13+: `applinks.details[].appIDs/components`; `webcredentials` – gợi ý mật khẩu đã lưu trên web) */
export function buildAppleAppSiteAssociation(env: AppLinksEnv): Record<string, unknown> | null {
  const appId = iosAppId(env);
  if (!appId) return null;
  return {
    applinks: {
      details: [{ appIDs: [appId], components: APP_LINK_PATTERNS.map((p) => ({ '/': p.path, comment: p.comment })) }],
    },
    webcredentials: { apps: [appId] },
  };
}

/** Digital Asset Links (Android App Links `autoVerify` + chia sẻ thông tin đăng nhập với web) */
export function buildAssetLinks(env: AppLinksEnv): Array<Record<string, unknown>> | null {
  const fingerprints = normalizeFingerprints(env.ANDROID_SHA256_CERT_FINGERPRINTS);
  const pkg = clean(env.ANDROID_PACKAGE) || DEFAULT_APP_ID;
  if (!fingerprints.length || !APP_ID_RE.test(pkg)) return null;
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
      target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: fingerprints },
    },
  ];
}

/** Phản hồi JSON (không chuyển hướng – Apple/Google không theo redirect); chưa cấu hình → 404 */
export function wellKnownJson(body: unknown): Response {
  if (body === null) return new Response('Not configured', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } });
}
