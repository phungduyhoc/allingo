import { existsSync } from 'node:fs';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Cấu hình Expo động (v1.2 – R4, sẵn sàng App Store / Google Play). `app.json` giữ phần tĩnh (tên, icon, splash, plugin, quyền);
 * tệp này thêm phần phụ thuộc môi trường – KHÔNG ghi cứng miền (chưa mua miền): mọi URL/ID lấy từ env lúc build (máy local
 * hoặc biến môi trường EAS theo `environment` của profile trong eas.json).
 *
 *  - DOMAIN (vd allingo.vn) → mặc định API `https://api.<DOMAIN>/v1`, web `https://app.<DOMAIN>`, liên kết app `app.<DOMAIN>`
 *    (bố cục Caddy của bộ VPS: apex → app., api., cms.); EXPO_PUBLIC_API_URL / EXPO_PUBLIC_WEB_URL / APP_LINK_HOST ghi đè.
 *  - EAS_PROJECT_ID (eas init) → extra.eas.projectId (push Expo cần); EXPO_OWNER → owner (tài khoản Expo cá nhân).
 *  - APP_VARIANT=development → bundle/package `.dev` + tên "Allingo Dev" (dev client cài song song bản cửa hàng).
 *  - EXPO_PUBLIC_IOS_STORE_URL / EXPO_PUBLIC_ANDROID_STORE_URL → extra (màn "Cần cập nhật" – ff.app.min_version).
 *  - GOOGLE_SERVICES_JSON (đường dẫn tệp – biến "file" của EAS) → android.googleServicesFile (FCM v1 cho thông báo đẩy Android).
 *
 * iOS 1.0 chỉ iPhone (`supportsTablet: false`), không mã hoá ngoài HTTPS (`usesNonExemptEncryption: false`), privacy manifest cho
 * API "required reason" mà React Native/Expo dùng (UserDefaults, thời gian tệp, thời gian khởi động, dung lượng đĩa), không tracking.
 */

type Env = Record<string, string | undefined>;

/** Phải khớp src/link-patterns.ts (test/app-config.test.ts kiểm) – không import TS khác từ tệp cấu hình */
const APP_LINK_PATTERNS = [
  '/??/*/dashboard',
  '/??/*/today',
  '/??/*/plan',
  '/??/*/practice',
  '/??/*/test-sets',
  '/??/*/vocab/review',
  '/??/*/speaking',
  '/??/attempts/*/result',
  '/??/attempts/*/review',
];
export const ANDROID_LINK_PATH_PATTERNS = APP_LINK_PATTERNS.map((p) => p.replace(/\?/g, '.').replace(/\*/g, '.*'));

/** API "required reason" (Apple, 05/2024) mà React Native core + AsyncStorage/expo-* dùng – lý do theo tài liệu Apple */
export const IOS_PRIVACY_MANIFESTS = {
  NSPrivacyTracking: false,
  NSPrivacyTrackingDomains: [] as string[],
  NSPrivacyAccessedAPITypes: [
    { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
    { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] },
    { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime', NSPrivacyAccessedAPITypeReasons: ['35F9.1'] },
    { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace', NSPrivacyAccessedAPITypeReasons: ['E174.1'] },
  ],
};

const val = (v: string | undefined): string | undefined => {
  const s = v?.trim();
  return s ? s : undefined;
};
const stripSlash = (u: string) => u.replace(/\/+$/, '');
const hostOf = (url: string | undefined): string | undefined => {
  if (!url) return undefined;
  try {
    return new URL(url).host || undefined;
  } catch {
    return undefined;
  }
};

/** Thuần (có test): app.json + env → cấu hình Expo cuối cùng */
export function buildExpoConfig(base: ExpoConfig, env: Env, fileExists: (p: string) => boolean = existsSync): ExpoConfig {
  const domain = val(env.DOMAIN)?.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const baseExtra = (base.extra ?? {}) as { apiUrl?: string; webUrl?: string; eas?: { projectId?: string } };
  const apiUrl = stripSlash(val(env.EXPO_PUBLIC_API_URL) ?? (domain ? `https://api.${domain}/v1` : (baseExtra.apiUrl ?? 'http://10.0.2.2:4000/v1')));
  const webUrl = stripSlash(val(env.EXPO_PUBLIC_WEB_URL) ?? (domain ? `https://app.${domain}` : (baseExtra.webUrl ?? 'http://10.0.2.2:3000')));
  // Liên kết app chỉ khi có miền thật (https) – bản dev (10.0.2.2/localhost) không khai báo associated domains
  const linkHost = val(env.APP_LINK_HOST) ?? (domain ? `app.${domain}` : webUrl.startsWith('https://') ? hostOf(webUrl) : undefined);
  const projectId = val(env.EAS_PROJECT_ID) ?? (val(baseExtra.eas?.projectId) || undefined);
  const variant = val(env.APP_VARIANT) ?? 'production';
  const dev = variant === 'development';
  const iosId = `${base.ios?.bundleIdentifier ?? 'vn.allingo.app'}${dev ? '.dev' : ''}`;
  const androidId = `${base.android?.package ?? 'vn.allingo.app'}${dev ? '.dev' : ''}`;
  const googleServices = val(env.GOOGLE_SERVICES_JSON);

  return {
    ...base,
    name: dev ? `${base.name} Dev` : base.name,
    ...(val(env.EXPO_OWNER) ? { owner: val(env.EXPO_OWNER) } : {}),
    ios: {
      ...base.ios,
      bundleIdentifier: iosId,
      supportsTablet: false,
      config: { ...base.ios?.config, usesNonExemptEncryption: false },
      privacyManifests: IOS_PRIVACY_MANIFESTS,
      ...(linkHost ? { associatedDomains: [`applinks:${linkHost}`, `webcredentials:${linkHost}`] } : {}),
    },
    android: {
      ...base.android,
      package: androidId,
      ...(googleServices && fileExists(googleServices) ? { googleServicesFile: googleServices } : {}),
      ...(linkHost
        ? {
            intentFilters: [
              {
                action: 'VIEW',
                autoVerify: true,
                data: ANDROID_LINK_PATH_PATTERNS.map((pathPattern) => ({ scheme: 'https', host: linkHost, pathPattern })),
                category: ['BROWSABLE', 'DEFAULT'],
              },
            ],
          }
        : {}),
    },
    extra: {
      ...baseExtra,
      apiUrl,
      webUrl,
      appVariant: variant,
      ...(val(env.EXPO_PUBLIC_IOS_STORE_URL) ? { iosStoreUrl: val(env.EXPO_PUBLIC_IOS_STORE_URL) } : {}),
      ...(val(env.EXPO_PUBLIC_ANDROID_STORE_URL) ? { androidStoreUrl: val(env.EXPO_PUBLIC_ANDROID_STORE_URL) } : {}),
      eas: { ...baseExtra.eas, ...(projectId ? { projectId } : {}) },
    },
  };
}

export default ({ config }: ConfigContext): ExpoConfig => buildExpoConfig(config as ExpoConfig, process.env);
