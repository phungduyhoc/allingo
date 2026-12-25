import { describe, expect, it } from 'vitest';
import {
  APP_MIN_VERSION_DEFAULTS,
  APP_MIN_VERSION_FLAG,
  appMinVersionConfigInputSchema,
  appMinVersionSchema,
  compareAppVersions,
  isBelowMinVersion,
  parseAppMinVersion,
} from '../src/index.js';

/** v1.2 – R4: phiên bản app tối thiểu (`ff.app.min_version`) – dùng chung API (GET /flags, PUT /admin/flags) và app mobile */
describe('R4 – phiên bản app tối thiểu (schemas)', () => {
  it('khoá cờ + mặc định seed', () => {
    expect(APP_MIN_VERSION_FLAG).toBe('ff.app.min_version');
    expect(APP_MIN_VERSION_DEFAULTS).toEqual({ ios: '1.0.0', android: '1.0.0' });
  });

  it('compareAppVersions: so theo số từng phần (1.10.0 > 1.9.9), thiếu phần = 0', () => {
    expect(compareAppVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareAppVersions('1.9.9', '1.10.0')).toBe(-1);
    expect(compareAppVersions('2.0.0', '1.99.99')).toBe(1);
    expect(compareAppVersions('1.2', '1.2.0')).toBe(0);
    expect(compareAppVersions('1.2.0', '1.2.1')).toBe(-1);
  });

  it('isBelowMinVersion: chỉ chặn khi biết cả hai và hiện tại < tối thiểu; mức tối thiểu sai định dạng → không chặn', () => {
    expect(isBelowMinVersion('1.0.0', '1.0.1')).toBe(true);
    expect(isBelowMinVersion('1.0.1', '1.0.1')).toBe(false);
    expect(isBelowMinVersion('1.2.0', '1.1.9')).toBe(false);
    expect(isBelowMinVersion(null, '9.9.9')).toBe(false);
    expect(isBelowMinVersion('1.0.0', null)).toBe(false);
    expect(isBelowMinVersion('1.0.0', 'latest')).toBe(false);
  });

  it('cấu hình ghi kiểm chặt: semver x.y.z, URL cửa hàng https/itms-apps/market, thông điệp chuỗi hoặc theo ngôn ngữ', () => {
    expect(appMinVersionConfigInputSchema.safeParse({ ios: '1.0.0', android: '1.2.3' }).success).toBe(true);
    expect(appMinVersionConfigInputSchema.safeParse({ ios: '1.0', android: '1.0.0' }).success).toBe(false);
    expect(appMinVersionConfigInputSchema.safeParse({ ios: 'v1.0.0' }).success).toBe(false);
    expect(appMinVersionConfigInputSchema.safeParse({ ios_store_url: 'https://apps.apple.com/app/id1' }).success).toBe(true);
    expect(appMinVersionConfigInputSchema.safeParse({ android_store_url: 'market://details?id=vn.allingo.app' }).success).toBe(true);
    expect(appMinVersionConfigInputSchema.safeParse({ ios_store_url: 'javascript:alert(1)' }).success).toBe(false);
    expect(appMinVersionConfigInputSchema.safeParse({ message: { vi: 'Cập nhật để dùng tính năng mới', en: 'Update' } }).success).toBe(true);
    expect(appMinVersionConfigInputSchema.safeParse({ message: '' }).success).toBe(false);
  });

  it('parseAppMinVersion đọc khoan dung: trường sai → null; không có mức nào → null (không chặn)', () => {
    expect(parseAppMinVersion({ ios: '1.0.0', android: '1.0.0' })).toEqual({ ios: '1.0.0', android: '1.0.0', message: null, ios_store_url: null, android_store_url: null });
    const parsed = parseAppMinVersion({ ios: '2.0', android: '1.1.0', message: { vi: 'Cập nhật' }, android_store_url: 'ftp://x' });
    expect(parsed).toEqual({ ios: null, android: '1.1.0', message: { vi: 'Cập nhật' }, ios_store_url: null, android_store_url: null });
    expect(appMinVersionSchema.safeParse(parsed).success).toBe(true);
    expect(parseAppMinVersion({})).toBeNull();
    expect(parseAppMinVersion('garbage')).toBeNull();
    expect(parseAppMinVersion(undefined)).toBeNull();
  });
});
