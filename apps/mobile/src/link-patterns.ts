/**
 * v1.2 – R4: đường dẫn web mở thẳng trong app (Universal Links / App Links). PHẢI khớp `APP_LINK_PATTERNS` của web
 * (apps/web/src/lib/app-links.ts – nội dung /.well-known/*); test/app-links.test.ts kiểm mọi mẫu đều có màn tương ứng
 * (`pushTargetRoute`). Mẫu AASA: `?` = 1 ký tự, `*` = chuỗi bất kỳ; Android `pathPattern`: `.` = 1 ký tự, `.*` = chuỗi bất kỳ.
 * Thuần (không import React Native) – dùng được trong app.config.ts.
 */
export const APP_LINK_PATTERNS = [
  '/??/*/dashboard',
  '/??/*/today',
  '/??/*/plan',
  '/??/*/practice',
  '/??/*/test-sets',
  '/??/*/vocab/review',
  '/??/*/speaking',
  '/??/attempts/*/result',
  '/??/attempts/*/review',
] as const;

export const ANDROID_PATH_PATTERNS: string[] = APP_LINK_PATTERNS.map((p) => p.replace(/\?/g, '.').replace(/\*/g, '.*'));
