import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { eq, inArray } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { ieltsWritingTestBand } from '@allingo/scoring';
import { IELTS_FULL_01_CODE, keyAnswerOf, questionContentSchema, type QuestionContent } from '@allingo/schemas';
import { CreditService } from '../../src/modules/billing/index.js';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const uniq = () => Math.random().toString(36).slice(2, 8);

/** WAV PCM 16 kHz mono – nhiễu nhỏ tất định theo `seed` */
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

const sentence = (i: number) => `In point ${i}, the figures for the three museums show a clear change between the first and the last year of the period, which suggests that visitor numbers recovered strongly.`;
const TASK1 = Array.from({ length: 6 }, (_, i) => sentence(i + 1)).join(' ');
const TASK2 = Array.from({ length: 10 }, (_, i) => `Argument ${i + 1}: cities need both homes and green spaces, because people who live in crowded areas benefit from parks for their health, while young families also need affordable housing near their jobs.`).join(' ');

type PublicQ = { question_id: string; question_version_id: string; section_code: string; number_start?: number; content: Record<string, unknown> };
type Step = { key: string; skill?: string; question_ids: string[]; prep_sec: number; response_sec: number; started_at: string | null; locked: boolean };

/**
 * Đợt 2 – đề IELTS đầy đủ 4 kỹ năng (seed demo `ielts-full-01`): mở attempt (chỉ Exam Mode, quyền chấm W/S, credit), Listening →
 * Reading theo đồng hồ kỹ năng, kết thúc Reading (step_start bước đầu) → Writing (một bước Task 1 + 2) → Speaking Part 1–3; nộp:
 * L/R chấm ngay, W/S chấm từng Task/Part (job inline, AI/Speech mock) → band 4 kỹ năng + overall = scaled_score.
 */
