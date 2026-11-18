import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as { apiUrl?: string; webUrl?: string };

/** Gốc API v1 – EXPO_PUBLIC_API_URL (build/EAS) > app.json extra.apiUrl (dev: 10.0.2.2 = máy chủ từ Android emulator) */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || extra.apiUrl || 'http://10.0.2.2:4000/v1').replace(
  /\/$/,
  '',
);
/** Web Allingo – đăng ký, mua gói (app không bán – ADR-0018), văn bản pháp lý */
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL || extra.webUrl || 'https://allingo.vn').replace(/\/$/, '');
