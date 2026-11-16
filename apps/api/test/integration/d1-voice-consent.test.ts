import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const uniq = () => Math.random().toString(36).slice(2, 8);
const VERSION = process.env.VOICE_CONSENT_VERSION ?? '2026-11';

/** Đợt 1 (S180): ghi âm cần đồng ý `voice_processing` của phiên bản văn bản hiện hành; thu hồi → chặn lại; ảnh không cần */
describe('Đợt 1 – đồng ý xử lý giọng nói trước khi ghi âm (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;

  beforeAll(async () => {
    app = await bootTestApp();
    dbs = app.get(DbService);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('thiếu / phiên bản cũ / đã thu hồi → 403 consent_required; đồng ý đúng phiên bản → 201', async () => {
    const c = client(app);
    expect((await c.call('POST', '/auth/register', { email: `d1c-${uniq()}@example.com`, password: 'Hoc-vien#D1-qT7n', display_name: 'Learner D1', accept_terms: true })).status).toBe(201);
    const userId = (await c.call('GET', '/me')).body.id as string;
    const rec = { kind: 'recording', mime_type: 'audio/wav', size_bytes: 2048, duration_ms: 2000 };
    const r1 = await c.call('POST', '/uploads/presign', rec);
    expect(r1.status).toBe(403);
    expect(r1.body.error).toMatchObject({ code: 'consent_required', details: { consent: 'voice_processing', version: VERSION, document: 'voice_consent' } });
    // Ảnh không cần đồng ý giọng nói
    expect((await c.call('POST', '/uploads/presign', { kind: 'image', mime_type: 'image/png', size_bytes: 2048 })).status).toBe(201);

    // Đồng ý phiên bản cũ → vẫn chặn
    await dbs.db.insert(schema.iamConsents).values({ userId, type: 'voice_processing', version: '2020-01' });
    expect((await c.call('POST', '/uploads/presign', rec)).status).toBe(403);

    expect((await c.call('POST', '/me/consents', { type: 'voice_processing', granted: true, version: VERSION })).status).toBe(200);
    const ok = await c.call('POST', '/uploads/presign', rec);
    expect(ok.status).toBe(201);
    expect(ok.body.resource_id).toEqual(expect.any(String));

    // Thu hồi → chặn lại
    expect((await c.call('POST', '/me/consents', { type: 'voice_processing', granted: false })).status).toBe(200);
    expect((await c.call('POST', '/uploads/presign', rec)).status).toBe(403);
    const rows = await dbs.db.select().from(schema.iamConsents).where(eq(schema.iamConsents.userId, userId));
    expect(rows.filter((r) => r.type === 'voice_processing' && !r.revokedAt)).toHaveLength(0);
  });
});
