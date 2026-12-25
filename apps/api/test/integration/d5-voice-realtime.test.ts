import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { FEATURE_CODES } from '@allingo/schemas';
import { DbService } from '../../src/shared/db/db.module.js';
import { PersonalDataRegistry } from '../../src/shared/events/personal-data.registry.js';
import { EntitlementService } from '../../src/modules/billing/index.js';
import { VOICE_ROOM_PROVIDER, VoiceSessionsService, type MockRoomProvider } from '../../src/modules/learning/index.js';
import { bootTestApp, client } from './setup.js';

const VERSION = process.env.VOICE_CONSENT_VERSION ?? '2026-11';
const uniq = () => crypto.randomBytes(5).toString('hex');

/**
 * Đợt 5 – voice realtime (phòng giả lập, VOICE_REALTIME_MODE=auto không có LiveKit): thứ tự kiểm khi cấp token (khách, consent,
 * kịch bản, phiên mở, quota phút), webhook LiveKit có chữ ký (vào phòng → active, rời phòng → tính phút làm tròn lên vào
 * voice_minutes), kết thúc idempotent, hết phút → 429, Exam Mode → 403, quét quá hạn, prompt registry cho agent, chi phí ai_tasks.
 */
describe('Đợt 5 – voice realtime (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  let rooms: MockRoomProvider;
  let fastify: ReturnType<NestFastifyApplication['getHttpAdapter']>['getInstance'] extends () => infer F ? F : never;

  async function learner(opts: { consent?: boolean } = {}) {
    const c = client(app);
    const reg = await c.call('POST', '/auth/register', {
      email: `d5v-${uniq()}@example.com`,
      password: 'Hoc-vien#D5-vQ8k',
      display_name: 'Learner D5V',
      accept_terms: true,
    });
    expect(reg.status).toBe(201);
    if (opts.consent !== false)
      expect(
        (await c.call('POST', '/me/consents', { type: 'voice_processing', granted: true, version: VERSION })).status,
      ).toBe(200);
    return { c, userId: reg.body.user.id as string };
  }

  async function hook(body: Record<string, unknown>, signed = true) {
    const raw = JSON.stringify(body);
    const res = await fastify.inject({
      method: 'POST',
      url: '/v1/webhooks/livekit',
      payload: raw,
      headers: {
        'content-type': 'application/webhook+json',
        ...(signed ? { authorization: await rooms.signWebhook(raw) } : { authorization: 'bogus' }),
      },
    });
    return { status: res.statusCode, body: res.json<{ ok: boolean; handled: boolean }>() };
  }
  const secs = (d: Date) => String(Math.floor(d.getTime() / 1000));
  /** token giả lập `mock.<base64url JSON>` */
  const identityOf = (token: string) =>
    (JSON.parse(Buffer.from(token.replace(/^mock\./, ''), 'base64url').toString()) as { identity: string }).identity;
  const row = async (id: string) =>
    (await dbs.db.select().from(schema.learnVoiceSessions).where(eq(schema.learnVoiceSessions.id, id)))[0]!;
  const voiceUsed = async (c: ReturnType<typeof client>) =>
    (
      (await c.call('GET', '/me/entitlements?program=toeic')).body.quotas as Array<{
        feature: string;
        used: number;
        remaining: number | null;
      }>
    ).find((q) => q.feature === 'voice_minutes');

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    app = await bootTestApp();
    dbs = app.get(DbService);
    rooms = app.get<MockRoomProvider>(VOICE_ROOM_PROVIDER);
    fastify = app.getHttpAdapter().getInstance();
  });
  afterAll(async () => {
    await app?.close();
  });

  it('khách 403; chưa đồng ý xử lý giọng nói 403 consent_required; kịch bản không hợp chương trình 400', async () => {
    const g = client(app);
    const guest = await g.call('POST', '/auth/guest', {});
    if (guest.status === 200 || guest.status === 201) {
      const r = await g.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'free_talk' });
      expect(r.status).toBe(403);
    }
    const { c } = await learner({ consent: false });
    const r1 = await c.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'free_talk' });
    expect(r1.status).toBe(403);
    expect(r1.body.error).toMatchObject({
      code: 'consent_required',
      details: { consent: 'voice_processing', document: 'voice_consent' },
    });
    expect(
      (await c.call('POST', '/me/consents', { type: 'voice_processing', granted: true, version: VERSION })).status,
    ).toBe(200);
    const r2 = await c.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'ielts_part1' });
    expect(r2.status).toBe(400);
    expect(r2.body.error.details.reason).toBe('scenario_unavailable');
    expect((await c.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'nope' })).status).toBe(400);
  });

  it('Free 5 phút/tháng: token (max_seconds theo phút còn lại), một phiên mở; webhook vào → active, rời → 3 phút (130 giây làm tròn lên); kết thúc trước khi vào → 0 phút; hết phút → 429', async () => {
    const { c, userId } = await learner();
    const t1 = await c.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'free_talk', topic: 'travel' });
    expect(t1.status).toBe(201);
    expect(t1.body).toMatchObject({
      provider: 'mock',
      url: '',
      max_seconds: 300,
      scenario: 'free_talk',
      minutes_remaining: 5,
    });
    expect(t1.body.room).toBe(`allingo-rt-${t1.body.session_id}`);
    const identity = identityOf(t1.body.token);
    expect(identity).toMatch(/^learner-[0-9a-f]{16}$/);
    expect(identity).not.toContain(userId.slice(0, 8));

    const busy = await c.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'free_talk' });
    expect(busy.status).toBe(409);
    expect(busy.body.error.details).toMatchObject({ reason: 'session_open', session_id: t1.body.session_id });

    const joined = new Date(Date.now() - 130_000);
    expect(
      (
        await hook({
          event: 'participant_joined',
          room: { name: t1.body.room },
          participant: { identity, joinedAt: secs(joined) },
          createdAt: secs(joined),
        })
      ).body,
    ).toEqual({ ok: true, handled: true });
    expect((await row(t1.body.session_id)).status).toBe('active');
    // agent (không phải người học) rời phòng → bỏ qua
    expect(
      (
        await hook({
          event: 'participant_left',
          room: { name: t1.body.room },
          participant: { identity: 'agent-xyz' },
          createdAt: secs(new Date()),
        })
      ).body.handled,
    ).toBe(false);
    expect(
      (
        await hook({
          event: 'participant_left',
          room: { name: t1.body.room },
          participant: { identity },
          createdAt: secs(new Date()),
        })
      ).body.handled,
    ).toBe(true);
    const s1 = await row(t1.body.session_id);
    expect(s1).toMatchObject({ status: 'ended', endReason: 'participant_left', billedMinutes: 3 });
    expect(s1.billedSeconds).toBeGreaterThanOrEqual(129);
    expect(rooms.deleted).toContain(t1.body.room);
    expect((await voiceUsed(c))?.used).toBe(3);
    // webhook lặp + kết thúc lại → không tính thêm
    await hook({ event: 'room_finished', room: { name: t1.body.room }, createdAt: secs(new Date()) });
    const again = await c.call('POST', `/ai/realtime/sessions/${t1.body.session_id}/end`);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ status: 'ended', billed_minutes: 3, end_reason: 'participant_left' });
    expect((await voiceUsed(c))?.used).toBe(3);

    // còn 2 phút → max_seconds 120; kết thúc trước khi vào phòng → 0 phút
    const t2 = await c.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'toeic_q11' });
    expect(t2.body).toMatchObject({ max_seconds: 120, minutes_remaining: 2 });
    expect((await c.call('POST', `/ai/realtime/sessions/${t2.body.session_id}/end`)).body).toMatchObject({
      status: 'ended',
      billed_minutes: 0,
      end_reason: 'client',
    });

    // phiên dài hơn trần → tính theo max_seconds (2 phút) → hết phút → 429
    const t3 = await c.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'free_talk' });
    expect(t3.body.max_seconds).toBe(120);
    await app.get(VoiceSessionsService).markActive(t3.body.session_id, new Date(Date.now() - 400_000));
    expect((await c.call('POST', `/ai/realtime/sessions/${t3.body.session_id}/end`)).body).toMatchObject({
      billed_seconds: 120,
      billed_minutes: 2,
    });
    expect((await voiceUsed(c))?.remaining).toBe(0);
    const over = await c.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'free_talk' });
    expect(over.status).toBe(429);
    expect(over.body.error.details.quota).toMatchObject({
      feature: 'voice_minutes',
      period: 'month',
      limit: 5,
      remaining: 0,
    });

    // lịch sử mới nhất trước; phiên người khác → 404
    const list = await c.call('GET', '/me/voice-sessions?limit=2');
    expect(list.body.data.map((s: { id: string }) => s.id)).toEqual([t3.body.session_id, t2.body.session_id]);
    expect(list.body.next_cursor).toBeTruthy();
    expect(
      (await c.call('GET', `/me/voice-sessions?cursor=${encodeURIComponent(list.body.next_cursor)}`)).body.data.map(
        (s: { id: string }) => s.id,
      ),
    ).toEqual([t1.body.session_id]);
    const other = await learner();
    expect((await other.c.call('POST', `/ai/realtime/sessions/${t1.body.session_id}/end`)).status).toBe(404);
  });

  it('Pro 60 phút; webhook sai chữ ký 401, phòng lạ bỏ qua; quét: chưa vào quá hạn → expired, active mất webhook → kết thúc theo trần', async () => {
    const { c, userId } = await learner();
    await dbs.db
      .insert(schema.billingEntitlements)
      .values(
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
    await dbs.db
      .insert(schema.billingSubscriptions)
      .values({
        userId,
        planId: (
          await dbs.db
            .select({ id: schema.billingPlans.id })
            .from(schema.billingPlans)
            .where(eq(schema.billingPlans.kind, 'monthly'))
            .limit(1)
        )[0]!.id,
        status: 'active',
        currentPeriodStart: new Date(Date.now() - 86_400_000),
        currentPeriodEnd: new Date(Date.now() + 29 * 86_400_000),
      })
      .catch(() => undefined);
    await app.get(EntitlementService).invalidate(userId);
    const t = await c.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'free_talk' });
    expect(t.status).toBe(201);
    expect(t.body.max_seconds).toBe(600);
    expect(
      (
        await hook(
          { event: 'participant_left', room: { name: t.body.room }, participant: { identity: 'learner-x' } },
          false,
        )
      ).status,
    ).toBe(401);
    expect((await hook({ event: 'room_finished', room: { name: 'other-room' } })).body).toEqual({
      ok: true,
      handled: false,
    });

    const svc = app.get(VoiceSessionsService);
    const swept = await svc.sweep(new Date(Date.now() + 10 * 60_000));
    expect(swept.expired).toBeGreaterThanOrEqual(1);
    expect(await row(t.body.session_id)).toMatchObject({ status: 'expired', endReason: 'expired', billedMinutes: 0 });

    const t2 = await c.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'toeic_q11' });
    const started = new Date(Date.now() - 10 * 60_000);
    await svc.markActive(t2.body.session_id, started);
    const s2 = await svc.sweep();
    expect(s2.capped).toBe(1);
    expect(await row(t2.body.session_id)).toMatchObject({
      status: 'ended',
      endReason: 'time_limit',
      billedSeconds: 180,
      billedMinutes: 3,
    });
  });

  it('agent: ngữ cảnh + prompt registry realtime_tutor (kịch bản, chủ đề bọc <user_input>); usage → ai_tasks có chi phí; phiên đã kết thúc → null', async () => {
    const { c, userId } = await learner();
    const t = await c.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'free_talk' });
    const svc = app.get(VoiceSessionsService);
    const ctx = (await svc.agentContext(t.body.session_id, 'my weekend trip'))!;
    expect(ctx).toMatchObject({
      program: 'toeic',
      scenario: 'free_talk',
      maxSeconds: 300,
      modelAlias: 'google:gemini-live',
      voice: 'Kore',
      language: 'en-US',
    });
    expect(ctx.modelId).toBeTruthy();
    expect(ctx.instructions).toContain('VOICE SESSION OVERRIDES');
    expect(ctx.instructions).toContain('Free conversation practice');
    expect(ctx.instructions).not.toContain('IELTS Speaking Part 1 (interview');
    expect(ctx.opening).toMatch(/<user_input>\s*my weekend trip\s*<\/user_input>/);
    expect(ctx.promptVersionId).toBeTruthy();
    await svc.markActive(t.body.session_id, new Date(Date.now() - 65_000));
    await svc.recordUsage(t.body.session_id, { input_tokens: 1625, output_tokens: 1500, input_audio_tokens: 1600 });
    const ended = await c.call('POST', `/ai/realtime/sessions/${t.body.session_id}/end`);
    expect(ended.body.billed_minutes).toBe(2);
    const r = await row(t.body.session_id);
    expect(r.aiTaskId).toBeTruthy();
    const [task] = await dbs.db
      .select()
      .from(schema.aiAiTasks)
      .where(and(eq(schema.aiAiTasks.id, r.aiTaskId!), eq(schema.aiAiTasks.userId, userId)));
    expect(task).toMatchObject({
      taskCode: 'realtime_tutor',
      status: 'succeeded',
      tokensIn: 1625,
      tokensOut: 1500,
      creditsCharged: 0,
    });
    expect(Number(task!.costUsd)).toBeGreaterThan(0);
    expect(await svc.agentContext(t.body.session_id, null)).toBeNull();
  });

  it('Exam Mode đang thi → 403 exam_mode_locked; xoá tài khoản xoá phiên voice', async () => {
    const { c, userId } = await learner();
    const [set] = await dbs.db
      .select({ id: schema.catalogTestSets.id })
      .from(schema.catalogTestSets)
      .where(eq(schema.catalogTestSets.code, 'toeic-mini-lr-01'));
    expect(set).toBeTruthy();
    const exam = await c.call(
      'POST',
      '/attempts',
      { program: 'toeic', mode: 'exam', test_set_id: set!.id },
      { 'idempotency-key': crypto.randomUUID() },
    );
    expect(exam.status).toBe(201);
    const r = await c.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'free_talk' });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('exam_mode_locked');
    expect((await c.call('POST', `/attempts/${exam.body.id}/submit`)).status).toBe(200);
    const ok = await c.call('POST', '/ai/realtime/token', { program: 'toeic', scenario: 'free_talk' });
    expect(ok.status).toBe(201);
    expect(app.get(PersonalDataRegistry).names()).toContain('learning.voice_sessions');
    const out = await app.get(PersonalDataRegistry).purgeAll(userId);
    expect(out['learning.voice_sessions']).toBe(1);
  });
});
