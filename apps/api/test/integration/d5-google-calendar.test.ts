import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { addDays, localDate } from '@allingo/planner';
import { FEATURE_CODES } from '@allingo/schemas';
import { DbService } from '../../src/shared/db/db.module.js';
import { OutboxService } from '../../src/shared/events/outbox.service.js';
import { PersonalDataRegistry } from '../../src/shared/events/personal-data.registry.js';
import { EntitlementService } from '../../src/modules/billing/index.js';
import {
  CalendarIntegrationService,
  GOOGLE_CALENDAR_CLIENT,
  eventIdFor,
  type MemoryGoogleCalendarClient,
} from '../../src/modules/growth/index.js';
import { bootTestApp, client } from './setup.js';

const TZ = 'Asia/Ho_Chi_Minh';
const uniq = () => crypto.randomBytes(5).toString('hex');

/**
 * Đợt 5 – Google Calendar (giả lập trong process, GOOGLE_CALENDAR_MODE=auto không có client id): state OAuth gắn người dùng,
 * kiểm scope/refresh token, token lưu mã hoá, lịch phụ "Allingo", đồng bộ chênh lệch (Free: tuần hiện tại; Pro: 21 ngày),
 * lộ trình đổi → outbox → đồng bộ lại, lịch bị xoá → tạo lại, quyền bị thu hồi → revoked + thông báo, ngắt kết nối/xoá tài khoản
 * → xoá lịch ở Google + thu hồi token + xoá bản ghi.
 */
