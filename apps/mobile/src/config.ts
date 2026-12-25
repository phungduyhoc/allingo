import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Cấu hình chạy của app – KHÔNG ghi cứng miền (v1.2 – R4): EXPO_PUBLIC_* (inline lúc build EAS/local) > `extra` do app.config.ts
 * dựng từ env (DOMAIN → api.<DOMAIN>/app.<DOMAIN>) > mặc định dev (10.0.2.2 = máy chủ từ Android emulator).
 */
const extra = (Constants.expoConfig?.extra ?? {}) as {
  apiUrl?: string;
  webUrl?: string;
  iosStoreUrl?: string | null;
  androidStoreUrl?: string | null;
};

/** Gốc API v1 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || extra.apiUrl || 'http://10.0.2.2:4000/v1').replace(/\/$/, '');
/** Web Allingo – đăng ký, quên mật khẩu (đăng nhập bằng mã email), văn bản pháp lý, trang xoá tài khoản */
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL || extra.webUrl || 'http://10.0.2.2:3000').replace(/\/$/, '');

/** Mã gói/bundle thật của bản đang chạy (bản dev có hậu tố .dev) */
export const APP_ID =
  (Platform.OS === 'ios' ? Constants.expoConfig?.ios?.bundleIdentifier : Constants.expoConfig?.android?.package) ?? 'vn.allingo.app';

/** Phiên bản app (expo.version = CFBundleShortVersionString / versionName) – so với `ff.app.min_version` */
export const APP_VERSION = Constants.expoConfig?.version ?? null;

/**
 * Trang cửa hàng của app (màn "Cần cập nhật"): EXPO_PUBLIC_IOS_STORE_URL / EXPO_PUBLIC_ANDROID_STORE_URL; Android thiếu → trang
 * Google Play theo mã gói (luôn đúng sau khi phát hành); iOS thiếu → null (cần id App Store – mở web thay thế).
 */
export function storeUrl(os: string = Platform.OS): string | null {
  if (os === 'ios') return process.env.EXPO_PUBLIC_IOS_STORE_URL || extra.iosStoreUrl || null;
  return process.env.EXPO_PUBLIC_ANDROID_STORE_URL || extra.androidStoreUrl || `https://play.google.com/store/apps/details?id=${APP_ID}`;
}

/** Trang web theo ngôn ngữ giao diện của app (web luôn có tiền tố locale: /vi/legal/privacy) */
export function webPage(locale: string, path: string): string {
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${WEB_URL}/${locale}${p}`;
}