describe('Đợt 2 – đề IELTS đầy đủ 4 kỹ năng (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'allingo-d2-storage-'));
  const fastify = () => app.getHttpAdapter().getInstance();
  const rel = (url: string) => {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  };

  async function learner(opts: { features?: string[]; credits?: number }) {
    const c = client(app);
    expect((await c.call('POST', '/auth/register', { email: `d2-${uniq()}@example.com`, password: 'Hoc-vien#D2-qT7n', display_name: 'Learner D2', accept_terms: true })).status).toBe(201);
    expect((await c.call('POST', '/me/consents', { type: 'voice_processing', granted: true, version: process.env.VOICE_CONSENT_VERSION ?? '2026-11' })).status).toBe(200);
    const userId = (await c.call('GET', '/me')).body.id as string;
    for (const featureCode of opts.features ?? []) await dbs.db.insert(schema.billingEntitlements).values({ userId, programCode: 'ielts', featureCode, source: 'promo', validFrom: new Date(Date.now() - 60_000), validTo: null });
    if (opts.credits !== undefined) {
      const credits = app.get(CreditService);
      const bal = await credits.balance(userId);
      const [a] = await dbs.db.select({ id: schema.iamUsers.id }).from(schema.iamUsers).where(eq(schema.iamUsers.email, 'admin@allingo.dev'));
      if (opts.credits !== bal) await dbs.db.transaction((tx) => credits.adjust(tx, userId, opts.credits! - bal, { actorId: a!.id, note: 'd2 test' }));
    }
    return { c, userId };
  }

  async function testSetId(c: ReturnType<typeof client>): Promise<string> {
    const r = await c.call('GET', '/programs/ielts/test-sets?limit=100');
    expect(r.status).toBe(200);
    const ts = (r.body.data as Array<{ id: string; code: string }>).find((t) => t.code === IELTS_FULL_01_CODE);
    expect(ts, IELTS_FULL_01_CODE).toBeTruthy();
    return ts!.id;
  }

  async function upload(c: ReturnType<typeof client>, body: Buffer, durationMs: number): Promise<string> {
    const r = await c.call('POST', '/uploads/presign', { kind: 'recording', mime_type: 'audio/wav', size_bytes: body.length, duration_ms: durationMs });
    expect(r.status).toBe(201);
    expect((await fastify().inject({ method: 'PUT', url: rel(r.body.upload_url as string), payload: body, headers: { 'content-type': 'audio/wav' } })).statusCode).toBe(200);
    return r.body.resource_id as string;
  }

  async function contentsOf(qs: PublicQ[]): Promise<Map<string, QuestionContent>> {
    const rows = await dbs.db.select({ id: schema.catalogQuestionVersions.id, content: schema.catalogQuestionVersions.content }).from(schema.catalogQuestionVersions).where(inArray(schema.catalogQuestionVersions.id, qs.map((q) => q.question_version_id)));
    const byVersion = new Map(rows.map((r) => [r.id, questionContentSchema.parse(r.content)]));
    return new Map(qs.map((q) => [q.question_id, byVersion.get(q.question_version_id)!]));
  }

  async function waitGraded(c: ReturnType<typeof client>, id: string) {
    for (let i = 0; i < 200; i++) {
      const r = await c.call('GET', `/attempts/${id}/result`);
      expect(r.status).toBe(200);
      if (r.body.ielts_ws?.status === 'graded') return r;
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

  it('mở đề: Free 403, thiếu credit 402, practice 400; Exam Mode → L/R theo kỹ năng + W/S theo bước, đánh số L/R riêng 1–40', async () => {
    const free = await learner({});
    const id = await testSetId(free.c);
    expect((await free.c.call('POST', '/attempts', { program: 'ielts', test_set_id: id, mode: 'exam' })).status).toBe(403);
    const poor = await learner({ features: ['grade_writing', 'grade_speaking'], credits: 5 });
    const r402 = await poor.c.call('POST', '/attempts', { program: 'ielts', test_set_id: id, mode: 'exam' });
    expect(r402.status).toBe(402);
    expect(r402.body.error.details.required).toBeGreaterThan(5);
    const { c } = await learner({ features: ['grade_writing', 'grade_speaking'], credits: 2000 });
    const practice = await c.call('POST', '/attempts', { program: 'ielts', test_set_id: id, mode: 'practice' });
    expect(practice.status).toBe(400);
    expect(practice.body.error.details.reason).toBe('exam_only');

    const a = await c.call('POST', '/attempts', { program: 'ielts', test_set_id: id, mode: 'exam' });
    expect(a.status).toBe(201);
    expect(a.body.exam_format).toMatchObject({ kind: 'ielts_cbt', module: 'academic' });
    const sw = a.body.sw_format;
    expect(sw).toMatchObject({ kind: 'ielts_ws', after_skills: true, skill: 'writing', current_step: 0 });
    expect((sw.steps as Step[]).map((s) => [s.key, s.skill, s.question_ids.length, s.prep_sec, s.response_sec, s.started_at])).toEqual([
      ['w', 'writing', 2, 0, 3600, null],
      ['s1', 'speaking', 1, 0, 120, null],
      ['s2', 'speaking', 1, 60, 120, null],
      ['s3', 'speaking', 1, 0, 180, null],
    ]);
    // L/R có hạn theo kỹ năng; W/S không chạy đồng hồ kỹ năng
    const sections = a.body.sections as Array<{ section_code: string; ends_at?: string | null; locked: boolean }>;
    expect(sections.find((s) => s.section_code === 'reading_p1')?.ends_at).toBeTruthy();
    expect(sections.find((s) => s.section_code === 'writing_task1')?.ends_at).toBeNull();
    // Hạn chung ≥ L + R + W 60′ + S
    expect(Date.parse(a.body.expires_at) - Date.parse(a.body.server_time)).toBeGreaterThan((60 + 60 + 7) * 60_000);
    const qs = a.body.questions as PublicQ[];
    const firstOf = (prefix: string) => qs.find((q) => q.section_code.startsWith(prefix))!;
    expect(firstOf('listening').number_start).toBe(1);
    expect(firstOf('reading').number_start).toBe(1);
    expect(qs.every((q) => q.content.image_description === undefined)).toBe(true);
    // Câu W/S của đề full không vào luyện lẻ
    const ws = new Set((sw.steps as Step[]).flatMap((s) => s.question_ids));
    const tasks = await c.call('GET', '/programs/ielts/writing-tasks?limit=50');
    expect((tasks.body.data as Array<{ question_id: string }>).some((t) => ws.has(t.question_id))).toBe(false);
  });

  it('L → R → kết thúc Reading → Writing (L/R khoá) → Speaking; nộp → L/R chấm ngay, W/S chấm từng Task/Part → band 4 kỹ năng', async () => {
    const { c, userId } = await learner({ features: ['grade_writing', 'grade_speaking'], credits: 2000 });
    const a = await c.call('POST', '/attempts', { program: 'ielts', test_set_id: await testSetId(c), mode: 'exam' });
    expect(a.status).toBe(201);
    const id = a.body.id as string;
    const qs = a.body.questions as PublicQ[];
    const contents = await contentsOf(qs);
    const steps = a.body.sw_format.steps as Step[];
    const lQs = qs.filter((q) => q.section_code.startsWith('listening'));
    const rQs = qs.filter((q) => q.section_code.startsWith('reading'));
    const ans = (q: PublicQ) => ({ question_id: q.question_id, answer: keyAnswerOf(contents.get(q.question_id)!)! });

    // Listening: trả lời đúng mọi câu; sang Reading (part_switch) → Listening khoá
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: lQs.map(ans) })).status).toBe(204);
    expect((await c.call('POST', `/attempts/${id}/events`, { type: 'part_switch', meta: { section_code: 'reading_p1' } })).status).toBe(202);
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: rQs.slice(0, 6).map(ans) })).status).toBe(204);
    // Kết thúc Reading sớm → bắt đầu Writing; Reading khoá (409 section_locked)
    expect((await c.call('POST', `/attempts/${id}/events`, { type: 'step_start', meta: { step: 'w' } })).status).toBe(202);
    const lateR = await c.call('PUT', `/attempts/${id}/answers`, { answers: [ans(rQs[7]!)] });
    expect(lateR.status).toBe(409);
    expect(lateR.body.error.details.reason).toBe('section_locked');
    const g = await c.call('GET', `/attempts/${id}`);
    expect((g.body.sections as Array<{ section_code: string; locked: boolean }>).filter((s) => /^(listening|reading)/.test(s.section_code)).every((s) => s.locked)).toBe(true);
    expect(g.body.sw_format.steps[0].started_at).toBeTruthy();

    const [t1, t2] = steps[0]!.question_ids;
    const essay = (question_id: string, text: string) => ({ question_id, answer: { type: 'essay', text } });
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [essay(t1!, TASK1), essay(t2!, TASK2)] })).status).toBe(204);
    // Speaking Part 1: lần lưu đầu mở bước s1 → Writing khoá
    const spk = (question_id: string, recording_id: string) => ({ question_id, answer: { type: 'speaking', recording_id } });
    const r1 = await upload(c, wav(8, 201), 8000);
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [spk(steps[1]!.question_ids[0]!, r1)] })).status).toBe(204);
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [essay(t2!, 'changed')] })).status).toBe(409);
    expect((await c.call('POST', `/attempts/${id}/events`, { type: 'step_start', meta: { step: 's2' } })).status).toBe(202);
    const r2 = await upload(c, wav(10, 202), 10_000);
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [spk(steps[2]!.question_ids[0]!, r2)] })).status).toBe(204);
    // Part 3 bỏ trống

    const before = await app.get(CreditService).balance(userId);
    const res = await c.call('POST', `/attempts/${id}/submit`, {});
    expect(res.status).toBe(200);
    // L/R chấm ngay khi nộp
    expect(res.body.ielts_ws.bands).toMatchObject({ listening: 9 });
    expect(res.body.ielts_ws.bands.reading).not.toBeNull();
    const r = (await waitGraded(c, id)).body;
    const w = r.ielts_ws;
    expect(w).toMatchObject({ status: 'graded', estimated: true, total: 5 });
    const bySection = new Map((w.items as Array<{ section_code: string; status: string; score: number | null }>).map((i) => [i.section_code, i]));
    expect(bySection.get('writing_task1')!.status).toBe('graded');
    expect(bySection.get('writing_task2')!.status).toBe('graded');
    expect(bySection.get('speaking_part1')!.status).toBe('graded');
    expect(bySection.get('speaking_part3')).toMatchObject({ status: 'unanswered', score: 0 });
    expect(w.writing.band).toBe(ieltsWritingTestBand(w.writing.task1, w.writing.task2));
    expect(w.speaking.criteria).toBeTruthy();
    expect(w.bands.writing).toBe(w.writing.band);
    expect(w.bands.speaking).toBe(w.speaking.band);
    expect(w.overall).not.toBeNull();
    expect(r.scaled_score).toBe(w.overall);
    expect(Object.keys(r.by_skill).sort()).toEqual(['listening', 'reading', 'speaking', 'writing']);
    // Credit trừ theo Task/Part đã chấm AI (bỏ trống không tốn credit)
    expect(before - (await app.get(CreditService).balance(userId))).toBeGreaterThan(0);
    const [row] = await dbs.db.select({ status: schema.learnAttempts.status, scaled: schema.learnAttempts.scaledScore }).from(schema.learnAttempts).where(eq(schema.learnAttempts.id, id));
    expect(row!.status).toBe('graded');
    expect(Number(row!.scaled)).toBe(w.overall);
    // Xem lại: chỉ câu Listening/Reading (W/S có trang bài chấm riêng)
    const review = await c.call('GET', `/attempts/${id}/review`);
    expect(review.status).toBe(200);
    expect((review.body.items as Array<{ question: { section_code: string } }>).every((i) => /^(listening|reading)/.test(i.question.section_code))).toBe(true);
    // Nộp lại idempotent
    expect((await c.call('POST', `/attempts/${id}/submit`, {})).body.ielts_ws.status).toBe('graded');
  });

  it('hết giờ Reading mà chưa chuyển → Writing tự bắt đầu ở mốc hết giờ (không cộng thêm thời gian), L/R khoá', async () => {
    const { c } = await learner({ features: ['grade_writing', 'grade_speaking'], credits: 2000 });
    const a = await c.call('POST', '/attempts', { program: 'ielts', test_set_id: await testSetId(c), mode: 'exam' });
    const id = a.body.id as string;
    // Mô phỏng: Reading bắt đầu 3.700 s trước (60′ + 100 s) – hết giờ Reading 100 s trước
    const [row] = await dbs.db.select({ d: schema.learnAttempts.draftState }).from(schema.learnAttempts).where(eq(schema.learnAttempts.id, id));
    const draft = row!.d as Record<string, unknown> & { skill_started_at?: Record<string, string> };
    const readingStart = Date.now() - 3700 * 1000;
    await dbs.db.update(schema.learnAttempts).set({ draftState: { ...draft, skill_started_at: { ...(draft.skill_started_at ?? {}), reading: new Date(readingStart).toISOString() } } as never }).where(eq(schema.learnAttempts.id, id));
    const g = await c.call('GET', `/attempts/${id}`);
    const w = g.body.sw_format.steps[0];
    expect(Math.abs(Date.parse(w.started_at) - (readingStart + 3600 * 1000))).toBeLessThan(2000);
    expect(w.locked).toBe(false);
    const qs = g.body.questions as PublicQ[];
    const rq = qs.find((q) => q.section_code === 'reading_p2')!;
    const contents = await contentsOf([rq]);
    const late = await c.call('PUT', `/attempts/${id}/answers`, { answers: [{ question_id: rq.question_id, answer: keyAnswerOf(contents.get(rq.question_id)!)! }] });
    expect(late.status).toBe(409);
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [{ question_id: w.question_ids[0], answer: { type: 'essay', text: TASK1 } }] })).status).toBe(204);
    // step_start bước đầu sau khi đã quá hạn Reading → giữ mốc hết giờ (không cộng thêm thời gian)
    expect((await c.call('POST', `/attempts/${id}/events`, { type: 'step_start', meta: { step: 'w' } })).status).toBe(202);
    const g2 = await c.call('GET', `/attempts/${id}`);
    expect(Math.abs(Date.parse(g2.body.sw_format.steps[0].started_at) - (readingStart + 3600 * 1000))).toBeLessThan(2000);
  });
});