describe('Đợt 5 – Google Calendar (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  let google: MemoryGoogleCalendarClient;

  const planBody = () => ({
    program: 'toeic',
    target_score: 650,
    exam_date: addDays(localDate(Date.now(), TZ), 56),
    weekly_minutes: 300,
    study_days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
    reminder_time: '07:30',
    timezone: TZ,
  });

  async function learner() {
    const c = client(app);
    const reg = await c.call('POST', '/auth/register', {
      email: `d5c-${uniq()}@example.com`,
      password: 'Hoc-vien#D5-cQ7m',
      display_name: 'Learner D5C',
      accept_terms: true,
    });
    expect(reg.status).toBe(201);
    const userId = reg.body.user.id as string;
    expect((await c.call('POST', '/me/plan', planBody())).status).toBe(201);
    return { c, userId };
  }

  async function connect(c: ReturnType<typeof client>) {
    const auth = await c.call('POST', '/integrations/google-calendar/authorize');
    expect(auth.status).toBe(200);
    const url = new URL(auth.body.authorize_url);
    const res = await c.call('POST', '/integrations/google-calendar', {
      code: url.searchParams.get('code'),
      state: url.searchParams.get('state'),
    });
    expect(res.status).toBe(200);
    return res;
  }

  async function waitSynced(c: ReturnType<typeof client>, after: string | null = null) {
    for (let i = 0; i < 100; i++) {
      const s = (await c.call('GET', '/integrations/google-calendar')).body;
      if (s.last_synced_at && s.last_synced_at !== after) return s;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('calendar not synced');
  }

  const rowOf = async (userId: string) =>
    (await dbs.db.select().from(schema.iamUserIntegrations).where(eq(schema.iamUserIntegrations.userId, userId)))[0];
  const calendarOf = async (userId: string) => google.calendars.get((await rowOf(userId))!.externalRef!)!;

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    process.env.PUSH_SENDER = 'memory';
    app = await bootTestApp();
    dbs = app.get(DbService);
    google = app.get<MemoryGoogleCalendarClient>(GOOGLE_CALENDAR_CLIENT);
    await dbs.db
      .update(schema.billingFeatureFlags)
      .set({ enabled: true })
      .where(eq(schema.billingFeatureFlags.key, 'ff.learning.study_plan'));
  });
  afterAll(async () => {
    delete process.env.PUSH_SENDER;
    await app?.close();
  });

  it('chưa kết nối → trạng thái sẵn sàng (giả lập); state sai người/hết hạn, thiếu scope, thiếu refresh token, code sai → 400 đúng lý do', async () => {
    const a = await learner();
    const b = await learner();
    const st = await a.c.call('GET', '/integrations/google-calendar');
    expect(st.status).toBe(200);
    expect(st.body).toMatchObject({
      provider: 'google_calendar',
      available: true,
      connected: false,
      status: null,
      synced_events: 0,
      window_days: 21,
      mock: true,
    });

    const auth = (await a.c.call('POST', '/integrations/google-calendar/authorize')).body;
    expect(auth.authorize_url).toContain('/api/integrations/google-calendar/callback');
    const stateA = new URL(auth.authorize_url).searchParams.get('state')!;
    expect(stateA).toBe(auth.state);

    // state của A dùng cho B → từ chối (chống gắn nhầm tài khoản)
    const wrong = await b.c.call('POST', '/integrations/google-calendar', { code: 'mock_x', state: stateA });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.details.reason).toBe('invalid_state');
    expect(
      (await a.c.call('POST', '/integrations/google-calendar', { code: 'mock_x', state: `${stateA}x` })).body.error
        .details.reason,
    ).toBe('invalid_state');
    expect(
      (await a.c.call('POST', '/integrations/google-calendar', { code: 'mock_no_scope', state: stateA })).body.error
        .details.reason,
    ).toBe('scope_missing');
    expect(
      (await a.c.call('POST', '/integrations/google-calendar', { code: 'mock_no_refresh', state: stateA })).body.error
        .details.reason,
    ).toBe('no_refresh_token');
    expect(
      (await a.c.call('POST', '/integrations/google-calendar', { code: 'mock_bad', state: stateA })).body.error.details
        .reason,
    ).toBe('oauth_failed');
    expect(
      (
        await a.c.call('POST', '/integrations/google-calendar', {
          code: 'mock_x',
          state: stateA,
          redirect_uri: 'https://evil.example/cb',
        })
      ).body.error.details.reason,
    ).toBe('redirect_uri_mismatch');
    expect((await a.c.call('GET', '/integrations/google-calendar')).body.connected).toBe(false);
    // chưa kết nối: đồng bộ → 404, ngắt kết nối → 204
    expect((await a.c.call('POST', '/integrations/google-calendar/sync')).status).toBe(404);
    expect((await a.c.call('DELETE', '/integrations/google-calendar')).status).toBe(204);
  });

  it('khách không kết nối được (403)', async () => {
    const g = client(app);
    const guest = await g.call('POST', '/auth/guest', {});
    if (guest.status !== 201 && guest.status !== 200) return; // môi trường không bật khách
    expect((await g.call('POST', '/integrations/google-calendar/authorize')).status).toBe(403);
  });

  it('kết nối → lịch "Allingo" + sự kiện theo ngày (Free: tuần hiện tại), token mã hoá; Pro → 21 ngày; đồng bộ lại không gọi Google khi không đổi', async () => {
    const { c, userId } = await learner();
    const res = await connect(c);
    expect(res.body).toMatchObject({ connected: true, status: 'active', calendar_name: 'Allingo' });
    const s1 = await waitSynced(c);
    expect(s1.synced_events).toBeGreaterThan(0);

    const row = (await rowOf(userId))!;
    expect(row.refreshTokenEnc).toMatch(/^v1\./);
    expect(row.refreshTokenEnc).not.toContain('mrt_');
    expect(row.accessTokenEnc).not.toContain('mat_');
    const cal = await calendarOf(userId);
    expect(cal.summary).toBe('Allingo');
    const today = localDate(Date.now(), TZ);
    const ids = [...cal.events.keys()].sort();
    expect(ids.length).toBe(s1.synced_events);
    // Free: chỉ tuần hiện tại (≤ 7 ngày từ hôm nay)
    expect(ids.every((id) => id >= eventIdFor('toeic', today) && id <= eventIdFor('toeic', addDays(today, 6)))).toBe(
      true,
    );
    const ev = cal.events.get(ids[0]!)!;
    expect(ev.start.dateTime).toMatch(/T07:30:00$/);
    expect(ev.start.timeZone).toBe(TZ);
    expect(ev.summary).toMatch(/^Allingo · TOEIC – \d+ nhiệm vụ \(\d+ phút\)$/);
    expect(ev.description).toContain('/toeic/today');

    // Pro → đồng bộ đủ cửa sổ 21 ngày
    await dbs.db.insert(schema.billingEntitlements).values(
      Object.values(FEATURE_CODES).map((f) => ({
        userId,
        programCode: 'toeic',
        featureCode: f,
        source: 'admin' as const,
        validFrom: new Date(Date.now() - 60_000),
        validTo: new Date(Date.now() + 30 * 86_400_000),
      })),
    );
    await app.get(EntitlementService).invalidate(userId);
    const sync = await c.call('POST', '/integrations/google-calendar/sync');
    expect(sync.status).toBe(202);
    expect(sync.body.status).toBe('completed');
    const s2 = (await c.call('GET', '/integrations/google-calendar')).body;
    expect(s2.synced_events).toBeGreaterThan(s1.synced_events);
    expect(
      [...(await calendarOf(userId)).events.keys()].some((id) => id > eventIdFor('toeic', addDays(today, 7))),
    ).toBe(true);

    // Không đổi gì → không gọi Calendar API (JOBS_INLINE: mỗi yêu cầu chạy ngay, không gom theo mốc)
    const calls = google.calls;
    expect((await c.call('POST', '/integrations/google-calendar/sync')).body.status).toBe('completed');
    expect(google.calls).toBe(calls);
  }, 30_000);

  it('hoàn thành nhiệm vụ → outbox plan_task.completed → sự kiện ngày đó cập nhật (✓); lịch bị xoá ở Google → tạo lại', async () => {
    const { c, userId } = await learner();
    await connect(c);
    await waitSynced(c);
    const today = localDate(Date.now(), TZ);
    const todayPlan = (await c.call('GET', '/me/plan/today?program=toeic')).body;
    const task =
      [...(todayPlan.tasks ?? [])].find(
        (t: { status: string; task_type: string }) => t.status === 'pending' && t.task_type === 'vocab_review',
      ) ?? todayPlan.tasks?.[0];
    if (!task) return; // hôm nay không có nhiệm vụ (lịch học không gồm ngày này)
    const before = (await calendarOf(userId)).events.get(eventIdFor('toeic', today))!.description;
    // Đọc mốc đồng bộ TRƯỚC khi đổi – relay nền của app test có thể giao sự kiện ngay sau PATCH
    const last = (await c.call('GET', '/integrations/google-calendar')).body.last_synced_at;
    expect((await c.call('PATCH', `/plan-tasks/${task.id}`, { status: 'done' })).status).toBe(200);
    for (let i = 0; i < 5; i++) await app.get(OutboxService).relayBatch();
    await waitSynced(c, last);
    const after = (await calendarOf(userId)).events.get(eventIdFor('toeic', today))!.description;
    expect(after).not.toBe(before);
    expect(after).toContain('✓');

    // người dùng xoá lịch "Allingo" ở Google → lần đồng bộ sau tạo lịch mới, đủ sự kiện
    const oldCal = (await rowOf(userId))!.externalRef!;
    google.calendars.delete(oldCal);
    // buộc upsert: làm sổ đồng bộ "cũ" để có ít nhất một lời gọi tới lịch đã mất
    await dbs.db
      .update(schema.iamUserIntegrations)
      .set({ syncState: { events: { [eventIdFor('toeic', today)]: 'stale' } } })
      .where(eq(schema.iamUserIntegrations.userId, userId));
    expect((await c.call('POST', '/integrations/google-calendar/sync')).body.status).toBe('completed');
    const row = (await rowOf(userId))!;
    expect(row.externalRef).not.toBe(oldCal);
    expect(google.calendars.get(row.externalRef!)!.events.size).toBe(Object.keys(row.syncState.events ?? {}).length);
  }, 30_000);

  it('Google lỗi tạm → status error + last_error (thử lại sau); quyền bị thu hồi → revoked, thông báo in-app, đồng bộ → 409; kết nối lại → active, giữ lịch cũ', async () => {
    const { c, userId } = await learner();
    await connect(c);
    await waitSynced(c);
    await dbs.db
      .update(schema.iamUserIntegrations)
      .set({ syncState: { events: {} } })
      .where(eq(schema.iamUserIntegrations.userId, userId));
    google.failNext(1);
    expect((await c.call('POST', '/integrations/google-calendar/sync')).body.status).toBe('failed');
    expect((await c.call('GET', '/integrations/google-calendar')).body).toMatchObject({
      status: 'error',
      last_error: 'google_unavailable',
    });

    const cal = (await rowOf(userId))!.externalRef;
    google.revokeAllTokens();
    expect((await c.call('POST', '/integrations/google-calendar/sync')).body.status).toBe('failed');
    expect((await c.call('GET', '/integrations/google-calendar')).body).toMatchObject({
      status: 'revoked',
      last_error: 'token_revoked',
    });
    const notes = await dbs.db
      .select()
      .from(schema.opsNotifications)
      .where(
        and(
          eq(schema.opsNotifications.userId, userId),
          eq(schema.opsNotifications.templateCode, 'growth.calendar_disconnected'),
        ),
      );
    expect(notes.length).toBeGreaterThanOrEqual(1);
    const again = await c.call('POST', '/integrations/google-calendar/sync');
    expect(again.status).toBe(409);
    expect(again.body.error.details.reason).toBe('reconnect_required');

    const re = await connect(c);
    expect(re.body.status).toBe('active');
    expect((await rowOf(userId))!.externalRef).toBe(cal);
  }, 40_000);

  it('ngắt kết nối → xoá lịch ở Google + thu hồi token + xoá bản ghi; xoá tài khoản (PersonalDataRegistry) cũng vậy', async () => {
    const a = await learner();
    await connect(a.c);
    await waitSynced(a.c);
    const calA = (await rowOf(a.userId))!.externalRef!;
    const revokedBefore = google.revoked.length;
    expect((await a.c.call('DELETE', '/integrations/google-calendar')).status).toBe(204);
    expect(google.calendars.has(calA)).toBe(false);
    expect(google.revoked.length).toBeGreaterThan(revokedBefore);
    expect(await rowOf(a.userId)).toBeUndefined();
    expect((await a.c.call('GET', '/integrations/google-calendar')).body.connected).toBe(false);
    const audit = await dbs.db
      .select()
      .from(schema.opsAuditLogs)
      .where(
        and(eq(schema.opsAuditLogs.actorUserId, a.userId), eq(schema.opsAuditLogs.action, 'integration.disconnected')),
      );
    expect(audit.length).toBe(1);

    const b = await learner();
    await connect(b.c);
    await waitSynced(b.c);
    const calB = (await rowOf(b.userId))!.externalRef!;
    expect(app.get(PersonalDataRegistry).names()).toContain('growth.calendar');
    expect(await app.get(CalendarIntegrationService).purgeUser(b.userId)).toBe(1);
    expect(google.calendars.has(calB)).toBe(false);
    expect(await rowOf(b.userId)).toBeUndefined();
  });
});
