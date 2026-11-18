import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { DbService } from '../../src/shared/db/db.module.js';
import { PersonalDataRegistry } from '../../src/shared/events/personal-data.registry.js';
import { EXPO_PUSH_SENDER, NotificationsService, type MemoryExpoPushSender } from '../../src/modules/growth/index.js';
import { bootTestApp, client } from './setup.js';

const uniq = () => crypto.randomBytes(6).toString('hex');
const tok = (label = uniq()) => `ExponentPushToken[${label}${uniq()}]`;

/**
 * Đợt 6 (S216) – token Expo push của app mobile: đăng ký idempotent theo token (máy đổi người đăng nhập → chuyển chủ), không
 * trả token ra API, đẩy thông báo tới cả token app (sender bộ nhớ ở test), DeviceNotRegistered → xoá, xoá tài khoản → xoá token.
 */
describe('Đợt 6 – push app mobile (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  let expo: MemoryExpoPushSender;

  async function learner() {
    const c = client(app);
    const reg = await c.call('POST', '/auth/register', { email: `d6p-${uniq()}@example.com`, password: 'Hoc-vien#D6-pQ8k', display_name: 'Learner D6P', accept_terms: true });
    expect(reg.status).toBe(201);
    return { c, userId: reg.body.user.id as string };
  }
  const tokensOf = async (userId: string) => dbs.db.select().from(schema.opsMobilePushTokens).where(eq(schema.opsMobilePushTokens.userId, userId));

  beforeAll(async () => {
    app = await bootTestApp();
    dbs = app.get(DbService);
    expo = app.get<MemoryExpoPushSender>(EXPO_PUSH_SENDER);
  });
  afterAll(async () => {
    await app?.close();
  });

  it('đăng ký: 400 token sai định dạng, 201 mới, 200 cùng token (cập nhật); danh sách không lộ token', async () => {
    const { c } = await learner();
    expect((await c.call('POST', '/me/push-tokens', { token: 'fcm:abc', platform: 'android' })).status).toBe(400);
    const t = tok();
    const r1 = await c.call('POST', '/me/push-tokens', { token: t, platform: 'ios', app_version: '0.1.0', locale: 'vi' });
    expect(r1.status).toBe(201);
    expect(r1.body).toMatchObject({ platform: 'ios', app_version: '0.1.0', locale: 'vi', created: true });
    const r2 = await c.call('POST', '/me/push-tokens', { token: t, platform: 'ios', app_version: '0.2.0' });
    expect(r2.status).toBe(200);
    expect(r2.body).toMatchObject({ id: r1.body.id, app_version: '0.2.0', created: false });
    const list = await c.call('GET', '/me/push-tokens');
    expect(list.body.data).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toContain(t);
    // Tuỳ chọn thông báo đếm cả thiết bị app
    expect((await c.call('GET', '/me/notification-preferences')).body.push_subscriptions).toBe(1);
  });

  it('máy đổi người đăng nhập: token chuyển sang người dùng mới', async () => {
    const a = await learner();
    const b = await learner();
    const t = tok();
    expect((await a.c.call('POST', '/me/push-tokens', { token: t, platform: 'android' })).status).toBe(201);
    expect((await b.c.call('POST', '/me/push-tokens', { token: t, platform: 'android' })).status).toBe(200);
    expect(await tokensOf(a.userId)).toHaveLength(0);
    expect((await tokensOf(b.userId)).map((r) => r.token)).toEqual([t]);
  });

  it('đẩy thông báo: gửi tới token app (url/notification_id trong data), DeviceNotRegistered → xoá, lỗi tạm → tăng failure_count', async () => {
    const { c, userId } = await learner();
    const ok = tok('ok');
    await c.call('POST', '/me/push-tokens', { token: ok, platform: 'ios' });
    await c.call('POST', '/me/push-tokens', { token: tok('Gone'), platform: 'android' });
    await c.call('POST', '/me/push-tokens', { token: tok('Fail'), platform: 'android' });
    const before = expo.sent.length;
    const nid = crypto.randomUUID();
    const d = await app.get(NotificationsService).pushToUser(userId, { v: 1, notification_id: nid, template_code: 'study_reminder', title: 'Đến giờ học', body: 'Còn 2 bài hôm nay', url: '/toeic/plan', tag: 'allingo-study_reminder', locale: 'vi', sent_at: new Date().toISOString() }, { urgency: 'high' });
    expect(d).toMatchObject({ sent: 1, failed: 2, removed: 1 });
    const m = expo.sent.slice(before).find((x) => x.to === ok)!;
    expect(m).toMatchObject({ title: 'Đến giờ học', body: 'Còn 2 bài hôm nay', priority: 'high', channelId: 'default', data: { url: '/toeic/plan', notification_id: nid, template_code: 'study_reminder' } });
    const rows = await tokensOf(userId);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.token === ok)?.lastSuccessAt).toBeInstanceOf(Date);
    expect(rows.find((r) => r.token.includes('Fail'))?.failureCount).toBe(1);
  });

  it('huỷ đăng ký: 204 rồi 404; người khác không xoá được; xoá tài khoản → xoá token', async () => {
    const a = await learner();
    const b = await learner();
    const r = await a.c.call('POST', '/me/push-tokens', { token: tok(), platform: 'ios' });
    expect((await b.c.call('DELETE', `/me/push-tokens/${r.body.id}`)).status).toBe(404);
    expect((await a.c.call('DELETE', `/me/push-tokens/${r.body.id}`)).status).toBe(204);
    expect((await a.c.call('DELETE', `/me/push-tokens/${r.body.id}`)).status).toBe(404);
    await b.c.call('POST', '/me/push-tokens', { token: tok(), platform: 'android' });
    const purged = await app.get(PersonalDataRegistry).purgeAll(b.userId);
    expect(purged['growth.push']).toBeGreaterThanOrEqual(1);
    expect(await tokensOf(b.userId)).toHaveLength(0);
  });
});
