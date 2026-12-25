import { ApiError } from '@allingo/api-client';

/**
 * Feature flag phía web (S11, ADR-0034): đọc `GET /v1/flags` (công khai; có phiên → đánh giá theo người dùng), cache ≤ `ttl_sec`
 * (30 s) rồi làm mới. CHỈ dùng để ẩn/hiện giao diện – server luôn chặn bằng kill-switch (503 `feature_disabled`).
 * Module thuần (không React) để dùng ở server (SSR lần đầu), client và test.
 */

/** Khoá công khai – bản sao `PUBLIC_FLAG_KEYS` của API (`apps/api/src/modules/billing/feature-flags.service.ts`) */
export const PUBLIC_FLAG_KEYS = [
  'ff.ai.explain',
  'ff.ai.tutor',
  'ff.ai.diagnose',
  'ff.billing.checkout',
  'ff.growth.referral',
  'ff.learning.study_plan',
  /** C4: kill-switch chấm Writing */
  'ff.grading.writing',
  /** C5: kill-switch chấm Speaking */
  'ff.grading.speaking',
  /** C6: kill-switch shadowing + chấm phát âm */
  'ff.speech.shadowing',
  /** Đợt 5: kill-switch voice realtime */
  'ff.ai.voice_realtime',
  'ff.catalog.program.ielts',
  'ff.catalog.program.jlpt',
  'ff.catalog.program.hsk',
  /** D8: ra mắt tối luyện nói JLPT + chấm shadowing/phát âm tiếng Nhật/Trung */
  'ff.grading.speaking_cjk',
  /** v1.2 – R1 (ADR-0055): năm ra mắt – mọi tài khoản dùng miễn phí toàn bộ tính năng tới `launch_access_ends_at`, không bán gói */
  'ff.billing.launch_access',
  /**
   * v1.2 – R4: phiên bản app mobile tối thiểu (`app_min_version` trong GET /flags) – web không dùng giá trị cờ, chỉ đọc URL cửa hàng
   * trong `app_min_version` cho trang "Tải ứng dụng" (`PublicFlags.storeUrls`); giữ cho khớp danh sách API
   */
  'ff.app.min_version',
] as const;
export type FlagKey = (typeof PUBLIC_FLAG_KEYS)[number];

/**
 * Giá trị khi chưa tải được cờ (API lỗi/ngoại tuyến, chưa có bản SSR): theo `FLAG_FALLBACKS` của API – kill-switch mặc định BẬT
 * tính năng (gồm `ff.ai.diagnose` từ S12). Chương trình chưa ra mắt và D8 `ff.grading.speaking_cjk` giữ mặc định tắt ở web (khu
 * học chờ `GET /programs`/`GET /flags` thật – không mở trước khi biết cờ). v1.2 – R1: như API bản 1.0 – năm ra mắt BẬT, checkout
 * TẮT (chưa tải được cờ thì không hiện lời mời mua/nâng cấp).
 */
export const FLAG_DEFAULTS: Record<FlagKey, boolean> = {
  'ff.ai.explain': true,
  'ff.ai.tutor': true,
  'ff.ai.diagnose': true,
  'ff.billing.checkout': false,
  'ff.billing.launch_access': true,
  'ff.growth.referral': true,
  'ff.learning.study_plan': true,
  'ff.grading.writing': true,
  'ff.grading.speaking': true,
  'ff.speech.shadowing': true,
  'ff.ai.voice_realtime': true,
  'ff.catalog.program.ielts': false,
  'ff.catalog.program.jlpt': false,
  'ff.catalog.program.hsk': false,
  'ff.grading.speaking_cjk': false,
  'ff.app.min_version': false,
};

export interface PublicFlags {
  flags: Partial<Record<string, boolean>>;
  /** Thời gian client được giữ bản này (giây) – API trả 30 */
  ttlSec: number;
  evaluatedAt: string | null;
  /** v1.2 – R1: mốc kết thúc năm ra mắt (ISO) khi `ff.billing.launch_access` đang chạy cho người gọi; không chạy/không rõ → null */
  launchAccessEndsAt?: string | null;
  /** v1.2 – R4: trang cửa hàng của app gốc (`app_min_version.ios_store_url|android_store_url`) cho trang "Tải ứng dụng"; chưa có → null */
  storeUrls?: StoreUrls;
}

export interface StoreUrls {
  ios: string | null;
  android: string | null;
}

/**
 * v1.2 – R4: URL cửa hàng dùng được trên web (thẻ `<a>` mở ở mọi máy): https giữ nguyên; deep link của app (`itms-apps://` App Store,
 * `market://details?id=` Google Play – hợp lệ theo `appMinVersionConfigInputSchema`) đổi sang trang https tương ứng; còn lại → null.
 */
export function webStoreUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 500) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol === 'https:') return u.toString();
  if (u.protocol === 'itms-apps:' && /^(apps|itunes)\.apple\.com$/.test(u.hostname)) return `https://apps.apple.com${u.pathname}${u.search}`;
  if (u.protocol === 'market:') {
    const id = u.searchParams.get('id');
    if (id && /^[a-zA-Z][\w]*(\.[a-zA-Z][\w]*)+$/.test(id)) return `https://play.google.com/store/apps/details?id=${id}`;
  }
  return null;
}

