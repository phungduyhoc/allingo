import { describe, expect, it } from 'vitest';
import { APP_MIN_VERSION_DEFAULTS, APP_MIN_VERSION_FLAG } from '@allingo/schemas';
import { FLAG_FALLBACKS, PUBLIC_FLAG_KEYS, flagFallback, type FlagValue } from '../../src/modules/billing/feature-flags.service.js';
import { publicAppMinVersion, publicFlagsSchema } from '../../src/modules/billing/flags.controller.js';

/** v1.2 – R4: phiên bản app mobile tối thiểu – cờ công khai `ff.app.min_version` (GET /flags → `app_min_version`) */
describe('R4 – ff.app.min_version', () => {
  const flag = (enabled: boolean, config?: unknown): FlagValue => ({ enabled, rules: config === undefined ? {} : { config: config as Record<string, unknown> } });

  it('là cờ công khai; chưa có dòng trong DB → tắt (không buộc cập nhật) ở mọi môi trường', () => {
    expect(PUBLIC_FLAG_KEYS).toContain(APP_MIN_VERSION_FLAG);
    expect(FLAG_FALLBACKS[APP_MIN_VERSION_FLAG]).toBe(false);
    expect(flagFallback(APP_MIN_VERSION_FLAG, 'production')).toBe(false);
    expect(flagFallback(APP_MIN_VERSION_FLAG, 'development')).toBe(false);
  });

  it('bật + cấu hình hợp lệ → phần công khai; tắt / thiếu mức → null; trường sai bỏ qua (không chặn nhầm)', () => {
    expect(publicAppMinVersion(true, flag(true, { ...APP_MIN_VERSION_DEFAULTS, internal_note: 'không lộ' }))).toEqual({
      ios: '1.0.0',
      android: '1.0.0',
      message: null,
      ios_store_url: null,
      android_store_url: null,
    });
    expect(publicAppMinVersion(false, flag(false, APP_MIN_VERSION_DEFAULTS))).toBeNull();
    expect(publicAppMinVersion(true, flag(true))).toBeNull();
    expect(publicAppMinVersion(true, null)).toBeNull();
    expect(publicAppMinVersion(true, flag(true, { ios: 'abc', android: '2.1.0' }))).toMatchObject({ ios: null, android: '2.1.0' });
  });

  it('phản hồi GET /flags hợp lệ theo schema công khai (app_min_version null hoặc đối tượng)', () => {
    const base = { flags: { [APP_MIN_VERSION_FLAG]: true }, ttl_sec: 30, evaluated_at: new Date().toISOString(), launch_access_ends_at: null };
    expect(publicFlagsSchema.safeParse({ ...base, app_min_version: publicAppMinVersion(true, flag(true, APP_MIN_VERSION_DEFAULTS)) }).success).toBe(true);
    expect(publicFlagsSchema.safeParse({ ...base, app_min_version: null }).success).toBe(true);
    expect(publicFlagsSchema.safeParse({ ...base, app_min_version: { ios: 1 } }).success).toBe(false);
  });
});
