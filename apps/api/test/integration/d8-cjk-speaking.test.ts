import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { JLPT_SPEAKING_N3, rubyToPlain } from '@allingo/schemas';
import { CreditService, FeatureFlagService } from '../../src/modules/billing/index.js';
import { SubmissionsService } from '../../src/modules/grading/index.js';
import { SPEECH_PROVIDER, type SpeechProvider } from '../../src/modules/speech/index.js';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const PASSWORD = 'Allingo@2026';
const CJK_FLAG = 'ff.grading.speaking_cjk';
const LAUNCH_FLAGS = ['ff.catalog.program.jlpt', 'ff.catalog.program.hsk'];
const uniq = () => Math.random().toString(36).slice(2, 8);

/** WAV PCM 16 kHz mono `seconds` giây – nhiễu nhỏ tất định theo `seed` (giống c5-c6-speaking) */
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

interface Task {
  question_id: string;
  question_version_id: string;
  task_type: string;
  language: string;
  reading_text: string | null;
  situation: string | null;
  listener: string | null;
  audio: { url: string } | null;
  max_score: number;
  scale: string;
}

/**
 * D8 – Giai đoạn 4 (integration, Postgres/Redis thật, storage fs, ffmpeg): luyện nói JLPT (phần thi `speaking` chỉ luyện tập của
 * seed demo) → STT/PA ja-JP (mock) → grade_speaking_jlpt (mock AI) → kết quả thang 0–5 có bài mẫu chú âm; đoạn nghe của bài kể lại
 * không lộ; đề JLPT N3 đầy đủ không đổi; shadowing tiếng Trung có thanh điệu; cờ ra mắt tối `ff.grading.speaking_cjk`.
 */
