import { pushTargetRoute } from './push';

/**
 * v1.2 – R4: liên kết web mở app (Universal Links iOS / App Links Android – `https://app.<DOMAIN>/vi/toeic/dashboard`) → màn hình
 * app, dùng chung bảng ánh xạ với thông báo đẩy (`pushTargetRoute`). Expo Router gọi qua `app/+native-intent.tsx`.
 * Liên kết không phải http(s) (scheme `allingo://`, dev client `exp+allingo://…`) giữ nguyên cho Expo Router tự xử lý.
 * Đường dẫn không có màn tương ứng → tab Hôm nay (web chỉ "nhận" các mẫu trong src/link-patterns.ts nên hiếm khi xảy ra).
 */
export function appPathForLink(path: string): string {
  if (!/^https?:\/\//i.test(path)) return path;
  let pathname: string;
  try {
    pathname = new URL(path).pathname;
  } catch {
    return '/';
  }
  const route = pushTargetRoute(pathname);
  // Nhóm route `(tabs)` không xuất hiện trong URL của Expo Router: /(tabs)/review → /review, /(tabs) → /
  return route ? route.replace(/^\/\(tabs\)/, '') || '/' : '/';
}
