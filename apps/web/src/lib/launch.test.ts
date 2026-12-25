import { describe, expect, it } from 'vitest';
import { formatLaunchDate, isLaunchBannerDismissed, launchBannerKey, launchStateOf, LAUNCH_FLAG } from './launch';
import type { PublicFlags } from './flags';

const ENDS = '2027-11-30T23:59:59+07:00';
const NOW = Date.parse('2026-11-20T10:00:00+07:00');
const flags = (on: boolean, endsAt: string | null = ENDS): PublicFlags => ({ flags: { [LAUNCH_FLAG]: on }, ttlSec: 30, evaluatedAt: null, launchAccessEndsAt: on ? endsAt : null });

describe('v1.2 – R1: năm ra mắt ở web (ADR-0055)', () => {
  it('launchStateOf: theo cờ công khai (cả khách) + mốc', () => {
    expect(launchStateOf(flags(true), null, NOW)).toEqual({ active: true, endsAt: ENDS });
    expect(launchStateOf(flags(false), null, NOW)).toEqual({ active: false, endsAt: null });
    // Chưa tải được cờ → như API 1.0: đang chạy, chưa biết ngày (không mời mua)
    expect(launchStateOf(null, null, NOW)).toEqual({ active: true, endsAt: null });
    // API cũ: cờ bật nhưng không có mốc
    expect(launchStateOf(flags(true, null), null, NOW)).toEqual({ active: true, endsAt: null });
  });

  it('entitlements `launch_ends_at` thắng mốc công khai; null không tắt năm ra mắt công khai (khách)', () => {
    const own = '2027-12-31T23:59:59+07:00';
    expect(launchStateOf(flags(true), { launch_ends_at: own }, NOW)).toEqual({ active: true, endsAt: own });
    // Cờ công khai chưa làm mới (tắt) nhưng server nói đang áp cho người dùng → vẫn năm ra mắt
    expect(launchStateOf(flags(false), { launch_ends_at: own }, NOW)).toEqual({ active: true, endsAt: own });
    expect(launchStateOf(flags(true), { launch_ends_at: null }, NOW)).toEqual({ active: true, endsAt: ENDS });
    expect(launchStateOf(flags(true), { launch_ends_at: 'không phải ngày' }, NOW)).toEqual({ active: true, endsAt: ENDS });
  });

  it('đã qua mốc → hết năm ra mắt; now = 0 (SSR/lần vẽ đầu) bỏ qua so sánh thời gian', () => {
    const after = Date.parse('2027-12-01T00:00:00+07:00');
    expect(launchStateOf(flags(true), null, after)).toEqual({ active: false, endsAt: null });
    expect(launchStateOf(flags(true), { launch_ends_at: ENDS }, after).active).toBe(false);
    expect(launchStateOf(flags(true), null, 0)).toEqual({ active: true, endsAt: ENDS });
  });

  it('formatLaunchDate: theo ngôn ngữ giao diện, giờ Việt Nam; ISO hỏng → null', () => {
    expect(formatLaunchDate(ENDS, 'vi')).toBe('30 tháng 11, 2027');
    expect(formatLaunchDate(ENDS, 'en')).toBe('30 November 2027');
    expect(formatLaunchDate(ENDS, 'ja')).toBe('2027年11月30日');
    // 23:59:59 +07:00 = 16:59:59Z – vẫn là ngày 30 theo giờ Việt Nam
    expect(formatLaunchDate('2027-11-30T16:59:59Z', 'vi')).toBe('30 tháng 11, 2027');
    expect(formatLaunchDate(null, 'vi')).toBeNull();
    expect(formatLaunchDate('x', 'vi')).toBeNull();
  });

  it('banner: khoá theo người dùng; ẩn theo mốc (đổi mốc → hiện lại)', () => {
    expect(launchBannerKey('u1')).toBe('allingo.launch-banner.u1');
    expect(launchBannerKey(null)).toBe('allingo.launch-banner.anon');
    expect(isLaunchBannerDismissed(null, ENDS)).toBe(false);
    expect(isLaunchBannerDismissed(ENDS, ENDS)).toBe(true);
    expect(isLaunchBannerDismissed(ENDS, '2028-01-31T23:59:59+07:00')).toBe(false);
    expect(isLaunchBannerDismissed('', null)).toBe(true);
  });
});
