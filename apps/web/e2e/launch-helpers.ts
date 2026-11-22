import { test, type BrowserContext } from '@playwright/test';
import { REAL } from './helpers';
import { getFlagReal, putFlagReal, type FlagState } from './s12-helpers';

/** v1.2 – R1 (ADR-0055): cờ năm ra mắt – bật mặc định ở API 1.0 và ở "máy chủ" giả */
export const LAUNCH_FLAG = 'ff.billing.launch_access';

/**
 * Spec kiểm luồng BÁN HÀNG / gói Free (CTA nâng cấp, bảng giá, checkout, dùng thử, hạn mức Free của tài khoản đăng ký) chạy với năm
 * ra mắt TẮT – giống `bootTestApp({ launchAccess: false })` của test API; khẳng định của spec giữ nguyên.
 *  - mock: init script đặt mặc định cờ của "máy chủ" giả (`__ALLINGO_MOCK_FLAG_DEFAULTS__`) cho MỌI trang của context, trước khi
 *    ứng dụng chạy (không cần chờ trang tải như hook setFlag);
 *  - API thật: tắt cờ cho cả spec (beforeAll) rồi trả lại trạng thái cũ (afterAll) – chạy với 1 worker.
 * Gọi một lần ở đầu tệp spec (cấp module).
 */
export function launchYearOff(): void {
  let saved: FlagState | null = null;
  test.beforeAll(async () => {
    if (!REAL) return;
    saved = await getFlagReal(LAUNCH_FLAG);
    await putFlagReal(LAUNCH_FLAG, { ...saved, enabled: false });
  });
  test.afterAll(async () => {
    if (saved) await putFlagReal(LAUNCH_FLAG, saved);
  });
  test.beforeEach(async ({ context }) => {
    if (!REAL) await mockLaunchOff(context);
  });
}

async function mockLaunchOff(context: BrowserContext): Promise<void> {
  await context.addInitScript((key) => {
    const w = window as unknown as { __ALLINGO_MOCK_FLAG_DEFAULTS__?: Record<string, boolean> };
    w.__ALLINGO_MOCK_FLAG_DEFAULTS__ = { ...(w.__ALLINGO_MOCK_FLAG_DEFAULTS__ ?? {}), [key]: false };
  }, LAUNCH_FLAG);
}

/**
 * Một test (trong spec còn lại chạy với năm ra mắt bật): tắt năm ra mắt TRƯỚC lần điều hướng đầu; trả về hàm khôi phục (gọi trong
 * `finally` – API thật trả lại cờ cũ; mock không cần).
 */
export async function withLaunchYearOff(context: BrowserContext): Promise<() => Promise<void>> {
  if (!REAL) {
    await mockLaunchOff(context);
    return async () => undefined;
  }
  const saved = await getFlagReal(LAUNCH_FLAG);
  await putFlagReal(LAUNCH_FLAG, { ...saved, enabled: false });
  return () => putFlagReal(LAUNCH_FLAG, saved);
}