describe('D8 – luyện nói JLPT + shadowing CJK (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  let admin: ReturnType<typeof client>;
  const flagsBefore = new Map<string, { enabled: boolean; rules: unknown } | null>();
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'allingo-d8-storage-'));

  const fastify = () => app.getHttpAdapter().getInstance();
  const rel = (url: string) => {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  };

  async function learner(opts: { credits?: number } = {}) {
    const c = client(app);
    expect((await c.call('POST', '/auth/register', { email: `d8-${uniq()}@example.com`, password: 'Hoc-vien#D8-kW4p', display_name: 'Learner D8', accept_terms: true })).status).toBe(201);
    expect((await c.call('POST', '/me/consents', { type: 'voice_processing', granted: true, version: process.env.VOICE_CONSENT_VERSION ?? '2026-11' })).status).toBe(200);
    const userId = (await c.call('GET', '/me')).body.id as string;
    for (const programCode of ['jlpt', 'hsk']) for (const featureCode of ['grade_speaking', 'shadowing']) await dbs.db.insert(schema.billingEntitlements).values({ userId, programCode, featureCode, source: 'promo', validFrom: new Date(Date.now() - 60_000), validTo: null });
    if (opts.credits !== undefined) {
      const credits = app.get(CreditService);
      const bal = await credits.balance(userId);
      const [a] = await dbs.db.select({ id: schema.iamUsers.id }).from(schema.iamUsers).where(eq(schema.iamUsers.email, 'admin@allingo.dev'));
      if (opts.credits !== bal) await dbs.db.transaction((tx) => credits.adjust(tx, userId, opts.credits! - bal, { actorId: a!.id, note: 'd8 test' }));
    }
    return { c, userId };
  }

  async function upload(c: ReturnType<typeof client>, body: Buffer, durationMs: number): Promise<string> {
    const r = await c.call('POST', '/uploads/presign', { kind: 'recording', mime_type: 'audio/wav', size_bytes: body.length, duration_ms: durationMs });
    expect(r.status).toBe(201);
    expect((await fastify().inject({ method: 'PUT', url: rel(r.body.upload_url as string), payload: body, headers: { 'content-type': 'audio/wav' } })).statusCode).toBe(200);
    return r.body.resource_id as string;
  }

  async function waitDone(c: ReturnType<typeof client>, id: string) {
    for (let i = 0; i < 100; i++) {
      const r = await c.call('GET', `/submissions/${id}`);
      if (r.body.status === 'graded' || r.body.status === 'failed') return r;
      await new Promise((res) => setTimeout(res, 100));
    }
    throw new Error(`submission ${id} not finished`);
  }

  async function jlptTask(c: ReturnType<typeof client>, type: string): Promise<Task> {
    const r = await c.call('GET', `/programs/jlpt/speaking-tasks?task_type=${type}`);
    expect(r.status).toBe(200);
    expect(r.body.data.length).toBeGreaterThan(0);
    return r.body.data[0] as Task;
  }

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
    for (const key of [...LAUNCH_FLAGS, CJK_FLAG]) {
      const f = await admin.call('GET', `/admin/flags/${key}`);
      flagsBefore.set(key, f.status === 200 ? { enabled: !!f.body.enabled, rules: f.body.rules ?? {} } : null);
    }
    for (const key of LAUNCH_FLAGS) await setFlag(key, true);
  }, 180_000);

  afterAll(async () => {
    // Trả cờ về như trước: cờ chưa có dòng trong DB (mặc định theo APP_ENV) → xoá dòng test tạo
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

  it('registry: JLPT vẫn 3 kỹ năng thi + speaking chỉ luyện tập; phần thi N3 và đề N3 đầy đủ không có câu nói; thang 0–180', async () => {
    const { c } = await learner();
    const programs = await c.call('GET', '/programs');
    const jlpt = (programs.body as Array<{ code: string; skills: string[]; practice_skills: string[]; score_scale: { max: number } }>).find((p) => p.code === 'jlpt')!;
    expect(jlpt.skills).toEqual(['language_knowledge', 'reading', 'listening']);
    expect(jlpt.practice_skills).toEqual(['speaking']);
    expect(jlpt.score_scale.max).toBe(180);
    const toeic = (programs.body as Array<{ code: string; practice_skills: string[] }>).find((p) => p.code === 'toeic')!;
    expect(toeic.practice_skills).toEqual([]);

    const n3 = await c.call('GET', '/programs/jlpt/sections?level=N3');
    expect(n3.status).toBe(200);
    expect((n3.body.data ?? n3.body).map((s: { code: string }) => s.code).sort()).toEqual(['grammar', 'listening', 'reading', 'vocab']);
    const [practice] = await dbs.db.select().from(schema.catalogSections).where(and(eq(schema.catalogSections.programCode, 'jlpt'), eq(schema.catalogSections.code, 'speaking')));
    expect(practice).toMatchObject({ level: null, questionCount: null, rules: { practice_only: true } });

    // Đề JLPT N3 đầy đủ (seed): 102 câu, không câu nào ở phần luyện nói
    const [full] = await dbs.db.select().from(schema.catalogTestSets).where(eq(schema.catalogTestSets.code, 'jlpt-n3-full-01'));
    expect(full).toMatchObject({ programCode: 'jlpt', level: 'N3', kind: 'full' });
    const codes = await dbs.db
      .select({ code: schema.catalogSections.code, n: sql<number>`count(*)`.mapWith(Number) })
      .from(schema.catalogTestSetItems)
      .innerJoin(schema.catalogSections, eq(schema.catalogSections.id, schema.catalogTestSetItems.sectionId))
      .where(eq(schema.catalogTestSetItems.testSetId, full!.id))
      .groupBy(schema.catalogSections.code);
    expect(codes.map((x) => x.code).sort()).toEqual(['grammar', 'listening', 'reading', 'vocab']);
    // Câu luyện nói JLPT là ngân hàng luyện (không thuộc đề nào)
    const speakingQs = await dbs.db
      .select({ id: schema.catalogQuestions.id, difficulty: schema.catalogQuestions.difficultyTarget, source: schema.catalogQuestions.source })
      .from(schema.catalogQuestions)
      .innerJoin(schema.catalogSections, eq(schema.catalogSections.id, schema.catalogQuestions.sectionId))
      .where(and(eq(schema.catalogQuestions.programCode, 'jlpt'), eq(schema.catalogSections.code, 'speaking'), eq(schema.catalogQuestions.status, 'published')));
    expect(speakingQs.length).toBeGreaterThanOrEqual(12);
    expect(speakingQs.every((q) => q.difficulty === 'N3' && q.source === 'human')).toBe(true);
    expect(await dbs.db.select().from(schema.catalogTestSetItems).where(inArray(schema.catalogTestSetItems.questionId, speakingQs.map((q) => q.id)))).toHaveLength(0);
  });

  it('GET /programs/jlpt/speaking-tasks: 4 dạng, tiếng Nhật có chú âm, bài kể lại có audio (URL ký) nhưng KHÔNG lộ đoạn nghe', async () => {
    const { c } = await learner();
    const all = await c.call('GET', '/programs/jlpt/speaking-tasks?limit=50');
    expect(all.status).toBe(200);
    const types = all.body.data.map((t: Task) => t.task_type);
    expect(new Set(types)).toEqual(new Set(['jlpt_read_aloud', 'jlpt_self_intro', 'jlpt_situational', 'jlpt_retell']));
    expect(all.body.data.every((t: Task) => t.language === 'ja' && t.max_score === 5 && t.scale === 'points')).toBe(true);
    const read = await jlptTask(c, 'jlpt_read_aloud');
    expect(read.reading_text).toMatch(/\{[^|]+\|[^}]+\}/);
    const sit = await jlptTask(c, 'jlpt_situational');
    expect(sit.situation).toBeTruthy();
    expect(sit.listener).toBeTruthy();

    // Audio đoạn nghe: asset TTS seed (chưa sinh → không có URL); đánh dấu đã sinh → URL ký 10 phút
    const retell = await jlptTask(c, 'jlpt_retell');
    const [version] = await dbs.db.select({ content: schema.catalogQuestionVersions.content }).from(schema.catalogQuestionVersions).where(eq(schema.catalogQuestionVersions.id, retell.question_version_id));
    const content = version!.content as { listen_text?: string; media?: { audio_asset_id?: string } };
    expect(content.listen_text).toBeTruthy();
    const assetId = content.media!.audio_asset_id!;
    const [assetBefore] = await dbs.db.select({ status: schema.catalogMediaAssets.status, storageKey: schema.catalogMediaAssets.storageKey, durationMs: schema.catalogMediaAssets.durationMs }).from(schema.catalogMediaAssets).where(eq(schema.catalogMediaAssets.id, assetId));
    await dbs.db.update(schema.catalogMediaAssets).set({ status: 'ready', storageKey: `seed/d8-${assetId}.mp3`, durationMs: 15_000 }).where(eq(schema.catalogMediaAssets.id, assetId));
    let withAudio: Awaited<ReturnType<typeof c.call>>;
    try {
      withAudio = await c.call('GET', `/speaking-tasks/${retell.question_id}`);
    } finally {
      // Trả asset seed về trạng thái cũ (seed:media / test media không bị ảnh hưởng)
      await dbs.db.update(schema.catalogMediaAssets).set(assetBefore!).where(eq(schema.catalogMediaAssets.id, assetId));
    }
    expect(withAudio.status).toBe(200);
    expect(withAudio.body.audio?.url).toBeTruthy();
    const heard = rubyToPlain(content.listen_text!);
    for (const body of [JSON.stringify(all.body), JSON.stringify(withAudio.body)]) {
      expect(body).not.toContain('listen_text');
      expect(body).not.toContain(heard.slice(0, 20));
      expect(body).not.toContain('answer_key');
    }
  });

  it('nộp đọc to + tình huống: STT/PA ja-JP, văn bản mẫu bỏ chú âm → grade_speaking_jlpt: thang 0–5, bài mẫu chú âm, credit 3/5', async () => {
    const { c, userId } = await learner({ credits: 100 });
    const provider = app.get<SpeechProvider>(SPEECH_PROVIDER);
    const assess = vi.spyOn(provider, 'assessPronunciation');
    const stt = vi.spyOn(provider, 'transcribe');
    try {
      const read = await jlptTask(c, 'jlpt_read_aloud');
      const r1 = await c.call('POST', '/submissions', { program: 'jlpt', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: read.question_version_id, recording_id: await upload(c, wav(12, 81), 12_000) });
      expect(r1.status).toBe(202);
      const g1 = await waitDone(c, r1.body.id);
      expect(g1.body.status).toBe('graded');
      expect(assess).toHaveBeenCalledWith(expect.anything(), rubyToPlain(read.reading_text!), 'ja-JP');
      expect(stt.mock.calls.every((call) => call[1] === 'ja-JP')).toBe(true);
      expect(g1.body.result).toMatchObject({ scale: 'points', max_score: 5, overall_score: 4, rubric_code: 'jlpt_speaking_practice' });
      expect(g1.body.credits_charged).toBe(3);

      const sit = await jlptTask(c, 'jlpt_situational');
      const r2 = await c.call('POST', '/submissions', { program: 'jlpt', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: sit.question_version_id, recording_id: await upload(c, wav(20, 82), 20_000) });
      const g2 = await waitDone(c, r2.body.id);
      expect(g2.body.status).toBe('graded');
      expect(assess).toHaveBeenLastCalledWith(expect.anything(), expect.any(String), 'ja-JP');
      const res = g2.body.result;
      expect(res).toMatchObject({ scale: 'points', max_score: 5, overall_score: 3, weakest_criterion: null });
      expect(res.criterion_scores).toEqual({ score: 3 });
      expect(Object.keys(res.feedback.dimension_notes)).toEqual(expect.arrayContaining(['pronunciation', 'grammar']));
      expect(res.model_answer).not.toMatch(/[{|}]/);
      expect(res.model_answer_meta.ruby).toMatch(/\{[^|]+\|[^}]+\}/);
      expect(rubyToPlain(res.model_answer_meta.ruby)).toBe(res.model_answer);
      // Không band IELTS / prosody / thanh điệu tiếng Trung
      expect(res.pronunciation).toMatchObject({ band: null, prosody: null, tones: null });
      expect(res.feedback.by_criterion).toEqual({});
      expect(g2.body.credits_charged).toBe(5);
      expect(await app.get(CreditService).balance(userId)).toBe(92);
      // Bài mẫu của tác giả (có chú âm) trả sau khi nộp
      expect(g2.body.author_model_answer).toBe(JLPT_SPEAKING_N3.find((s) => rubyToPlain(s.situation ?? '') === rubyToPlain(sit.situation!))!.model_answer);
      // Kết quả lưu với tác vụ grade_speaking_jlpt
      const [ai] = await dbs.db.select({ taskCode: schema.aiAiTasks.taskCode }).from(schema.learnGradingResults).innerJoin(schema.aiAiTasks, eq(schema.aiAiTasks.id, schema.learnGradingResults.aiTaskId)).where(eq(schema.learnGradingResults.submissionId, r2.body.id));
      expect(ai!.taskCode).toBe('grade_speaking_jlpt');
    } finally {
      assess.mockRestore();
      stt.mockRestore();
    }
    await app.get(SubmissionsService).purgeUser(userId);
  });

  it('nộp kể lại: đoạn nghe chỉ vào prompt chấm; Submission.prompt không có đoạn nghe', async () => {
    const { c, userId } = await learner({ credits: 50 });
    const retell = await jlptTask(c, 'jlpt_retell');
    const r = await c.call('POST', '/submissions', { program: 'jlpt', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: retell.question_version_id, recording_id: await upload(c, wav(20, 83), 20_000) });
    const g = await waitDone(c, r.body.id);
    expect(g.body.status).toBe('graded');
    expect(g.body.prompt.task_type).toBe('jlpt_retell');
    expect(JSON.stringify(g.body.prompt)).not.toContain('listen_text');
    const [task] = await dbs.db
      .select({ inputRef: schema.aiAiTasks.inputRef })
      .from(schema.learnGradingResults)
      .innerJoin(schema.aiAiTasks, eq(schema.aiAiTasks.id, schema.learnGradingResults.aiTaskId))
      .where(eq(schema.learnGradingResults.submissionId, r.body.id));
    expect(task!.inputRef).toMatchObject({ task_type: 'jlpt_retell' });
    await app.get(SubmissionsService).purgeUser(userId);
  });

  it('shadowing: bộ câu tiếng Nhật có chú âm (ja-JP), bộ câu HSK có pinyin + thanh điệu (zh-CN)', async () => {
    const { c, userId } = await learner();
    const provider = app.get<SpeechProvider>(SPEECH_PROVIDER);
    const spy = vi.spyOn(provider, 'assessPronunciation');
    try {
      const ja = await c.call('GET', '/videos?program=jlpt');
      const jaSet = (ja.body.data as Array<{ id: string; source: string; language: string; voice: string }>).find((v) => v.source === 'tts' && v.language === 'ja')!;
      expect(jaSet.voice).toMatch(/^ja-JP-/);
      const jaDetail = await c.call('GET', `/videos/${jaSet.id}`);
      const s0 = jaDetail.body.sentences[0] as { id: string; text: string; reading: string };
      expect(rubyToPlain(s0.reading)).toBe(s0.text);
      const rj = await c.call('POST', '/shadowing/score', { video_sentence_id: s0.id, recording_id: await upload(c, wav(3, 84), 3000) });
      expect(rj.status).toBe(200);
      expect(spy).toHaveBeenLastCalledWith(expect.anything(), s0.text, 'ja-JP');
      expect(rj.body).toMatchObject({ band: null, prosody: null, tones: null });

      const zh = await c.call('GET', '/videos?program=hsk');
      const zhSet = (zh.body.data as Array<{ id: string; source: string; language: string }>).find((v) => v.source === 'tts' && v.language === 'zh')!;
      const zhDetail = await c.call('GET', `/videos/${zhSet.id}`);
      const z0 = zhDetail.body.sentences[0] as { id: string; text: string; reading: string; translation: string };
      expect(z0.reading).toMatch(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/u);
      expect(z0.translation).toBeTruthy();
      const rz = await c.call('POST', '/shadowing/score', { video_sentence_id: z0.id, recording_id: await upload(c, wav(3, 85), 3000) });
      expect(rz.status).toBe(200);
      expect(spy).toHaveBeenLastCalledWith(expect.anything(), z0.text, 'zh-CN');
      expect(Array.isArray(rz.body.tones)).toBe(true);
      expect(rz.body.tones.length).toBeGreaterThan(0);
      expect(rz.body.tones.every((t: { expected: number; detected: number | null }) => t.expected >= 1 && t.expected <= 5 && t.detected === null)).toBe(true);
    } finally {
      spy.mockRestore();
    }
    await app.get(SubmissionsService).purgeUser(userId);
  });

  it('cờ ff.grading.speaking_cjk tắt: danh sách JLPT rỗng, nộp/chấm tiếng Nhật/Trung → 503 (không tiêu lượt); tiếng Anh không ảnh hưởng', async () => {
    const { c, userId } = await learner({ credits: 50 });
    const read = await jlptTask(c, 'jlpt_read_aloud');
    const ja = (await c.call('GET', '/videos?program=jlpt')).body.data.find((v: { source: string; language: string }) => v.source === 'tts' && v.language === 'ja') as { id: string };
    const s0 = (await c.call('GET', `/videos/${ja.id}`)).body.sentences[0] as { id: string };
    await setFlag(CJK_FLAG, false);
    try {
      expect((await c.call('GET', '/programs/jlpt/speaking-tasks')).body.data).toEqual([]);
      expect((await c.call('GET', `/speaking-tasks/${read.question_id}`)).status).toBe(404);
      const sub = await c.call('POST', '/submissions', { program: 'jlpt', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: read.question_version_id, recording_id: await upload(c, wav(8, 86), 8000) });
      expect(sub.status).toBe(503);
      expect(sub.body.error).toMatchObject({ code: 'feature_disabled', details: { flag: CJK_FLAG } });
      const sh = await c.call('POST', '/shadowing/score', { video_sentence_id: s0.id, recording_id: await upload(c, wav(3, 87), 3000) });
      expect(sh.status).toBe(503);
      const zh = await c.call('POST', '/pronunciation/score', { reference_text: '我想买一本书。', language: 'zh-CN', recording_id: await upload(c, wav(3, 88), 3000) });
      expect(zh.status).toBe(503);
      expect((await c.call('GET', '/flags')).body.flags[CJK_FLAG]).toBe(false);
      // Không tạo bài nộp nào
      expect(await dbs.db.select().from(schema.learnSubmissions).where(eq(schema.learnSubmissions.userId, userId))).toHaveLength(0);
      // Chương trình tiếng Anh không bị cờ CJK chặn
      expect((await c.call('GET', '/programs/toeic/speaking-tasks')).body.data.length).toBeGreaterThan(0);
    } finally {
      await setFlag(CJK_FLAG, true);
    }
    expect((await c.call('GET', '/programs/jlpt/speaking-tasks')).body.data.length).toBeGreaterThan(0);
    await app.get(SubmissionsService).purgeUser(userId);
  });
});
