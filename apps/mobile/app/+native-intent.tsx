import { appPathForLink } from '@/deep-link';

/**
 * v1.2 – R4: Expo Router – viết lại liên kết hệ thống trước khi điều hướng (Universal Links / App Links từ web `app.<DOMAIN>`
 * → màn hình app; liên kết khác giữ nguyên). Ánh xạ ở src/deep-link.ts (có test).
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return appPathForLink(path);
}