function parseStoreUrls(v: unknown): StoreUrls {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  return { ios: webStoreUrl(o.ios_store_url), android: webStoreUrl(o.android_store_url) };
}

/** TTL mặc định khi API không trả `ttl_sec` hợp lệ; chặn [5, 300] s để không dồn request / không giữ quá lâu */
export const DEFAULT_FLAGS_TTL_SEC = 30;
const clampTtl = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(300, Math.max(5, Math.trunc(v))) : DEFAULT_FLAGS_TTL_SEC);

/** Đọc thân `GET /flags` (kiểm tra thủ công – không kéo Zod vào mọi trang); sai dạng → null */
export function parsePublicFlags(body: unknown): PublicFlags | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as { flags?: unknown; ttl_sec?: unknown; evaluated_at?: unknown; launch_access_ends_at?: unknown; app_min_version?: unknown };
  if (!b.flags || typeof b.flags !== 'object' || Array.isArray(b.flags)) return null;
  const flags: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(b.flags as Record<string, unknown>)) if (typeof v === 'boolean' && /^ff\.[a-z0-9_.]+$/.test(k)) flags[k] = v;
  const endsAt = b.launch_access_ends_at;
  return {
    flags,
    ttlSec: clampTtl(b.ttl_sec),
    evaluatedAt: typeof b.evaluated_at === 'string' ? b.evaluated_at : null,
    // v1.2 – R1: chỉ nhận chuỗi ngày hợp lệ (API cũ không có trường → null)
    launchAccessEndsAt: typeof endsAt === 'string' && Number.isFinite(Date.parse(endsAt)) ? endsAt : null,
    // v1.2 – R4: cờ `ff.app.min_version` tắt / API cũ → `app_min_version` null/thiếu → không có nút cửa hàng
    storeUrls: parseStoreUrls(b.app_min_version),
  };
}

/** Giá trị cờ: có trong bản đã tải → theo server; chưa tải/không có khoá → mặc định (khoá lạ → tắt) */
export function isFlagOn(data: PublicFlags | null | undefined, key: string): boolean {
  const v = data?.flags[key];
  if (typeof v === 'boolean') return v;
  return (FLAG_DEFAULTS as Record<string, boolean>)[key] ?? false;
}

/** Tắt cờ ngay khi gặp 503 `feature_disabled` (ẩn UI trước khi lần làm mới `GET /flags` xong) */
export function markFlagDisabled(data: PublicFlags | null | undefined, key: string): PublicFlags {
  const base: PublicFlags = data ?? { flags: {}, ttlSec: DEFAULT_FLAGS_TTL_SEC, evaluatedAt: null };
  return { ...base, flags: { ...base.flags, [key]: false } };
}

/**
 * GET {apiUrl}/flags. `credentials: 'include'` để server đánh giá theo người dùng (rollout theo user/percent); ở server (SSR) gọi ẩn
 * danh, có hạn thời gian. Lỗi mạng/HTTP/sai dạng → ném lỗi (TanStack Query giữ bản cũ).
 */
export async function fetchPublicFlags(apiUrl: string, init: { fetch?: typeof fetch; signal?: AbortSignal; credentials?: RequestCredentials } = {}): Promise<PublicFlags> {
  const f = init.fetch ?? fetch;
  // `no-store`: không dùng cache HTTP (API trả `private, no-cache` từ S12; bản cũ `max-age=30` khiến lần tải lại ngay sau 503
  // kill-switch nhận cờ cũ) – nhịp ≥ 30 s do TanStack (staleTime/refetchInterval) quyết định
  const res = await f(`${apiUrl}/flags`, { method: 'GET', cache: 'no-store', credentials: init.credentials ?? 'include', headers: { Accept: 'application/json' }, signal: init.signal });
  if (!res.ok) throw new Error(`GET /flags ${res.status}`);
  const parsed = parsePublicFlags(await res.json());
  if (!parsed) throw new Error('GET /flags: invalid body');
  return parsed;
}

export interface FeatureDisabledInfo {
  flag: string;
  /** Khoá i18n server gợi ý (`errors.feature_disabled`) */
  messageKey: string;
  retryAfterSec: number | null;
}

/**
 * 503 `feature_disabled` CỦA KILL-SWITCH (có `details.flag`). Các 503 `feature_disabled` khác (push/OAuth/cổng thanh toán chưa cấu
 * hình – không có `flag`) → null để màn hình xử lý như cũ.
 */
export function parseFeatureDisabled(err: unknown): FeatureDisabledInfo | null {
  if (!(err instanceof ApiError) || err.code !== 'feature_disabled') return null;
  const flag = err.details?.flag;
  if (typeof flag !== 'string' || !flag.startsWith('ff.')) return null;
  const key = err.details?.message_key;
  const retry = err.details?.retry_after_sec;
  return {
    flag,
    messageKey: typeof key === 'string' && key.startsWith('errors.') ? key : 'errors.feature_disabled',
    retryAfterSec: typeof retry === 'number' && Number.isFinite(retry) && retry > 0 ? Math.trunc(retry) : null,
  };
}
