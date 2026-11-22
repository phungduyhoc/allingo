import { z } from 'zod';

// ----------------------------------------------------------------------------- v1.2 – R4: phiên bản app tối thiểu (buộc cập nhật)
/**
 * v1.2 – R4 (app iOS/Android lên cửa hàng): cờ công khai `ff.app.min_version`, `rules.config = { ios, android, message?,
 * ios_store_url?, android_store_url? }`. Cờ bật → `GET /flags` trả `app_min_version`; app có phiên bản (`expo.version`, semver
 * x.y.z) THẤP HƠN mức của nền tảng → màn "Cần cập nhật" chặn dùng tiếp, nút mở trang cửa hàng. Cờ tắt / chưa cấu hình → null
 * (không chặn). Dùng chung cho API (kiểm khi ghi + trả công khai) và app mobile (so sánh).
 */
export const APP_MIN_VERSION_FLAG = 'ff.app.min_version';
/** Mặc định seed: bản phát hành đầu tiên trên cửa hàng */
export const APP_MIN_VERSION_DEFAULTS = { ios: '1.0.0', android: '1.0.0' } as const;

/** Semver rút gọn x.y.z (đúng như `expo.version` / CFBundleShortVersionString / versionName) */
export const APP_VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,6}$/;
export const appVersionSchema = z.string().regex(APP_VERSION_RE);

const storeUrlSchema = z.url({ protocol: /^(https|itms-apps|market)$/ }).max(500);
const messageTextSchema = z.string().trim().min(1).max(500);
/** Thông điệp tuỳ chọn: một chuỗi hoặc theo ngôn ngữ `{vi, en, ja, ko, th}` */
const minVersionMessageSchema = z.union([
  messageTextSchema,
  z.object({ vi: messageTextSchema.optional(), en: messageTextSchema.optional(), ja: messageTextSchema.optional(), ko: messageTextSchema.optional(), th: messageTextSchema.optional() }),
]);

/** Cấu hình khi GHI (PUT /admin/flags/ff.app.min_version → `rules.config`) – kiểm chặt kiểu, trường lạ giữ nguyên */
export const appMinVersionConfigInputSchema = z.looseObject({
  ios: appVersionSchema.optional(),
  android: appVersionSchema.optional(),
  message: minVersionMessageSchema.optional(),
  ios_store_url: storeUrlSchema.optional(),
  android_store_url: storeUrlSchema.optional(),
});
export type AppMinVersionConfigInput = z.infer<typeof appMinVersionConfigInputSchema>;

/** Phần công khai trong `GET /flags` (`app_min_version`) */
export const appMinVersionSchema = z.object({
  ios: z.string().nullable(),
  android: z.string().nullable(),
  message: z.union([z.string(), z.record(z.string(), z.string())]).nullable(),
  ios_store_url: z.string().nullable(),
  android_store_url: z.string().nullable(),
});
export type AppMinVersion = z.infer<typeof appMinVersionSchema>;

/**
 * Đọc `rules.config` khoan dung (trường sai → null – một lỗi nhập ở admin không được chặn mọi người dùng); không có mức nào cho
 * iOS lẫn Android → null (không chặn).
 */
export function parseAppMinVersion(config: unknown): AppMinVersion | null {
  const c = (config && typeof config === 'object' ? config : {}) as Record<string, unknown>;
  const ver = (v: unknown) => (appVersionSchema.safeParse(v).success ? (v as string) : null);
  const url = (v: unknown) => (storeUrlSchema.safeParse(v).success ? (v as string) : null);
  const msg = minVersionMessageSchema.safeParse(c.message);
  const out: AppMinVersion = {
    ios: ver(c.ios),
    android: ver(c.android),
    message: msg.success ? (typeof msg.data === 'string' ? msg.data : Object.fromEntries(Object.entries(msg.data).filter((e): e is [string, string] => !!e[1]))) : null,
    ios_store_url: url(c.ios_store_url),
    android_store_url: url(c.android_store_url),
  };
  return out.ios || out.android ? out : null;
}

/** So sánh x.y.z theo số (thiếu phần → 0; phần không phải số → 0): âm nếu a < b */
export function compareAppVersions(a: string, b: string): number {
  const pa = a.split('.').map((s) => Number.parseInt(s, 10) || 0);
  const pb = b.split('.').map((s) => Number.parseInt(s, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** Cần cập nhật khi biết cả phiên bản hiện tại và mức tối thiểu hợp lệ, và hiện tại < tối thiểu */
export function isBelowMinVersion(current: string | null | undefined, min: string | null | undefined): boolean {
  if (!current || !min || !APP_VERSION_RE.test(min)) return false;
  return compareAppVersions(current, min) < 0;
}
