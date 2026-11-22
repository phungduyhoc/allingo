import { isFlagOn, type PublicFlags } from './flags';
import { intlLocaleOf } from './intl-locale';

/**
 * v1.2 – R1 (ADR-0055) – "năm ra mắt" ở phía web: mọi tài khoản dùng miễn phí toàn bộ tính năng tới một mốc chung, KHÔNG bán gói.
 * Module thuần (không React) – dùng chung cho hook `useLaunchAccess`, trang công khai và test. CHỈ quyết định hiển thị (ẩn lời mời
 * nâng cấp/mua, hiện "Miễn phí đến …"); quyền thật do server quyết định (`GET /me/entitlements`, checkout 503 khi tắt).
 *
 * Nguồn:
 *  - `GET /flags` (công khai, có/không đăng nhập): `ff.billing.launch_access` + `launch_access_ends_at` – thông điệp cho cả khách;
 *  - `GET /me/entitlements` (khi đã có): `launch_ends_at` – mốc áp cho chính người dùng (kể cả người có gói trả phí).
 */
export const LAUNCH_FLAG = 'ff.billing.launch_access' as const;

export interface LaunchState {
  /** Năm ra mắt đang chạy cho người xem → ẩn mọi lời mời mua/nâng cấp */
  active: boolean;
  /** Mốc kết thúc (ISO 8601); null khi chưa biết (vd. chưa tải được cờ) – giao diện dùng câu không có ngày */
  endsAt: string | null;
}

const INACTIVE: LaunchState = { active: false, endsAt: null };

function validIso(v: unknown): string | null {
  return typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null;
}

/**
 * Trạng thái năm ra mắt cho người xem.
 *  - Entitlements có `launch_ends_at` → đang áp cho chính người dùng (mốc của server thắng mốc công khai).
 *  - Không có → theo cờ công khai (khách vẫn thấy "miễn phí đến …", không thấy lời mời mua).
 *  - `now` > 0 và đã qua mốc (tab mở lâu, cờ chưa làm mới) → coi như đã kết thúc. `now = 0` (render ở server/lần vẽ đầu) → bỏ qua
 *    phép so sánh thời gian để hai phía render giống nhau.
 */
export function launchStateOf(
  flags: PublicFlags | null | undefined,
  ent?: { launch_ends_at?: string | null } | null,
  now = 0,
): LaunchState {
  const entEnds = validIso(ent?.launch_ends_at);
  const on = !!entEnds || isFlagOn(flags, LAUNCH_FLAG);
  if (!on) return INACTIVE;
  const endsAt = entEnds ?? validIso(flags?.launchAccessEndsAt);
  if (now > 0 && endsAt && Date.parse(endsAt) <= now) return INACTIVE;
  return { active: true, endsAt };
}

/**
 * Ngày kết thúc theo ngôn ngữ giao diện, múi giờ Việt Nam (mốc mặc định 30/11/2027 23:59 +07:00 → "30 tháng 11, 2027" /
 * "30 November 2027"). Không bao giờ ghi cứng ngày trong giao diện – luôn từ API. ISO hỏng/null → null.
 */
export function formatLaunchDate(iso: string | null | undefined, locale: string): string | null {
  const ms = typeof iso === 'string' ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(ms)) return null;
  return new Intl.DateTimeFormat(intlLocaleOf(locale), { dateStyle: 'long', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(ms));
}

/** Khoá localStorage ghi nhận đã ẩn banner năm ra mắt (theo người dùng trên thiết bị này) */
export function launchBannerKey(userId: string | null | undefined): string {
  return `allingo.launch-banner.${userId || 'anon'}`;
}

/**
 * Banner đã bị ẩn chưa: giá trị lưu là mốc kết thúc lúc ẩn – đổi mốc (gia hạn năm ra mắt) thì banner hiện lại một lần.
 * `stored = null` (chưa ẩn / không đọc được bộ nhớ) → chưa ẩn.
 */
export function isLaunchBannerDismissed(stored: string | null, endsAt: string | null): boolean {
  return stored !== null && stored === (endsAt ?? '');
}
