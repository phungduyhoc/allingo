import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { TOEIC_WRITING_FULL_01 } from '@allingo/schemas';
import { MockProvider, ModelRouter } from '../../src/modules/ai-gateway/index.js';
import { CreditService } from '../../src/modules/billing/index.js';
import { SpeechAnalysisService } from '../../src/modules/speech/index.js';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const uniq = () => Math.random().toString(36).slice(2, 8);

/** WAV PCM 16 kHz mono (như test C5/C7) */
function wav(seconds: number, seed: number): Buffer {
  const rate = 16000;
  const n = Math.round(seconds * rate);
  const data = Buffer.alloc(n * 2);
  let x = seed * 9301 + 49297;
  for (let i = 0; i < n; i++) {
    x = (x * 9301 + 49297) % 233280;
    data.writeInt16LE(Math.round(((x / 233280) * 2 - 1) * 2000 * Math.sin(i / 40)), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'latin1');
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8, 'latin1');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'latin1');
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const ESSAY_Q8 = Array.from({ length: 6 }, (_, i) =>
  i === 0
    ? 'I prefer to live close to my workplace, even if the rent is higher, because time is the most valuable thing I have.'
    : `Reason ${i} is that a short trip to work gives me more energy, more time with my family and fewer problems with traffic every single day.`,
).join(' ');

/**
 * Đợt 1 – hoàn thiện đề TOEIC S&W: S190 chấm lại câu lỗi kỹ thuật (POST /attempts/{id}/regrade – không chấm lại câu lỗi của bài
 * làm, credit chỉ trừ khi chấm xong, giới hạn lần), S194 cắt ghi âm theo thời gian nói khi phân tích, S192 điểm 0–200 trong /me/stats.
 */
