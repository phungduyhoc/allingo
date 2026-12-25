import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { hskkScaled } from '@allingo/scoring';
import { HSK3_FULL_01, HSKK_BEGINNER_01, HSKK_INTERMEDIATE_01, HSKK_PRACTICE, attemptDraftStateSchema } from '@allingo/schemas';
import { MockProvider, ModelRouter } from '../../src/modules/ai-gateway/index.js';
import { CreditService, FeatureFlagService } from '../../src/modules/billing/index.js';
import { SubmissionsService } from '../../src/modules/grading/index.js';
import { SPEECH_PROVIDER, type SpeechProvider } from '../../src/modules/speech/index.js';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const PASSWORD = 'Allingo@2026';
const CJK_FLAG = 'ff.grading.speaking_cjk';
const HSK_FLAG = 'ff.catalog.program.hsk';
const uniq = () => Math.random().toString(36).slice(2, 8);

/** WAV PCM 16 kHz mono `seconds` giây – nhiễu nhỏ tất định theo `seed` (STT giả chọn transcript theo băm ghi âm) */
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

interface Step {
  key: string;
  section_code: string;
  question_ids: string[];
  numbers: number[];
  listen_sec: number;
  prep_sec: number;
  response_sec: number;
}
interface SwItem {
  number: number;
  section_code: string;
  task_type: string;
  max_score: number;
  score: number | null;
  status: 'pending' | 'graded' | 'failed' | 'unanswered';
  error_code: string | null;
  submission_id: string | null;
}

/**
 * D8 – Giai đoạn 5a (integration, Postgres/Redis thật, storage fs, ffmpeg, AI/Speech mock): đề HSKK Sơ cấp / Trung cấp đầy đủ
 * theo bước (`sw_format.kind = hskk`) – chỉ Exam Mode, quyền + credit, khoá bước, câu nghe không lộ trước khi nộp, audio chỉ trong
 * cửa sổ nghe; nộp → chấm từng câu (grade_speaking_hskk) → 0–100 + đạt/chưa đạt + điểm phần; chấm lại; /me/stats; ngân hàng luyện;
 * Exam Mode chặn gia sư; đề HSK 3 không đổi.
 */
