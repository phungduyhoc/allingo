import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { toeicSwLevel, toeicSwScaled } from '@allingo/scoring';
import { attemptDraftStateSchema, TOEIC_SPEAKING_FULL_01, TOEIC_WRITING_FULL_01 } from '@allingo/schemas';
import { CreditService } from '../../src/modules/billing/index.js';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const uniq = () => Math.random().toString(36).slice(2, 8);

/** WAV PCM 16 kHz mono – nhiễu nhỏ tất định theo `seed` (STT giả chọn transcript theo băm ghi âm) */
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
 * C7 – đề TOEIC Speaking/Writing đầy đủ (seed demo `toeic-speaking-full-01`, `toeic-writing-full-01`): mở attempt (chỉ Exam Mode,
 * quyền chấm, credit), đồng hồ theo bước + khoá bước (step_start, 409 section_locked), nộp → chấm từng câu (job inline, AI/Speech
 * mock) → điểm quy đổi 0–200 + mức năng lực, attempt graded; câu của đề không vào danh sách luyện lẻ, bài chấm không vào lịch sử.
 */
describe('C7 – đề TOEIC Speaking/Writing đầy đủ (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'allingo-c7-storage-'));
  const fastify = () => app.getHttpAdapter().getInstance();
  const rel = (url: string) => {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  };

  async function learner(opts: { features?: string[]; credits?: number }) {
    const c = client(app);
    expect((await c.call('POST', '/auth/register', { email: `c7-${uniq()}@example.com`, password: 'Hoc-vien#C7-qT7n', display_name: 'Learner C7', accept_terms: true })).status).toBe(201);
    // Đợt 1 (S180): ghi âm cần đồng ý xử lý giọng nói (phiên bản hiện hành)
    expect((await c.call('POST', '/me/consents', { type: 'voice_processing', granted: true, version: process.env.VOICE_CONSENT_VERSION ?? '2026-11' })).status).toBe(200);
    const userId = (await c.call('GET', '/me')).body.id as string;
    for (const featureCode of opts.features ?? []) await dbs.db.insert(schema.billingEntitlements).values({ userId, programCode: 'toeic', featureCode, source: 'promo', validFrom: new Date(Date.now() - 60_000), validTo: null });
    if (opts.credits !== undefined) {
      const credits = app.get(CreditService);
      const bal = await credits.balance(userId);
      const [a] = await dbs.db.select({ id: schema.iamUsers.id }).from(schema.iamUsers).where(eq(schema.iamUsers.email, 'admin@allingo.dev'));
      if (opts.credits !== bal) await dbs.db.transaction((tx) => credits.adjust(tx, userId, opts.credits! - bal, { actorId: a!.id, note: 'c7 test' }));
    }
    return { c, userId };
  }

  async function testSetId(c: ReturnType<typeof client>, code: string): Promise<{ id: string; skills: string[] }> {
    const r = await c.call('GET', '/programs/toeic/test-sets?limit=100');
    expect(r.status).toBe(200);
    const ts = (r.body.data as Array<{ id: string; code: string; skills?: string[] }>).find((t) => t.code === code);
    expect(ts, code).toBeTruthy();
    return { id: ts!.id, skills: ts!.skills ?? [] };
  }

  async function upload(c: ReturnType<typeof client>, body: Buffer, durationMs: number): Promise<string> {
    const r = await c.call('POST', '/uploads/presign', { kind: 'recording', mime_type: 'audio/wav', size_bytes: body.length, duration_ms: durationMs });
    expect(r.status).toBe(201);
    expect((await fastify().inject({ method: 'PUT', url: rel(r.body.upload_url as string), payload: body, headers: { 'content-type': 'audio/wav' } })).statusCode).toBe(200);
    return r.body.resource_id as string;
  }

  /** Đẩy mốc bắt đầu bước về quá khứ (mô phỏng hết giờ mà không chờ thật) */
  async function rewindStep(attemptId: string, key: string, secondsAgo: number) {
    const [row] = await dbs.db.select({ d: schema.learnAttempts.draftState }).from(schema.learnAttempts).where(eq(schema.learnAttempts.id, attemptId));
    const d = attemptDraftStateSchema.parse(row!.d);
    d.toeic_sw!.started_at[key] = new Date(Date.now() - secondsAgo * 1000).toISOString();
    await dbs.db.update(schema.learnAttempts).set({ draftState: d }).where(eq(schema.learnAttempts.id, attemptId));
  }

  /** Chờ hợp nhất điểm (job chấm inline chạy nền → sự kiện submission.graded → attempt graded) */
  async function waitGraded(c: ReturnType<typeof client>, id: string) {
    for (let i = 0; i < 150; i++) {
      const r = await c.call('GET', `/attempts/${id}/result`);
      expect(r.status).toBe(200);
      if (r.body.toeic_sw?.status === 'graded') return r;
      await new Promise((res) => setTimeout(res, 100));
    }
    throw new Error(`attempt ${id} not graded`);
  }

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    process.env.CATALOG_CACHE_TTL_SECONDS = '0';
    process.env.STORAGE_DRIVER = '';
    process.env.STORAGE_FS_DIR = storageDir;
    process.env.SPEECH_PROVIDER = 'mock';
    app = await bootTestApp();
    dbs = app.get(DbService);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    fs.rmSync(storageDir, { recursive: true, force: true });
  });

  it('Writing 8 câu: chỉ Exam Mode, quyền + credit, bước chỉ đi tiếp, chấm từng câu → 0–200 + mức năng lực', async () => {
    const free = await learner({});
    const ts = await testSetId(free.c, TOEIC_WRITING_FULL_01.code);
    expect(ts.skills).toEqual(['writing']);
    // Free: không có quyền chấm Writing → 403 (trước khi tiêu quota đề)
    expect((await free.c.call('POST', '/attempts', { program: 'toeic', test_set_id: ts.id, mode: 'exam' })).status).toBe(403);

    const poor = await learner({ features: ['grade_writing'], credits: 10 });
    const r402 = await poor.c.call('POST', '/attempts', { program: 'toeic', test_set_id: ts.id, mode: 'exam' });
    expect(r402.status).toBe(402);
    expect(r402.body.error.details).toMatchObject({ required: 40, balance: 10 });

    const { c, userId } = await learner({ features: ['grade_writing'], credits: 100 });
    const practice = await c.call('POST', '/attempts', { program: 'toeic', test_set_id: ts.id, mode: 'practice' });
    expect(practice.status).toBe(400);
    expect(practice.body.error.details.reason).toBe('exam_only');

    const a = await c.call('POST', '/attempts', { program: 'toeic', test_set_id: ts.id, mode: 'exam' });
    expect(a.status).toBe(201);
    const sw = a.body.sw_format;
    expect(sw).toMatchObject({ kind: 'toeic_sw', skill: 'writing', current_step: 0 });
    expect(sw.steps.map((s: { key: string; response_sec: number; question_ids: string[] }) => [s.key, s.response_sec, s.question_ids.length])).toEqual([
      ['w1_2_3_4_5', 480, 5],
      ['w6', 600, 1],
      ['w7', 600, 1],
      ['w8', 1800, 1],
    ]);
    expect(Date.parse(a.body.expires_at) - Date.parse(a.body.server_time)).toBeGreaterThanOrEqual(3600 * 1000 - 5000);
    // Mô tả tranh (cho AI chấm) không lộ trong nội dung câu
    const qs = a.body.questions as Array<{ question_id: string; content: Record<string, unknown>; media: unknown[] }>;
    expect(qs).toHaveLength(8);
    expect(qs.every((q) => q.content.image_description === undefined)).toBe(true);
    expect(qs[0]!.content.keywords).toEqual(['newspaper', 'while']);
    // Câu của đề đầy đủ không vào danh sách luyện lẻ
    const tasks = await c.call('GET', '/programs/toeic/writing-tasks?limit=50');
    const ids = new Set(qs.map((q) => q.question_id));
    expect((tasks.body.data as Array<{ question_id: string }>).some((t) => ids.has(t.question_id))).toBe(false);

    const id = a.body.id as string;
    const [q1, q2, q3, q4, q5, q6, , q8] = sw.steps.flatMap((s: { question_ids: string[] }) => s.question_ids) as string[];
    const essay = (question_id: string, text: string) => ({ question_id, answer: { type: 'essay', text } });
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [essay(q1!, 'A man is reading a newspaper while he sits on a bench.'), essay(q2!, 'The woman is using her laptop next to a cup of coffee.'), essay(q3!, 'People wait'), essay(q4!, 'The chef is stirring soup in a large pot.'), essay(q5!, 'A man is repairing his bike so that he can ride it.')] })).status).toBe(204);
    // Bước 4 (Q8) chưa tới lượt (bước 2–3 chưa bắt đầu) → 409
    const early = await c.call('PUT', `/attempts/${id}/answers`, { answers: [essay(q8!, ESSAY_Q8)] });
    expect(early.status).toBe(409);
    expect(early.body.error.details).toMatchObject({ reason: 'section_locked', step: 'w8' });

    // Sang bước Q6 → bước Q1–5 khoá (không quay lại)
    expect((await c.call('POST', `/attempts/${id}/events`, { type: 'step_start', meta: { step: 'w6' } })).status).toBe(202);
    const back = await c.call('PUT', `/attempts/${id}/answers`, { answers: [essay(q1!, 'Changed after moving on.')] });
    expect(back.status).toBe(409);
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [essay(q6!, 'Dear Marcus, I am available on July 18 and July 19 in the morning, and I can work all day on July 20. I would enjoy guiding visitors. Could you tell me whether volunteers receive a meal during the day? Best regards, Linh')] })).status).toBe(204);
    // Hết giờ bước Q6 (600 s + 20 s dung sai) → khoá
    await rewindStep(id, 'w6', 700);
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [essay(q6!, 'Too late')] })).status).toBe(409);
    const g = await c.call('GET', `/attempts/${id}`);
    expect(g.body.sw_format.steps.map((s: { locked: boolean }) => s.locked)).toEqual([true, true, false, false]);
    // Bỏ trống Q7; lần lưu đầu của bước kế tiếp mở bước đó (Q7 → Q8 cần step_start w7 trước)
    expect((await c.call('POST', `/attempts/${id}/events`, { type: 'step_start', meta: { step: 'w7' } })).status).toBe(202);
    expect((await c.call('POST', `/attempts/${id}/events`, { type: 'step_start', meta: { step: 'w8' } })).status).toBe(202);
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [essay(q8!, ESSAY_Q8)] })).status).toBe(204);

    const before = await app.get(CreditService).balance(userId);
    const res = await c.call('POST', `/attempts/${id}/submit`, {});
    expect(res.status).toBe(200);
    // Nộp xong: đang chấm (attempt submitted, điểm null) – kết quả theo dõi được qua GET /result
    expect(res.body.toeic_sw).toMatchObject({ skill: 'writing', total: 8 });
    if (res.body.toeic_sw.status === 'grading') expect(res.body.toeic_sw.scaled).toBeNull();
    const r = (await waitGraded(c, id)).body.toeic_sw;
    expect(r).toMatchObject({ status: 'graded', skill: 'writing', raw_max: 28, level_max: 9, estimated: true, total: 8 });
    const byNum = new Map((r.items as Array<{ number: number; status: string; score: number | null; error_code: string | null; submission_id: string | null }>).map((i) => [i.number, i]));
    expect(byNum.get(3)).toMatchObject({ status: 'failed', score: 0, error_code: 'text_too_short' });
    expect(byNum.get(7)).toMatchObject({ status: 'unanswered', score: 0, submission_id: null });
    for (const n of [1, 2, 4, 5, 6, 8]) expect(byNum.get(n)!.status, `Q${n}`).toBe('graded');
    expect(r.graded_count).toBe(6);
    expect(r.raw_score).toBe([...byNum.values()].reduce((t, i) => t + (i.score ?? 0), 0));
    expect(r.scaled).toBe(toeicSwScaled('writing', r.raw_score, 28));
    expect(r.level).toBe(toeicSwLevel('writing', r.scaled));
    // Credit trừ theo câu đã chấm bằng AI (5/câu × 6)
    expect(before - (await app.get(CreditService).balance(userId))).toBe(30);
    const [row] = await dbs.db.select({ status: schema.learnAttempts.status, scaled: schema.learnAttempts.scaledScore }).from(schema.learnAttempts).where(eq(schema.learnAttempts.id, id));
    expect(row).toEqual({ status: 'graded', scaled: null });
    const again = await c.call('GET', `/attempts/${id}/result`);
    expect(again.body.toeic_sw).toMatchObject({ status: 'graded', scaled: r.scaled, level: r.level });
    // Bài chấm từng câu xem được chi tiết, nhưng không vào lịch sử luyện lẻ
    const sub = byNum.get(8)!.submission_id!;
    const detail = await c.call('GET', `/submissions/${sub}`);
    expect(detail.status).toBe(200);
    expect(detail.body.status).toBe('graded');
    // D7: sau khi nộp đề – hướng dẫn của tác giả cho Q8; đang có đề Exam Mode khác chưa nộp → ẩn (§5.8)
    expect(detail.body.author_explanation?.vi?.length ?? 0).toBeGreaterThan(50);
    const next = await c.call('POST', '/attempts', { program: 'toeic', test_set_id: ts.id, mode: 'exam' });
    expect(next.status).toBe(201);
    const hidden = await c.call('GET', `/submissions/${sub}`);
    expect(hidden.body).toMatchObject({ status: 'graded', author_explanation: null, author_model_answer: null });
    expect((await c.call('GET', '/me/submissions?kind=writing')).body.data).toHaveLength(0);
    // Danh sách đề hiện điểm 0–200 của lần làm
    const list = await c.call('GET', '/programs/toeic/test-sets?limit=100');
    expect((list.body.data as Array<{ code: string; last_score: number | null }>).find((t) => t.code === TOEIC_WRITING_FULL_01.code)?.last_score).toBe(r.scaled);
  });

  it('Speaking 11 câu: đọc thông tin Q8, ghi âm của chính mình, hết giờ bước → khoá, câu bỏ trống 0 điểm', async () => {
    const { c, userId } = await learner({ features: ['grade_speaking'], credits: 100 });
    const other = await learner({ features: ['grade_speaking'], credits: 100 });
    const ts = await testSetId(c, TOEIC_SPEAKING_FULL_01.code);
    expect(ts.skills).toEqual(['speaking']);
    const a = await c.call('POST', '/attempts', { program: 'toeic', test_set_id: ts.id, mode: 'exam' });
    expect(a.status).toBe(201);
    const steps = a.body.sw_format.steps as Array<{ key: string; question_ids: string[]; read_sec: number; prep_sec: number; response_sec: number }>;
    expect(steps.map((s) => s.key)).toEqual(['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11']);
    expect(steps[7]).toMatchObject({ read_sec: 45, prep_sec: 3, response_sec: 15 });
    expect(steps[10]).toMatchObject({ prep_sec: 45, response_sec: 60 });
    const id = a.body.id as string;
    const spk = (question_id: string, recording_id: string) => ({ question_id, answer: { type: 'speaking', recording_id } });

    // Ghi âm của người khác → 404; ghi âm chưa tải lên → 400
    const foreign = await upload(other.c, wav(4, 71), 4000);
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [spk(steps[0]!.question_ids[0]!, foreign)] })).status).toBe(404);
    const pres = await c.call('POST', '/uploads/presign', { kind: 'recording', mime_type: 'audio/wav', size_bytes: 1000, duration_ms: 4000 });
    const notUp = await c.call('PUT', `/attempts/${id}/answers`, { answers: [spk(steps[0]!.question_ids[0]!, pres.body.resource_id)] });
    expect(notUp.status).toBe(400);
    expect(notUp.body.error.details.reason).toBe('recording_not_uploaded');

    const r1 = await upload(c, wav(6, 72), 6000);
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [spk(steps[0]!.question_ids[0]!, r1)] })).status).toBe(204);
    // Lần lưu đầu của bước kế tiếp mở bước đó (s2) – bước s1 khoá
    const r2 = await upload(c, wav(6, 73), 6000);
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [spk(steps[1]!.question_ids[0]!, r2)] })).status).toBe(204);
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [spk(steps[0]!.question_ids[0]!, r1)] })).status).toBe(409);
    // Q3: hết giờ (45 + 30 + 45 s dung sai) → khoá
    expect((await c.call('POST', `/attempts/${id}/events`, { type: 'step_start', meta: { step: 's3' } })).status).toBe(202);
    await rewindStep(id, 's3', 200);
    const r3 = await upload(c, wav(5, 74), 5000);
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [spk(steps[2]!.question_ids[0]!, r3)] })).status).toBe(409);
    // Đề Speaking: ảnh tranh có, mô tả tranh không lộ
    const q3 = (a.body.questions as Array<{ question_id: string; content: Record<string, unknown> }>).find((q) => q.question_id === steps[2]!.question_ids[0]);
    expect(q3!.content.image_description).toBeUndefined();
    expect(q3!.content.image_asset_id).toBeTruthy();

    const before = await app.get(CreditService).balance(userId);
    const res = await c.call('POST', `/attempts/${id}/submit`, {});
    expect(res.status).toBe(200);
    const r = (await waitGraded(c, id)).body.toeic_sw;
    expect(r).toMatchObject({ status: 'graded', skill: 'speaking', raw_max: 35, level_max: 8, total: 11, graded_count: 2 });
    const items = r.items as Array<{ number: number; status: string; score: number }>;
    expect(items.filter((i) => i.status === 'unanswered').map((i) => i.number)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(r.scaled).toBe(toeicSwScaled('speaking', r.raw_score, 35));
    expect(before - (await app.get(CreditService).balance(userId))).toBe(14);
    // Bài chấm gắn attempt_id; ghi âm dùng trong đề không nộp lại cho bài luyện lẻ được
    const subs = await dbs.db.select({ attemptId: schema.learnSubmissions.attemptId, recordingId: schema.learnSubmissions.recordingId }).from(schema.learnSubmissions).where(and(eq(schema.learnSubmissions.userId, userId), inArray(schema.learnSubmissions.recordingId, [r1, r2])));
    expect(subs.map((s) => s.attemptId)).toEqual([id, id]);
    expect((await c.call('POST', `/attempts/${id}/submit`, {})).body.toeic_sw.status).toBe('graded');
  });
});