describe('Đợt 1 – hoàn thiện đề TOEIC S&W (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;

  async function learner(credits: number) {
    const c = client(app);
    expect((await c.call('POST', '/auth/register', { email: `d1sw-${uniq()}@example.com`, password: 'Hoc-vien#D1-qT7n', display_name: 'Learner D1', accept_terms: true })).status).toBe(201);
    const userId = (await c.call('GET', '/me')).body.id as string;
    await dbs.db.insert(schema.billingEntitlements).values({ userId, programCode: 'toeic', featureCode: 'grade_writing', source: 'promo', validFrom: new Date(Date.now() - 60_000), validTo: null });
    const cs = app.get(CreditService);
    const [a] = await dbs.db.select({ id: schema.iamUsers.id }).from(schema.iamUsers).where(eq(schema.iamUsers.email, 'admin@allingo.dev'));
    await dbs.db.transaction(async (tx) => cs.adjust(tx, userId, credits - (await cs.balance(userId)), { actorId: a!.id, note: 'd1 sw test' }));
    return { c, userId };
  }

  async function waitGraded(c: ReturnType<typeof client>, id: string) {
    for (let i = 0; i < 150; i++) {
      const r = await c.call('GET', `/attempts/${id}/result`);
      if (r.body.toeic_sw?.status === 'graded') return r.body.toeic_sw;
      await new Promise((res) => setTimeout(res, 100));
    }
    throw new Error(`attempt ${id} not graded`);
  }

  /** Mở đề Writing đầy đủ, trả lời Q1–6 + Q8 (Q3 quá ngắn, Q7 bỏ trống), nộp */
  async function writingAttempt(c: ReturnType<typeof client>): Promise<string> {
    const list = await c.call('GET', '/programs/toeic/test-sets?limit=100');
    const ts = (list.body.data as Array<{ id: string; code: string }>).find((t) => t.code === TOEIC_WRITING_FULL_01.code)!;
    const a = await c.call('POST', '/attempts', { program: 'toeic', test_set_id: ts.id, mode: 'exam' });
    expect(a.status).toBe(201);
    const id = a.body.id as string;
    const [q1, q2, q3, q4, q5, q6, , q8] = a.body.sw_format.steps.flatMap((s: { question_ids: string[] }) => s.question_ids) as string[];
    const essay = (question_id: string, text: string) => ({ question_id, answer: { type: 'essay', text } });
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [essay(q1!, 'A man is reading a newspaper while he sits on a bench.'), essay(q2!, 'The woman is using her laptop next to a cup of coffee.'), essay(q3!, 'People wait'), essay(q4!, 'The chef is stirring soup in a large pot.'), essay(q5!, 'A man is repairing his bike so that he can ride it.')] })).status).toBe(204);
    await c.call('POST', `/attempts/${id}/events`, { type: 'step_start', meta: { step: 'w6' } });
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [essay(q6!, 'Dear Marcus, I am available on July 18 and July 19 in the morning, and I can work all day on July 20. Could you tell me whether volunteers receive a meal? Best regards, Linh')] })).status).toBe(204);
    await c.call('POST', `/attempts/${id}/events`, { type: 'step_start', meta: { step: 'w7' } });
    await c.call('POST', `/attempts/${id}/events`, { type: 'step_start', meta: { step: 'w8' } });
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [essay(q8!, ESSAY_Q8)] })).status).toBe(204);
    expect((await c.call('POST', `/attempts/${id}/submit`, {})).status).toBe(200);
    return id;
  }

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    process.env.CATALOG_CACHE_TTL_SECONDS = '0';
    process.env.SPEECH_PROVIDER = 'mock';
    app = await bootTestApp();
    dbs = app.get(DbService);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('S190: AI lỗi → câu failed (không trừ credit) → chấm lại chỉ câu lỗi kỹ thuật → graded + trừ credit; hết câu lỗi → 409', async () => {
    const { c, userId } = await learner(100);
    const router = app.get(ModelRouter);
    const original = router.mock;
    router.setAdapter('mock', new MockProvider({ failTaskCodes: new Set(['grade_writing_toeic']) }));
    let id: string;
    try {
      id = await writingAttempt(c);
      const first = await waitGraded(c, id);
      const failed = (first.items as Array<{ status: string; error_code: string | null }>).filter((i) => i.status === 'failed');
      expect(failed.filter((i) => i.error_code === 'ai_failed')).toHaveLength(6);
      expect(failed.filter((i) => i.error_code === 'text_too_short')).toHaveLength(1);
      expect(first.scaled).toBe(0);
    } finally {
      router.setAdapter('mock', original);
    }
    expect(await app.get(CreditService).balance(userId)).toBe(100);

    // Người khác → 404
    const other = await learner(100);
    expect((await other.c.call('POST', `/attempts/${id}/regrade`)).status).toBe(404);

    const r = await c.call('POST', `/attempts/${id}/regrade`);
    expect(r.status).toBe(202);
    expect(r.body).toMatchObject({ attempt_id: id, status: 'submitted', round: 1, credits_required: 30 });
    expect(r.body.items).toHaveLength(6);
    expect(r.body.items.every((i: { previous_error: string }) => i.previous_error === 'ai_failed')).toBe(true);
    const again = await waitGraded(c, id);
    expect(again.regrades).toBe(1);
    const byStatus = (again.items as Array<{ status: string; error_code: string | null }>).reduce<Record<string, number>>((m, i) => ({ ...m, [i.status]: (m[i.status] ?? 0) + 1 }), {});
    expect(byStatus).toMatchObject({ graded: 6, failed: 1, unanswered: 1 });
    expect(again.scaled).toBeGreaterThan(0);
    expect(await app.get(CreditService).balance(userId)).toBe(70);
    const [row] = await dbs.db.select().from(schema.learnAttempts).where(eq(schema.learnAttempts.id, id));
    expect(row!.status).toBe('graded');

    // S192: điểm 0–200 có trong /me/stats (chuỗi riêng, không vào score_history 10–990)
    const st = await c.call('GET', '/me/stats?program=toeic');
    expect(st.status).toBe(200);
    expect(st.body.sw_history).toContainEqual(expect.objectContaining({ attempt_id: id, skill: 'writing', scaled: again.scaled }));
    expect(st.body.sw_latest.writing).toMatchObject({ scaled: again.scaled, best: again.scaled, count: 1 });
    expect(st.body.sw_latest.speaking).toBeNull();
    expect((st.body.score_history as Array<{ attempt_id: string }>).some((h) => h.attempt_id === id)).toBe(false);

    // Còn lại chỉ câu quá ngắn (lỗi của bài làm) → không chấm lại
    const none = await c.call('POST', `/attempts/${id}/regrade`);
    expect(none.status).toBe(409);
    expect(none.body.error.details.reason).toBe('nothing_to_regrade');
  });

  it('S190: thiếu credit cho câu chấm lại → 402; đề không phải S&W → 400', async () => {
    const { c, userId } = await learner(100);
    const router = app.get(ModelRouter);
    const original = router.mock;
    router.setAdapter('mock', new MockProvider({ failTaskCodes: new Set(['grade_writing_toeic']) }));
    let id: string;
    try {
      id = await writingAttempt(c);
      await waitGraded(c, id);
    } finally {
      router.setAdapter('mock', original);
    }
    const cs = app.get(CreditService);
    const [a] = await dbs.db.select({ id: schema.iamUsers.id }).from(schema.iamUsers).where(eq(schema.iamUsers.email, 'admin@allingo.dev'));
    await dbs.db.transaction(async (tx) => cs.adjust(tx, userId, 10 - (await cs.balance(userId)), { actorId: a!.id, note: 'd1 sw poor' }));
    const poor = await c.call('POST', `/attempts/${id}/regrade`);
    expect(poor.status).toBe(402);
    expect(poor.body.error.details).toMatchObject({ required: 30, balance: 10 });

    const lr = (await c.call('GET', '/programs/toeic/test-sets?limit=100')).body.data.find((t: { kind: string; skills?: string[] }) => t.kind === 'mini' && !(t.skills ?? []).includes('writing'));
    const att = await c.call('POST', '/attempts', { program: 'toeic', test_set_id: lr.id, mode: 'practice' });
    await c.call('POST', `/attempts/${att.body.id}/submit`, {});
    expect((await c.call('POST', `/attempts/${att.body.id}/regrade`)).status).toBe(400);
  });

  it('S194: phân tích chỉ giữ thời gian cho phép (maxMs) – thời lượng đã phân tích + cờ truncated', async () => {
    const speech = app.get(SpeechAnalysisService);
    const long = await speech.analyze({ data: wav(10, 7), mime: 'audio/wav', locale: 'en-US', referenceText: null, maxMs: 4_000 });
    expect(long.truncated).toBe(true);
    expect(long.durationMs).toBeGreaterThanOrEqual(3_900);
    expect(long.durationMs).toBeLessThanOrEqual(4_100);
    const short = await speech.analyze({ data: wav(3, 8), mime: 'audio/wav', locale: 'en-US', referenceText: null, maxMs: 4_000 });
    expect(short.truncated).toBe(false);
    expect(short.durationMs).toBeLessThanOrEqual(3_100);
  });
});
