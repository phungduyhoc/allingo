import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { APP_MIN_VERSION_DEFAULTS, APP_MIN_VERSION_FLAG } from '@allingo/schemas';
import { bootTestApp, client } from './setup.js';

const PASSWORD = 'Allingo@2026';

/**
 * v1.2 – R4: phiên bản app mobile tối thiểu – PUT /admin/flags/ff.app.min_version kiểm cấu hình, GET /flags (công khai, ẩn danh)
 * trả `app_min_version` khi cờ bật, null khi tắt; không lộ trường nội bộ của `rules.config`.
 */
describe('R4 – ff.app.min_version (integration)', () => {
  let app: NestFastifyApplication;
  let admin: ReturnType<typeof client>;
  const put = (body: Record<string, unknown>) => admin.call('PUT', `/admin/flags/${APP_MIN_VERSION_FLAG}`, body);

  beforeAll(async () => {
    app = await bootTestApp({ appRole: true });
    admin = client(app);
    expect((await admin.call('POST', '/auth/login', { email: 'admin@allingo.dev', password: PASSWORD })).status).toBe(200);
  }, 180_000);

  afterAll(async () => {
    if (app) {
      // Trả về mặc định của seed core (bật, 1.0.0/1.0.0) cho các tệp test khác dùng chung DB
      await put({ enabled: true, rules: { config: { ...APP_MIN_VERSION_DEFAULTS } } }).catch(() => undefined);
      await app.close();
    }
  });

  it('seed core: cờ bật với 1.0.0/1.0.0 và là cờ công khai', async () => {
    const f = await admin.call('GET', `/admin/flags/${APP_MIN_VERSION_FLAG}`);
    expect(f.status).toBe(200);
    expect(f.body.public).toBe(true);
    expect(f.body.rules?.config).toMatchObject(APP_MIN_VERSION_DEFAULTS);
  });

  it('cấu hình sai kiểu → 400 invalid_min_version_config; hợp lệ → GET /flags ẩn danh trả phần công khai', async () => {
    const bad = await put({ enabled: true, rules: { config: { ios: '1.0', android_store_url: 'javascript:alert(1)' } } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.reason).toBe('invalid_min_version_config');

    const ok = await put({ enabled: true, rules: { config: { ios: '1.2.0', android: '1.1.0', message: { vi: 'Cập nhật để tiếp tục', en: 'Update to continue' }, android_store_url: 'market://details?id=vn.allingo.app', internal_note: 'không lộ' } } });
    expect(ok.status).toBe(200);
    const flags = await client(app).call('GET', '/flags');
    expect(flags.status).toBe(200);
    expect(flags.body.flags[APP_MIN_VERSION_FLAG]).toBe(true);
    expect(flags.body.app_min_version).toEqual({
      ios: '1.2.0',
      android: '1.1.0',
      message: { vi: 'Cập nhật để tiếp tục', en: 'Update to continue' },
      ios_store_url: null,
      android_store_url: 'market://details?id=vn.allingo.app',
    });
    expect(JSON.stringify(flags.body)).not.toContain('internal_note');
  });

  it('tắt cờ → app_min_version null (không buộc cập nhật)', async () => {
    expect((await put({ enabled: false })).status).toBe(200);
    const flags = await client(app).call('GET', '/flags');
    expect(flags.body.flags[APP_MIN_VERSION_FLAG]).toBe(false);
    expect(flags.body.app_min_version).toBeNull();
  });
});