describe('D8 – HSKK Sơ cấp / Trung cấp (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  let admin: ReturnType<typeof client>;
  const flagsBefore = new Map<string, { enabled: boolean; rules: unknown } | null>();
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'allingo-d8-hskk-storage-'));
  const fastify = () => app.getHttpAdapter().getInstance();
  const rel = (url: string) => {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  };

  async function learner(opts: { credits?: number; features?: string[] } = {}) {
    const c = client(app);
    expect((await c.call('POST', '/auth/register', { email: `d8k-${uniq()}@example.com`, password: 'Hoc-vien#D8k-pR3x', display_name: 'Learner HSKK', accept_terms: true })).status).toBe(201);
    expect((await c.call('POST', '/me/consents', { type: 'voice_processing', granted: true, version: process.env.VOICE_CONSENT_VERSION ?? '2026-11' })).status).toBe(200);
    const userId = (await c.call('GET', '/me')).body.id as string;
    for (const featureCode of opts.features ?? ['grade_speaking']) await dbs.db.insert(schema.billingEntitlements).values({ userId, programCode: 'hsk', featureCode, source: 'promo', validFrom: new Date(Date.now() - 60_000), validTo: null });
    if (opts.credits !== undefined) {
      const credits = app.get(CreditService);
      const bal = await credits.balance(userId);
      const [a] = await dbs.db.select({ id: schema.iamUsers.id }).from(schema.iamUsers).where(eq(schema.iamUsers.email, 'admin@allingo.dev'));
      if (opts.credits !== bal) await dbs.db.transaction((tx) => credits.adjust(tx, userId, opts.credits! - bal, { actorId: a!.id, note: 'd8 hskk test' }));
    }
    return { c, userId };
  }

  async function upload(c: ReturnType<typeof client>, seconds: number, seed: number): Promise<string> {
    const body = wav(seconds, seed);
    const r = await c.call('POST', '/uploads/presign', { kind: 'recording', mime_type: 'audio/wav', size_bytes: body.length, duration_ms: seconds * 1000 });
    expect(r.status).toBe(201);
    expect((await fastify().inject({ method: 'PUT', url: rel(r.body.upload_url as string), payload: body, headers: { 'content-type': 'audio/wav' } })).statusCode).toBe(200);
    return r.body.resource_id as string;
  }

  async function testSet(c: ReturnType<typeof client>, code: string): Promise<{ id: string; skills: string[]; last_score: number | null }> {
    const r = await c.call('GET', '/programs/hsk/test-sets?limit=100');
    expect(r.status).toBe(200);
    const ts = (r.body.data as Array<{ id: string; code: string; skills?: string[]; last_score?: number | null }>).find((t) => t.code === code);
    expect(ts, code).toBeTruthy();
    return { id: ts!.id, skills: ts!.skills ?? [], last_score: ts!.last_score ?? null };
  }

  async function waitGraded(c: ReturnType<typeof client>, id: string) {
    for (let i = 0; i < 200; i++) {
      const r = await c.call('GET', `/attempts/${id}/result`);
      expect(r.status).toBe(200);
      if (r.body.toeic_sw?.status === 'graded') return r.body;
      await new Promise((res) => setTimeout(res, 100));
    }
    throw new Error(`attempt ${id} not graded`);
  }

  /** Mở lần lượt các bước tới `key` (step_start chỉ mở bước kế tiếp của bước đang làm) */
  async function stepTo(c: ReturnType<typeof client>, id: string, steps: Step[], key: string) {
    const target = steps.findIndex((s) => s.key === key);
    for (let i = 1; i <= target; i++) expect((await c.call('POST', `/attempts/${id}/events`, { type: 'step_start', meta: { step: steps[i]!.key } })).status).toBe(202);
  }

  const answer = (question_id: string, recording_id: string) => ({ question_id, answer: { type: 'speaking', recording_id } });

  async function setFlag(key: string, enabled: boolean) {
    expect((await admin.call('PUT', `/admin/flags/${key}`, { enabled, rules: {} })).status).toBe(200);
  }

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    process.env.CATALOG_CACHE_TTL_SECONDS = '0';
    process.env.STORAGE_DRIVER = '';
    process.env.STORAGE_FS_DIR = storageDir;
    process.env.SPEECH_PROVIDER = 'mock';
    app = await bootTestApp();
    dbs = app.get(DbService);
    admin = client(app);
    expect((await admin.call('POST', '/auth/login', { email: 'admin@allingo.dev', password: PASSWORD })).status).toBe(200);
    for (const key of [HSK_FLAG, CJK_FLAG]) {
      const f = await admin.call('GET', `/admin/flags/${key}`);
      flagsBefore.set(key, f.status === 200 ? { enabled: !!f.body.enabled, rules: f.body.rules ?? {} } : null);
    }
    await setFlag(HSK_FLAG, true);
  }, 180_000);

  afterAll(async () => {
    for (const [key, before] of flagsBefore) {
      if (before) await admin.call('PUT', `/admin/flags/${key}`, before);
      else {
        await dbs.db.delete(schema.billingFeatureFlags).where(eq(schema.billingFeatureFlags.key, key));
        await app.get(FeatureFlagService).invalidate(key);
      }
    }
    await app?.close();
    fs.rmSync(storageDir, { recursive: true, force: true });
  });

  it('GET /programs: HSK + speaking (step_skills), thang 0–300 không đổi; TOEIC/IELTS step_skills giữ hành vi exam-only', async () => {
    const { c } = await learner();
    const programs = new Map((await c.call('GET', '/programs')).body.map((p: { code: string }) => [p.code, p]) as Array<[string, { skills: string[]; step_skills: string[]; score_scale: { max: number; levels: string[] } }]>);
    expect(programs.get('hsk')).toMatchObject({ skills: ['listening', 'reading', 'writing', 'speaking'], step_skills: ['speaking'], score_scale: { max: 300, levels: ['1', '2', '3', '4', '5', '6', '7-9'] } });
    expect(programs.get('toeic')!.step_skills).toEqual(['speaking', 'writing']);
    expect(programs.get('ielts')!.step_skills).toEqual(['writing', 'speaking']);
    expect(programs.get('jlpt')!.step_skills).toEqual([]);
    // Đề HSKK seed: 2 đề full theo cấp hskk_*, chỉ Speaking
    const b = await testSet(c, HSKK_BEGINNER_01.code);
    expect(b.skills).toEqual(['speaking']);
    const [row] = await dbs.db.select({ level: schema.catalogTestSets.level, kind: schema.catalogTestSets.kind, program: schema.catalogTestSets.programCode }).from(schema.catalogTestSets).where(eq(schema.catalogTestSets.code, HSKK_INTERMEDIATE_01.code));
    expect(row).toEqual({ level: 'hskk_intermediate', kind: 'full', program: 'hsk' });
  });

  it('mở đề HSKK: ngoài Exam Mode → 400 exam_only; không quyền → 403; thiếu credit → 402; cờ CJK tắt → 503', async () => {
    const free = await learner({ features: [] });
    const ts = await testSet(free.c, HSKK_BEGINNER_01.code);
    expect((await free.c.call('POST', '/attempts', { program: 'hsk', test_set_id: ts.id, mode: 'exam' })).status).toBe(403);
    const poor = await learner({ credits: 10 });
    const practice = await poor.c.call('POST', '/attempts', { program: 'hsk', test_set_id: ts.id, mode: 'practice' });
    expect(practice.status).toBe(400);
    expect(practice.body.error.details.reason).toBe('exam_only');
    const r402 = await poor.c.call('POST', '/attempts', { program: 'hsk', test_set_id: ts.id, mode: 'exam' });
    expect(r402.status).toBe(402);
    // 15 × 2 + 10 × 2 + 2 × 7
    expect(r402.body.error.details).toMatchObject({ required: 64, balance: 10 });
    const rich = await learner({ credits: 100 });
    await setFlag(CJK_FLAG, false);
    try {
      const off = await rich.c.call('POST', '/attempts', { program: 'hsk', test_set_id: ts.id, mode: 'exam' });
      expect(off.status).toBe(503);
      expect(off.body.error.details).toMatchObject({ flag: CJK_FLAG });
    } finally {
      await setFlag(CJK_FLAG, true);
    }
    // Không attempt nào được tạo
    expect(await dbs.db.select().from(schema.learnAttempts).where(inArray(schema.learnAttempts.userId, [free.userId, poor.userId, rich.userId]))).toHaveLength(0);
  });

  it('Sơ cấp: 27 bước nghe → nói, câu nghe bí mật, audio chỉ trong cửa sổ nghe, khoá bước, Exam Mode chặn gia sư; nộp → 0–100 + phần + đạt', async () => {
    const { c, userId } = await learner({ credits: 200 });
    const ts = await testSet(c, HSKK_BEGINNER_01.code);
    const a = await c.call('POST', '/attempts', { program: 'hsk', test_set_id: ts.id, mode: 'exam' });
    expect(a.status).toBe(201);
    const id = a.body.id as string;
    const sw = a.body.sw_format;
    expect(sw).toMatchObject({ kind: 'hskk', skill: 'speaking', current_step: 0, grace_sec: 30 });
    const steps = sw.steps as Step[];
    expect(steps.map((s) => s.key)).toEqual(Array.from({ length: 27 }, (_, i) => `s${i + 1}`));
    expect(steps[0]).toMatchObject({ section_code: 'hskk_repeat', prep_sec: 0, response_sec: 10 });
    expect(steps[0]!.listen_sec).toBeGreaterThan(0);
    expect(steps[15]).toMatchObject({ section_code: 'hskk_listen_answer', prep_sec: 0, response_sec: 12 });
    expect(steps[26]).toMatchObject({ section_code: 'hskk_answer_question', listen_sec: 0, prep_sec: 90, response_sec: 90 });
    // Câu nghe, pinyin, bài mẫu không lộ khi đang làm bài (cả danh sách bước – listen_assets chỉ ở draft)
    const body = JSON.stringify(a.body);
    for (const secret of ['listen_text', 'listen_pinyin', 'model_answer', 'answer_key', 'listen_assets']) expect(body).not.toContain(secret);
    for (const src of HSKK_BEGINNER_01.items.filter((s) => s.listen_text)) expect(body).not.toContain(src.listen_text!);
    const qs = a.body.questions as Array<{ question_id: string; content: { questions?: string[]; questions_pinyin?: string[]; media?: { audio_asset_id?: string; listen_policy?: string } }; media: Array<{ id: string }> }>;
    const byQ = new Map(qs.map((q) => [q.question_id, q]));
    const q26 = byQ.get(steps[25]!.question_ids[0]!)!;
    expect(q26.content.questions).toEqual([HSKK_BEGINNER_01.items[25]!.question_text]);
    expect(q26.content.questions_pinyin).toEqual([HSKK_BEGINNER_01.items[25]!.question_pinyin]);
    expect(byQ.get(steps[0]!.question_ids[0]!)!.content.media?.listen_policy).toBe('once');

    // Audio câu nghe: (asset đã sinh) chỉ bước đang trong cửa sổ nghe có URL; bước chưa tới → không
    const asset1 = byQ.get(steps[0]!.question_ids[0]!)!.content.media!.audio_asset_id!;
    const asset2 = byQ.get(steps[1]!.question_ids[0]!)!.content.media!.audio_asset_id!;
    const before = await dbs.db.select({ id: schema.catalogMediaAssets.id, status: schema.catalogMediaAssets.status, storageKey: schema.catalogMediaAssets.storageKey, durationMs: schema.catalogMediaAssets.durationMs }).from(schema.catalogMediaAssets).where(inArray(schema.catalogMediaAssets.id, [asset1, asset2]));
    await dbs.db.update(schema.catalogMediaAssets).set({ status: 'ready', storageKey: 'seed/d8-hskk.mp3', durationMs: 3000 }).where(inArray(schema.catalogMediaAssets.id, [asset1, asset2]));
    try {
      const g = await c.call('GET', `/attempts/${id}`);
      const media = new Map((g.body.questions as typeof qs).map((q) => [q.question_id, q.media.map((m) => m.id)]));
      expect(media.get(steps[0]!.question_ids[0]!)).toContain(asset1);
      expect(media.get(steps[1]!.question_ids[0]!)).not.toContain(asset2);
      const m = await c.call('GET', `/attempts/${id}/media`);
      const ids = (m.body.data as Array<{ id: string }>).map((x) => x.id);
      expect(ids).toContain(asset1);
      expect(ids).not.toContain(asset2);
      // Hết cửa sổ nghe của bước 1 (đẩy mốc bắt đầu về quá khứ) → không cấp lại URL
      const [row] = await dbs.db.select({ d: schema.learnAttempts.draftState }).from(schema.learnAttempts).where(eq(schema.learnAttempts.id, id));
      const d = attemptDraftStateSchema.parse(row!.d);
      const startedAt = new Date(Date.now() - 20_000);
      await dbs.db.update(schema.learnAttempts).set({ startedAt }).where(eq(schema.learnAttempts.id, id));
      const late = await c.call('GET', `/attempts/${id}/media`);
      expect((late.body.data as Array<{ id: string }>).map((x) => x.id)).not.toContain(asset1);
      expect(d.toeic_sw?.listen_assets?.s1).toEqual([asset1]);
    } finally {
      for (const b of before) await dbs.db.update(schema.catalogMediaAssets).set({ status: b.status, storageKey: b.storageKey, durationMs: b.durationMs }).where(eq(schema.catalogMediaAssets.id, b.id));
      await dbs.db.update(schema.learnAttempts).set({ startedAt: new Date() }).where(eq(schema.learnAttempts.id, id));
    }

    // Exam Mode (§5.8): gia sư + nộp luyện lẻ bị khoá trong khi làm đề HSKK
    const tutor = await c.call('GET', '/ai/threads');
    expect(tutor.status).toBe(403);
    expect(tutor.body.error.code).toBe('exam_mode_locked');
    const bank = (await c.call('GET', '/programs/hsk/speaking-tasks?task_type=hskk_b_repeat')).body.data as Array<{ question_version_id: string }>;
    const lockedSub = await c.call('POST', '/submissions', { program: 'hsk', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: bank[0]!.question_version_id, recording_id: await upload(c, 4, 90) });
    expect(lockedSub.status).toBe(403);
    expect(lockedSub.body.error.code).toBe('exam_mode_locked');

    // Trả lời: s1, s2 (nhắc lại) – bước kế tiếp mở khi lưu, bước trước khoá; s3 chưa tới → 409
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [answer(steps[0]!.question_ids[0]!, await upload(c, 4, 91))] })).status).toBe(204);
    const early = await c.call('PUT', `/attempts/${id}/answers`, { answers: [answer(steps[2]!.question_ids[0]!, await upload(c, 4, 92))] });
    expect(early.status).toBe(409);
    expect(early.body.error.details).toMatchObject({ reason: 'section_locked', step: 's3' });
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [answer(steps[1]!.question_ids[0]!, await upload(c, 4, 93))] })).status).toBe(204);
    const back = await c.call('PUT', `/attempts/${id}/answers`, { answers: [answer(steps[0]!.question_ids[0]!, await upload(c, 4, 94))] });
    expect(back.status).toBe(409);
    // s16 (nghe trả lời) và s26 (trả lời câu hỏi)
    await stepTo(c, id, steps, 's16');
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [answer(steps[15]!.question_ids[0]!, await upload(c, 5, 95))] })).status).toBe(204);
    await stepTo(c, id, steps, 's26');
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [answer(steps[25]!.question_ids[0]!, await upload(c, 30, 96))] })).status).toBe(204);

    const credits = app.get(CreditService);
    const balance = await credits.balance(userId);
    const res = await c.call('POST', `/attempts/${id}/submit`, {});
    expect(res.status).toBe(200);
    expect(res.body.toeic_sw).toMatchObject({ kind: 'hskk', skill: 'speaking', total: 27, scale_max: 100, pass_mark: 60 });
    const r = (await waitGraded(c, id)).toeic_sw;
    expect(r).toMatchObject({ status: 'graded', kind: 'hskk', scale_max: 100, pass_mark: 60, level: null, level_code: 'hskk_beginner', estimated: true, total: 27, graded_count: 4, raw_max: 15 * 4 + 10 * 4 + 2 * 10 });
    const items = r.items as SwItem[];
    expect(items.filter((i) => i.status === 'graded').map((i) => i.number)).toEqual([1, 2, 16, 26]);
    expect(items.filter((i) => i.status === 'unanswered')).toHaveLength(23);
    const expected = hskkScaled('hskk_beginner', items.map((i) => ({ section_code: i.section_code, score: i.score, max_score: i.max_score, status: i.status })));
    expect(r.scaled).toBe(expected.total);
    expect(r.passed).toBe(expected.passed);
    expect(r.passed).toBe(false);
    expect((r.parts as Array<{ section_code: string; weight: number; ungraded: number }>).map((p) => [p.section_code, p.weight, p.ungraded])).toEqual([
      ['hskk_repeat', 30, 13],
      ['hskk_listen_answer', 30, 9],
      ['hskk_answer_question', 40, 1],
    ]);
    // Credit theo câu đã chấm: 2 + 2 + 2 + 7
    expect(balance - (await credits.balance(userId))).toBe(13);
    const res2 = await c.call('GET', `/attempts/${id}/result`);
    expect(res2.body.scale).toMatchObject({ kind: 'hskk', min: 0, max: 100, pass_mark: 60, estimated: true });
    expect(res2.body.by_question_type.speaking).toMatchObject({ total: 27 });
    const [att] = await dbs.db.select({ status: schema.learnAttempts.status, scaled: schema.learnAttempts.scaledScore }).from(schema.learnAttempts).where(eq(schema.learnAttempts.id, id));
    expect(att).toEqual({ status: 'graded', scaled: null });

    // Hết Exam Mode → gia sư mở lại; bài chấm câu nhắc lại: câu nghe + pinyin mở sau khi nộp, bài cải thiện có pinyin
    expect((await c.call('GET', '/ai/threads')).status).toBe(200);
    const sub = await c.call('GET', `/submissions/${items.find((i) => i.number === 1)!.submission_id}`);
    expect(sub.body.result).toMatchObject({ scale: 'points', max_score: 4, rubric_code: 'hskk_speaking' });
    expect(sub.body.result.model_answer_meta.pinyin).toMatch(/[āáǎàēéěèīíǐìōóǒòūúǔù]/u);
    expect(sub.body.author_meta).toEqual({ listen_text: HSKK_BEGINNER_01.items[0]!.listen_text, listen_pinyin: HSKK_BEGINNER_01.items[0]!.listen_pinyin, model_answer_pinyin: HSKK_BEGINNER_01.items[0]!.model_answer_pinyin });
    expect(sub.body.author_model_answer).toBe(HSKK_BEGINNER_01.items[0]!.model_answer);
    expect(sub.body.result.pronunciation.tones).not.toBeNull();

    // Danh sách đề hiện điểm 0–100; /me/stats?program=hsk có dòng sw_history kind hskk (không vào score_history 0–300)
    expect((await testSet(c, HSKK_BEGINNER_01.code)).last_score).toBe(r.scaled);
    const st = await c.call('GET', '/me/stats?program=hsk');
    expect(st.status).toBe(200);
    expect(st.body.sw_history).toEqual([expect.objectContaining({ attempt_id: id, kind: 'hskk', scale_max: 100, skill: 'speaking', scaled: r.scaled, level: null })]);
    expect((st.body.score_history as Array<{ attempt_id: string }>).some((h) => h.attempt_id === id)).toBe(false);
    expect(st.body.current_estimate).toBeNull();
    // Bài chấm từng câu không vào lịch sử luyện lẻ
    expect((await c.call('GET', '/me/submissions?kind=speaking')).body.data).toHaveLength(0);
    await app.get(SubmissionsService).purgeUser(userId);
  });

  it('Trung cấp: AI lỗi → câu failed (0 điểm, không trừ credit) → chấm lại → graded, điểm 0–100 tính lại', async () => {
    const { c, userId } = await learner({ credits: 100 });
    const ts = await testSet(c, HSKK_INTERMEDIATE_01.code);
    const a = await c.call('POST', '/attempts', { program: 'hsk', test_set_id: ts.id, mode: 'exam' });
    expect(a.status).toBe(201);
    const id = a.body.id as string;
    const steps = a.body.sw_format.steps as Step[];
    expect(steps).toHaveLength(14);
    expect(steps.slice(10).map((s) => [s.section_code, s.prep_sec, s.response_sec])).toEqual([
      ['hskk_describe_picture', 120, 120],
      ['hskk_describe_picture', 120, 120],
      ['hskk_answer_question', 120, 120],
      ['hskk_answer_question', 120, 120],
    ]);
    // Tranh có ảnh, mô tả tranh (cho AI chấm) không lộ
    const q11 = (a.body.questions as Array<{ question_id: string; content: Record<string, unknown> }>).find((q) => q.question_id === steps[10]!.question_ids[0]);
    expect(q11!.content.image_asset_id).toBeTruthy();
    expect(q11!.content.image_description).toBeUndefined();
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [answer(steps[0]!.question_ids[0]!, await upload(c, 5, 101))] })).status).toBe(204);
    await stepTo(c, id, steps, 's11');
    expect((await c.call('PUT', `/attempts/${id}/answers`, { answers: [answer(steps[10]!.question_ids[0]!, await upload(c, 40, 102))] })).status).toBe(204);

    const router = app.get(ModelRouter);
    const original = router.mock;
    router.setAdapter('mock', new MockProvider({ failTaskCodes: new Set(['grade_speaking_hskk']) }));
    try {
      expect((await c.call('POST', `/attempts/${id}/submit`, {})).status).toBe(200);
      const first = (await waitGraded(c, id)).toeic_sw;
      expect((first.items as SwItem[]).filter((i) => i.status === 'failed').map((i) => [i.number, i.error_code])).toEqual([
        [1, 'ai_failed'],
        [11, 'ai_failed'],
      ]);
      expect(first).toMatchObject({ scaled: 0, passed: false });
    } finally {
      router.setAdapter('mock', original);
    }
    expect(await app.get(CreditService).balance(userId)).toBe(100);
    const rg = await c.call('POST', `/attempts/${id}/regrade`);
    expect(rg.status).toBe(202);
    expect(rg.body).toMatchObject({ attempt_id: id, round: 1, credits_required: 2 + 7 });
    const again = (await waitGraded(c, id)).toeic_sw;
    expect(again).toMatchObject({ regrades: 1, graded_count: 2, kind: 'hskk', level_code: 'hskk_intermediate' });
    const items = again.items as SwItem[];
    expect(again.scaled).toBe(hskkScaled('hskk_intermediate', items.map((i) => ({ section_code: i.section_code, score: i.score, max_score: i.max_score, status: i.status }))).total);
    expect(again.scaled).toBeGreaterThan(0);
    expect(100 - (await app.get(CreditService).balance(userId))).toBe(9);
    await app.get(SubmissionsService).purgeUser(userId);
  });

  it('đề HSK 3 không đổi: mở được ở chế độ luyện tập (không theo bước), thang 0–300', async () => {
    const { c } = await learner();
    const ts = await testSet(c, HSK3_FULL_01.code);
    expect(ts.skills).not.toContain('speaking');
    const a = await c.call('POST', '/attempts', { program: 'hsk', test_set_id: ts.id, mode: 'practice' });
    expect(a.status).toBe(201);
    expect(a.body.sw_format ?? null).toBeNull();
    const res = await c.call('POST', `/attempts/${a.body.id}/submit`, {});
    expect(res.status).toBe(200);
    expect(res.body.toeic_sw).toBeUndefined();
    expect(res.body.scale).toMatchObject({ program: 'hsk', level: '3', total_max: 300 });
  });

  it('ngân hàng luyện HSKK: 22 câu (không câu nào của đề đầy đủ), câu nghe ẩn; nộp nhắc lại → PA zh-CN theo câu nghe, 0–4, 2 credit', async () => {
    const { c, userId } = await learner({ credits: 50 });
    const all = await c.call('GET', '/programs/hsk/speaking-tasks?limit=50');
    expect(all.status).toBe(200);
    const data = all.body.data as Array<{ question_id: string; question_version_id: string; task_type: string; language: string; max_score: number; questions: string[]; questions_pinyin?: string[]; audio: unknown; image: unknown }>;
    expect(data).toHaveLength(HSKK_PRACTICE.length);
    expect(new Set(data.map((t) => t.task_type))).toEqual(new Set(['hskk_b_repeat', 'hskk_b_listen_answer', 'hskk_b_answer', 'hskk_i_repeat', 'hskk_i_picture', 'hskk_i_answer']));
    expect(data.every((t) => t.language === 'zh')).toBe(true);
    const fullIds = await dbs.db.select({ id: schema.catalogTestSetItems.questionId }).from(schema.catalogTestSetItems).innerJoin(schema.catalogTestSets, eq(schema.catalogTestSets.id, schema.catalogTestSetItems.testSetId)).where(inArray(schema.catalogTestSets.code, [HSKK_BEGINNER_01.code, HSKK_INTERMEDIATE_01.code]));
    expect(fullIds).toHaveLength(27 + 14);
    expect(data.some((t) => fullIds.some((f) => f.id === t.question_id))).toBe(false);
    const answerTask = data.find((t) => t.task_type === 'hskk_b_answer')!;
    expect(answerTask.questions_pinyin?.length).toBe(1);
    const body = JSON.stringify(all.body);
    for (const src of HSKK_PRACTICE.filter((s) => s.listen_text)) expect(body).not.toContain(src.listen_text!);
    expect(body).not.toContain('listen_text');

    const repeat = data.find((t) => t.task_type === 'hskk_b_repeat')!;
    const [ver] = await dbs.db.select({ content: schema.catalogQuestionVersions.content }).from(schema.catalogQuestionVersions).where(eq(schema.catalogQuestionVersions.id, repeat.question_version_id));
    const listen = (ver!.content as { listen_text: string }).listen_text;
    const provider = app.get<SpeechProvider>(SPEECH_PROVIDER);
    const assess = vi.spyOn(provider, 'assessPronunciation');
    try {
      const r = await c.call('POST', '/submissions', { program: 'hsk', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: repeat.question_version_id, recording_id: await upload(c, 4, 110) });
      expect(r.status).toBe(202);
      let g = await c.call('GET', `/submissions/${r.body.id}`);
      for (let i = 0; i < 100 && g.body.status !== 'graded' && g.body.status !== 'failed'; i++) {
        await new Promise((res) => setTimeout(res, 100));
        g = await c.call('GET', `/submissions/${r.body.id}`);
      }
      expect(g.body.status).toBe('graded');
      expect(assess).toHaveBeenCalledWith(expect.anything(), listen, 'zh-CN');
      expect(g.body.result).toMatchObject({ scale: 'points', max_score: 4, rubric_code: 'hskk_speaking' });
      expect(g.body.credits_charged).toBe(2);
      expect(g.body.author_meta.listen_text).toBe(listen);
      expect(JSON.stringify(g.body.prompt)).not.toContain(listen);
      const [ai] = await dbs.db.select({ taskCode: schema.aiAiTasks.taskCode }).from(schema.learnGradingResults).innerJoin(schema.aiAiTasks, eq(schema.aiAiTasks.id, schema.learnGradingResults.aiTaskId)).where(eq(schema.learnGradingResults.submissionId, r.body.id));
      expect(ai!.taskCode).toBe('grade_speaking_hskk');
    } finally {
      assess.mockRestore();
    }
    expect(await app.get(CreditService).balance(userId)).toBe(48);
    // Cờ CJK tắt → danh sách rỗng
    await setFlag(CJK_FLAG, false);
    try {
      expect((await c.call('GET', '/programs/hsk/speaking-tasks')).body.data).toEqual([]);
    } finally {
      await setFlag(CJK_FLAG, true);
    }
    const subs = await dbs.db.select({ id: schema.learnSubmissions.id }).from(schema.learnSubmissions).where(and(eq(schema.learnSubmissions.userId, userId), eq(schema.learnSubmissions.status, 'graded')));
    expect(subs).toHaveLength(1);
    await app.get(SubmissionsService).purgeUser(userId);
  });
});
