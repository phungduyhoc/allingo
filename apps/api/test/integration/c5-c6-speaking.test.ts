import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { questionContentSchema } from '@allingo/schemas';
import { CreditService } from '../../src/modules/billing/index.js';
import { SubmissionsService } from '../../src/modules/grading/index.js';
import { MOCK_TRANSCRIPTS, pronunciationBandFromPa, SPEECH_PROVIDER, type SpeechProvider } from '../../src/modules/speech/index.js';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const PASSWORD = 'Allingo@2026';
const IELTS_FLAG = 'ff.catalog.program.ielts';
const uniq = () => Math.random().toString(36).slice(2, 8);

/** WAV PCM 16 kHz mono `seconds` giây – nhiễu nhỏ tất định theo `seed` (mỗi ghi âm khác nhau → STT giả chọn bài khác nhau) */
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

/**
 * C5/C6 – Speaking (ghi âm → STT + đánh giá phát âm mock → grade_speaking_* mock), Shadowing (bộ câu TTS), chấm phát âm theo
 * văn bản, chép chính tả từ audio Listening có mốc thời gian. Postgres/Redis thật, storage fs, ffmpeg (WAV 16 kHz, cắt đoạn ≤ 28 s).
 */
describe('C5/C6 – Speaking, Shadowing, chép chính tả (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  let admin: ReturnType<typeof client>;
  let flagBefore: { enabled: boolean; rules: unknown } | null = null;
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'allingo-c5-storage-'));

  const fastify = () => app.getHttpAdapter().getInstance();
  const rel = (url: string) => {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  };

  async function learner(opts: { pro: boolean; credits?: number }) {
    const c = client(app);
    expect((await c.call('POST', '/auth/register', { email: `c5-${uniq()}@example.com`, password: 'Hoc-vien#C5-qT7n', display_name: 'Learner C5', accept_terms: true })).status).toBe(201);
    // Đợt 1 (S180): ghi âm cần đồng ý xử lý giọng nói (phiên bản hiện hành)
    expect((await c.call('POST', '/me/consents', { type: 'voice_processing', granted: true, version: process.env.VOICE_CONSENT_VERSION ?? '2026-11' })).status).toBe(200);
    const userId = (await c.call('GET', '/me')).body.id as string;
    if (opts.pro) {
      for (const program of ['ielts', 'toeic']) for (const featureCode of ['grade_speaking', 'shadowing']) await dbs.db.insert(schema.billingEntitlements).values({ userId, programCode: program, featureCode, source: 'promo', validFrom: new Date(Date.now() - 60_000), validTo: null });
    }
    if (opts.credits !== undefined) {
      const credits = app.get(CreditService);
      const bal = await credits.balance(userId);
      const [a] = await dbs.db.select({ id: schema.iamUsers.id }).from(schema.iamUsers).where(eq(schema.iamUsers.email, 'admin@allingo.dev'));
      if (opts.credits !== bal) await dbs.db.transaction((tx) => credits.adjust(tx, userId, opts.credits! - bal, { actorId: a!.id, note: 'c5 test' }));
    }
    return { c, userId };
  }

  /** presign + PUT → recording id */
  async function upload(c: ReturnType<typeof client>, body: Buffer, opts: { durationMs?: number; skipPut?: boolean; mime?: string } = {}): Promise<string> {
    const mime = opts.mime ?? 'audio/wav';
    const r = await c.call('POST', '/uploads/presign', { kind: 'recording', mime_type: mime, size_bytes: body.length, duration_ms: opts.durationMs });
    expect(r.status).toBe(201);
    if (!opts.skipPut) expect((await fastify().inject({ method: 'PUT', url: rel(r.body.upload_url as string), payload: body, headers: { 'content-type': mime } })).statusCode).toBe(200);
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

  async function task(c: ReturnType<typeof client>, program: string, type: string) {
    const r = await c.call('GET', `/programs/${program}/speaking-tasks?task_type=${type}`);
    expect(r.status).toBe(200);
    expect(r.body.data.length).toBeGreaterThan(0);
    return r.body.data[0] as { question_id: string; question_version_id: string; reading_text: string | null; max_score: number };
  }

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    process.env.CATALOG_CACHE_TTL_SECONDS = '0';
    process.env.STORAGE_DRIVER = '';
    process.env.STORAGE_FS_DIR = storageDir;
    process.env.SPEECH_PROVIDER = 'mock';
    // D8: video người dán (POST /videos) – metadata YouTube giả lập, không gọi mạng
    process.env.YOUTUBE_API_KEY = '';
    app = await bootTestApp();
    dbs = app.get(DbService);
    admin = client(app);
    expect((await admin.call('POST', '/auth/login', { email: 'admin@allingo.dev', password: PASSWORD })).status).toBe(200);
    const f = await admin.call('GET', `/admin/flags/${IELTS_FLAG}`);
    if (f.status === 200) flagBefore = { enabled: !!f.body.enabled, rules: f.body.rules ?? {} };
    expect((await admin.call('PUT', `/admin/flags/${IELTS_FLAG}`, { enabled: true, rules: {} })).status).toBe(200);
  }, 180_000);

  afterAll(async () => {
    if (flagBefore) await admin.call('PUT', `/admin/flags/${IELTS_FLAG}`, flagBefore);
    await app?.close();
    fs.rmSync(storageDir, { recursive: true, force: true });
  });

  it('đề Speaking theo chương trình (không lộ image_description), Free → 403, ghi âm chưa tải/của người khác/quá ngắn → lỗi', async () => {
    const free = await learner({ pro: false });
    const ielts = await free.c.call('GET', '/programs/ielts/speaking-tasks');
    expect(new Set(ielts.body.data.map((t: { task_type: string }) => t.task_type))).toEqual(new Set(['ielts_part1', 'ielts_part2', 'ielts_part3']));
    const toeic = await free.c.call('GET', '/programs/toeic/speaking-tasks?task_type=toeic_s_q3_4');
    expect(JSON.stringify(toeic.body)).not.toContain('image_description');
    const p2 = await task(free.c, 'ielts', 'ielts_part2');
    const rec = await upload(free.c, wav(6, 1), { durationMs: 6000 });
    const body = { program: 'ielts', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: p2.question_version_id, recording_id: rec };
    const r = await free.c.call('POST', '/submissions', body);
    expect(r.status).toBe(403);
    expect(r.body.error.details).toMatchObject({ gate: 'grade_speaking', upgrade: true });

    const pro = await learner({ pro: true, credits: 500 });
    const notUploaded = await upload(pro.c, wav(6, 2), { durationMs: 6000, skipPut: true });
    expect((await pro.c.call('POST', '/submissions', { ...body, recording_id: notUploaded })).body.error.details.reason).toBe('recording_not_uploaded');
    expect((await pro.c.call('POST', '/submissions', { ...body, recording_id: rec })).status).toBe(404);
    const short = await upload(pro.c, wav(1, 3), { durationMs: 1000 });
    expect((await pro.c.call('POST', '/submissions', { ...body, recording_id: short })).body.error.details.reason).toBe('recording_too_short');
  });

  it('IELTS Part 2 (65 s → 3 đoạn): STT + PA → band Pronunciation từ PA, band tổng tính lại, lỗi định vị trong transcript, credit 80', async () => {
    const { c, userId } = await learner({ pro: true, credits: 500 });
    const p2 = await task(c, 'ielts', 'ielts_part2');
    const rec = await upload(c, wav(65, 11), { durationMs: 65_000 });
    const r = await c.call('POST', '/submissions', { program: 'ielts', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: p2.question_version_id, recording_id: rec });
    expect(r.status).toBe(202);
    const g = await waitDone(c, r.body.id);
    expect(g.body.status).toBe('graded');
    expect(g.body.duration_ms).toBeGreaterThanOrEqual(64_000);
    expect(g.body.recording_url).toContain('/v1/storage/fs/recordings/');
    expect(g.body.credits_charged).toBe(80);
    const res = g.body.result;
    expect(res).toMatchObject({ scale: 'band', max_score: 9, rubric_code: 'ielts_speaking_p2' });
    const pron = res.pronunciation;
    expect(pron.words.length).toBeGreaterThan(10);
    expect(pron.words[0].phonemes.length).toBeGreaterThan(0);
    expect(pron.band).toBe(pronunciationBandFromPa({ accuracy: pron.accuracy, fluency: pron.fluency, prosody: pron.prosody }).band);
    expect(res.criterion_scores.pronunciation).toBe(pron.band);
    const mean = (res.criterion_scores.fluency_coherence + res.criterion_scores.lexical_resource + res.criterion_scores.grammatical_range_accuracy + res.criterion_scores.pronunciation) / 4;
    expect(Math.abs(res.overall_score - mean)).toBeLessThanOrEqual(0.25);
    // Transcript = 3 bài nói mẫu của STT giả (một mỗi đoạn ≤ 28 s)
    expect(MOCK_TRANSCRIPTS.some((t) => g.body.text_body.includes(t))).toBe(true);
    for (const e of res.errors.filter((x: { span: [number, number] | null }) => x.span)) expect(g.body.text_body.slice(e.span[0], e.span[1])).toBe(e.quote);
    const [recRow] = await dbs.db.select().from(schema.learnRecordings).where(eq(schema.learnRecordings.id, rec));
    const segs = recRow!.transcript as Array<{ start_ms: number }>;
    expect(Math.max(...segs.map((s) => s.start_ms))).toBeGreaterThan(28_000);
    expect(await app.get(CreditService).balance(userId)).toBe(420);
    // Ghi âm đã dùng → 409
    const again = await c.call('POST', '/submissions', { program: 'ielts', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: p2.question_version_id, recording_id: rec });
    expect(again.status).toBe(409);
    expect(again.body.error.details.reason).toBe('recording_in_use');
  });

  it('TOEIC Q1–2 đọc to: đánh giá theo văn bản mẫu, thang 0–3, credit 7/câu; tệp không phải audio → failed, không trừ credit', async () => {
    const { c, userId } = await learner({ pro: true, credits: 100 });
    const q1 = await task(c, 'toeic', 'toeic_s_q1_2');
    const rec = await upload(c, wav(12, 21), { durationMs: 12_000 });
    const r = await c.call('POST', '/submissions', { program: 'toeic', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: q1.question_version_id, recording_id: rec });
    const g = await waitDone(c, r.body.id);
    expect(g.body.status).toBe('graded');
    expect(g.body.result).toMatchObject({ scale: 'points', max_score: 3 });
    expect(g.body.result.overall_score).toBeLessThanOrEqual(3);
    expect(g.body.text_body).toBe(q1.reading_text!.replace(/\s+/g, ' '));
    expect(g.body.credits_charged).toBe(7);
    expect(await app.get(CreditService).balance(userId)).toBe(93);

    const junk = await upload(c, Buffer.alloc(8000, 3), { durationMs: 8000 });
    const bad = await c.call('POST', '/submissions', { program: 'toeic', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: q1.question_version_id, recording_id: junk });
    const gb = await waitDone(c, bad.body.id);
    expect(gb.body).toMatchObject({ status: 'failed', error_code: 'unsupported_audio', result: null });
    expect(await app.get(CreditService).balance(userId)).toBe(93);
  });

  it('Shadowing: bộ câu TTS, chấm từng câu theo từ/âm vị, điểm cao nhất + tiến độ; chấm phát âm theo văn bản; Free → 403', async () => {
    const { c, userId } = await learner({ pro: true });
    const sets = await c.call('GET', '/videos?program=toeic');
    expect(sets.status).toBe(200);
    const set = sets.body.data.find((v: { title: string }) => v.title === 'Office small talk – Monday morning');
    expect(set).toMatchObject({ source: 'tts', youtube_id: null, progress: 0, voice: 'en-US-JennyNeural' });
    const detail = await c.call('GET', `/videos/${set.id}`, undefined, { 'accept-language': 'vi' });
    expect(detail.body.sentences).toHaveLength(set.sentence_count);
    const s0 = detail.body.sentences[0];
    expect(s0.translation).toContain('Chào buổi sáng');

    const r1 = await c.call('POST', '/shadowing/score', { video_sentence_id: s0.id, recording_id: await upload(c, wav(3, 31), { durationMs: 3000 }) });
    expect(r1.status).toBe(200);
    expect(r1.body.words.map((w: { word: string }) => w.word)).toEqual(['Good', 'morning', 'Did', 'you', 'have', 'a', 'nice', 'weekend']);
    expect(r1.body.words[1].phonemes.length).toBeGreaterThan(0);
    expect(r1.body.progress).toBeCloseTo(1 / set.sentence_count, 2);
    const r2 = await c.call('POST', '/shadowing/score', { video_sentence_id: s0.id, recording_id: await upload(c, wav(3, 32), { durationMs: 3000 }) });
    expect(r2.body.best_score).toBe(Math.max(r1.body.overall, r2.body.overall));
    const after = await c.call('GET', `/videos/${set.id}`);
    expect(after.body.sentences[0].best_score).toBe(r2.body.best_score);
    expect(after.body.progress).toBeCloseTo(1 / set.sentence_count, 2);
    const subs = await dbs.db.select().from(schema.learnSubmissions).where(and(eq(schema.learnSubmissions.userId, userId), eq(schema.learnSubmissions.kind, 'shadowing_sentence')));
    expect(subs).toHaveLength(2);

    const p = await c.call('POST', '/pronunciation/score', { reference_text: 'The meeting has been moved to Thursday.', language: 'en-US', recording_id: await upload(c, wav(3, 33), { durationMs: 3000 }) });
    expect(p.status).toBe(200);
    expect(p.body.words).toHaveLength(7);
    expect(typeof p.body.band).toBe('number');
    expect(p.body.tones).toBeNull();

    const free = await learner({ pro: false });
    expect((await free.c.call('POST', '/shadowing/score', { video_sentence_id: s0.id, recording_id: await upload(free.c, wav(3, 34), { durationMs: 3000 }) })).status).toBe(403);

    // Xoá theo yêu cầu: bài + điểm phát âm + tiến độ shadowing
    await app.get(SubmissionsService).purgeUser(userId);
    expect(await dbs.db.select().from(schema.learnShadowingProgress).where(eq(schema.learnShadowingProgress.userId, userId))).toHaveLength(0);
  });

  it('D8: shadowing video người dán JLPT (language ja) chấm theo ja-JP – không band/prosody/tones, đếm theo chữ; chấm phát âm zh-CN có thanh điệu', async () => {
    const { c, userId } = await learner({ pro: true });
    for (const programCode of ['jlpt', 'hsk']) await dbs.db.insert(schema.billingEntitlements).values({ userId, programCode, featureCode: 'shadowing', source: 'promo', validFrom: new Date(Date.now() - 60_000), validTo: null });
    const ytId = `d8${Math.random().toString(36).slice(2, 11).padEnd(9, 'x')}`.slice(0, 11);
    const subtitles = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n雨が降っています。\n\n00:00:03.500 --> 00:00:06.000\n傘を持って行きましょう。\n';
    const v = await c.call('POST', '/videos', { program: 'jlpt', youtube_url: `https://youtu.be/${ytId}`, subtitles, title: 'D8 – 雨' });
    expect(v.status).toBe(201);
    expect(v.body).toMatchObject({ language: 'ja', voice: null, source: 'youtube' });
    const s0 = v.body.sentences[0] as { id: string; text: string };
    expect(s0.text).toBe('雨が降っています。');

    const provider = app.get<SpeechProvider>(SPEECH_PROVIDER);
    const spy = vi.spyOn(provider, 'assessPronunciation');
    try {
      const r = await c.call('POST', '/shadowing/score', { video_sentence_id: s0.id, recording_id: await upload(c, wav(3, 41), { durationMs: 3000 }) });
      expect(r.status).toBe(200);
      expect(spy).toHaveBeenCalledWith(expect.anything(), s0.text, 'ja-JP');
      // Band IELTS chỉ tiếng Anh; prosody chỉ en-US; tiếng Nhật không có dữ liệu thanh
      expect(r.body).toMatchObject({ band: null, prosody: null, tones: null, pitch_contour: null });
      expect(r.body.words.map((w: { word: string }) => w.word)).toEqual(['雨', 'が', '降', 'っ', 'て', 'い', 'ま', 'す']);
      const [sub] = await dbs.db.select({ wordCount: schema.learnSubmissions.wordCount }).from(schema.learnSubmissions).where(eq(schema.learnSubmissions.id, r.body.submission_id));
      expect(sub!.wordCount).toBe(8);

      const z = await c.call('POST', '/pronunciation/score', { reference_text: '我想买一本书。', language: 'zh-CN', recording_id: await upload(c, wav(3, 42), { durationMs: 3000 }) });
      expect(z.status).toBe(200);
      expect(spy).toHaveBeenLastCalledWith(expect.anything(), '我想买一本书。', 'zh-CN');
      expect(z.body).toMatchObject({ band: null, prosody: null });
      const tones = z.body.tones as Array<{ syllable: string; expected: number; detected: number | null; score: number }>;
      expect(tones.map((t) => `${t.syllable}${t.expected}`)).toEqual(['wo3', 'xiang3', 'mai3', 'yi1', 'ben3', 'shu1']);
      expect(tones.every((t) => t.detected === null && t.score >= 0 && t.score <= 100)).toBe(true);
      const [row] = await dbs.db
        .select({ tones: schema.learnPronunciationScores.tones })
        .from(schema.learnPronunciationScores)
        .innerJoin(schema.learnSubmissions, eq(schema.learnSubmissions.id, schema.learnPronunciationScores.submissionId))
        .where(and(eq(schema.learnSubmissions.userId, userId), eq(schema.learnSubmissions.kind, 'pronunciation')));
      expect(row!.tones).toEqual(tones);
    } finally {
      spy.mockRestore();
    }
    await app.get(SubmissionsService).purgeUser(userId);
  });

  it('Chép chính tả: câu từ audio Listening có mốc thời gian, so khớp từng từ ở server, không lộ đáp án', async () => {
    const [a] = await dbs.db.select({ id: schema.iamUsers.id }).from(schema.iamUsers).where(eq(schema.iamUsers.email, 'admin@allingo.dev'));
    const segments = [
      { start_ms: 0, end_ms: 2600, speaker: 'W1', text: 'The delivery van is parked outside the warehouse.' },
      { start_ms: 3000, end_ms: 5200, speaker: 'M1', text: 'Some boxes are being loaded onto a truck.' },
    ];
    const [asset] = await dbs.db.insert(schema.catalogMediaAssets).values({ kind: 'audio', externalUrl: `https://media.example.test/c6/${uniq()}.mp3`, mimeType: 'audio/mpeg', durationMs: 5200, license: 'own', status: 'ready', transcript: segments, createdBy: a!.id }).returning({ id: schema.catalogMediaAssets.id });
    // Part 2 (không phải Part 1/3): test timed_drill chạy song song ghi đè thời lượng audio Part 1/3 và bốc câu ngẫu nhiên từ DB dùng chung
    const [section] = await dbs.db.select({ id: schema.catalogSections.id }).from(schema.catalogSections).where(and(eq(schema.catalogSections.programCode, 'toeic'), eq(schema.catalogSections.code, 'part2')));
    const content = questionContentSchema.parse({ type: 'mcq_single', stem: '', options: ['A', 'B', 'C'].map((key) => ({ key, text: `Response ${key}` })), answer_key: { correct: 'A' }, media: { audio_asset_id: asset!.id } });
    const [q] = await dbs.db.insert(schema.catalogQuestions).values({ programCode: 'toeic', sectionId: section!.id, questionTypeCode: 'mcq_single', status: 'published', source: 'human', difficultyTarget: 'A2', createdBy: a!.id }).returning({ id: schema.catalogQuestions.id });
    const [v] = await dbs.db.insert(schema.catalogQuestionVersions).values({ questionId: q!.id, versionNo: 1, content, metadata: { test: 'c6-dictation' }, createdBy: a!.id }).returning({ id: schema.catalogQuestionVersions.id });
    await dbs.db.update(schema.catalogQuestions).set({ currentVersionId: v!.id }).where(eq(schema.catalogQuestions.id, q!.id));
    let c: Awaited<ReturnType<typeof checkDictation>>;
    try {
      c = await checkDictation(v!.id, segments);
    } finally {
      // Gỡ phát hành câu mẫu (cả câu sót từ lượt chạy trước) để không lọt vào bộ câu luyện của test khác
      const fixtures = await dbs.db.select({ id: schema.catalogQuestionVersions.questionId }).from(schema.catalogQuestionVersions).where(sql`${schema.catalogQuestionVersions.metadata}->>'test' = 'c6-dictation'`);
      await dbs.db.update(schema.catalogQuestions).set({ status: 'retired' }).where(inArray(schema.catalogQuestions.id, fixtures.map((f) => f.id)));
    }
    // Chỉ câu đang phát hành: câu đã gỡ → 404
    expect((await c.call('POST', '/dictation/check', { item_id: `${v!.id}:0`, text: 'the delivery van' })).status).toBe(404);
  });

  async function checkDictation(versionId: string, segments: Array<{ text: string }>) {
    const { c } = await learner({ pro: false });
    const items = await c.call('GET', '/programs/toeic/dictation-items?section=part2&limit=30');
    expect(items.status).toBe(200);
    const mine = items.body.data.filter((i: { id: string }) => i.id.startsWith(versionId));
    expect(mine.map((i: { start_ms: number; end_ms: number }) => [i.start_ms, i.end_ms]).sort()).toEqual([[0, 2600], [3000, 5200]]);
    expect(JSON.stringify(items.body)).not.toContain('delivery van');

    const res = await c.call('POST', '/dictation/check', { item_id: `${versionId}:0`, text: 'The delivery vans parked outside warehouse' });
    expect(res.status).toBe(200);
    expect(res.body.reference_text).toBe(segments[0]!.text);
    // "vans" sai 1 ký tự → gần đúng; "is", "the" (lần 2) thiếu
    expect(res.body.words.map((w: { expected: string; status: string }) => `${w.expected}:${w.status}`)).toEqual(['the:correct', 'delivery:correct', 'van:close', 'is:missing', 'parked:correct', 'outside:correct', 'the:missing', 'warehouse:correct']);
    expect(res.body.is_correct).toBe(false);
    expect((await c.call('POST', '/dictation/check', { item_id: `${versionId}:9`, text: 'x' })).status).toBe(404);
    const perfect = await c.call('POST', '/dictation/check', { item_id: `${versionId}:1`, text: 'some boxes are being loaded onto a truck' });
    expect(perfect.body).toMatchObject({ score: 1, is_correct: true, extra: [] });
    return c;
  }
});
