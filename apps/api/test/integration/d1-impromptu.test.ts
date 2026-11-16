import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { CreditService } from '../../src/modules/billing/index.js';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const PASSWORD = 'Allingo@2026';
const IELTS_FLAG = 'ff.catalog.program.ielts';
const uniq = () => Math.random().toString(36).slice(2, 8);

/** WAV PCM 16 kHz mono – nhiễu nhỏ tất định (như test C5) */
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
 * Đợt 1 – Speaking ngẫu hứng: POST /impromptu/draw (Part/nhóm chủ đề, exclude, khung gợi ý), đề ngẫu hứng không vào danh sách
 * đề luyện thường, nộp kind = impromptu → chấm như Speaking (grade_speaking_ielts mock), lịch sử lọc theo kind, sai loại tham chiếu → 400/404.
 */
describe('Đợt 1 – Speaking ngẫu hứng (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  let admin: ReturnType<typeof client>;
  let flagBefore: { enabled: boolean; rules: unknown } | null = null;
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'allingo-d1-impromptu-'));
  const fastify = () => app.getHttpAdapter().getInstance();
  const rel = (url: string) => {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  };

  async function learner() {
    const c = client(app);
    expect((await c.call('POST', '/auth/register', { email: `d1i-${uniq()}@example.com`, password: 'Hoc-vien#D1-qT7n', display_name: 'Learner D1', accept_terms: true })).status).toBe(201);
    // Đợt 1 (S180): ghi âm cần đồng ý xử lý giọng nói (phiên bản hiện hành)
    expect((await c.call('POST', '/me/consents', { type: 'voice_processing', granted: true, version: process.env.VOICE_CONSENT_VERSION ?? '2026-11' })).status).toBe(200);
    const userId = (await c.call('GET', '/me')).body.id as string;
    for (const program of ['ielts', 'toeic']) await dbs.db.insert(schema.billingEntitlements).values({ userId, programCode: program, featureCode: 'grade_speaking', source: 'promo', validFrom: new Date(Date.now() - 60_000), validTo: null });
    const credits = app.get(CreditService);
    const [a] = await dbs.db.select({ id: schema.iamUsers.id }).from(schema.iamUsers).where(eq(schema.iamUsers.email, 'admin@allingo.dev'));
    const bal = await credits.balance(userId);
    await dbs.db.transaction((tx) => credits.adjust(tx, userId, 500 - bal, { actorId: a!.id, note: 'd1 impromptu test' }));
    return c;
  }

  async function upload(c: ReturnType<typeof client>, body: Buffer): Promise<string> {
    const r = await c.call('POST', '/uploads/presign', { kind: 'recording', mime_type: 'audio/wav', size_bytes: body.length, duration_ms: 20_000 });
    expect(r.status).toBe(201);
    expect((await fastify().inject({ method: 'PUT', url: rel(r.body.upload_url as string), payload: body, headers: { 'content-type': 'audio/wav' } })).statusCode).toBe(200);
    return r.body.resource_id as string;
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
    const f = await admin.call('GET', `/admin/flags/${IELTS_FLAG}`);
    if (f.status === 200) flagBefore = { enabled: !!f.body.enabled, rules: f.body.rules ?? {} };
    expect((await admin.call('PUT', `/admin/flags/${IELTS_FLAG}`, { enabled: true, rules: {} })).status).toBe(200);
  }, 180_000);

  afterAll(async () => {
    if (flagBefore) await admin.call('PUT', `/admin/flags/${IELTS_FLAG}`, flagBefore);
    await app?.close();
    fs.rmSync(storageDir, { recursive: true, force: true });
  });

  it('quay đề: theo Part + nhóm chủ đề, khung gợi ý; exclude tránh lặp; Part sai chương trình → 400; không vào danh sách đề thường', async () => {
    const c = await learner();
    const p2 = await c.call('POST', '/impromptu/draw', { program: 'ielts', part: 'part2' });
    expect(p2.status).toBe(200);
    expect(p2.body).toMatchObject({ program: 'ielts', part: 'part2', task_type: 'ielts_part2', prep_seconds: 60, answer_seconds: 120, scale: 'band', max_score: 9, framework: { name: 'PPF' } });
    expect(p2.body.cue_card.length).toBeGreaterThanOrEqual(3);
    expect(p2.body.useful_phrases.length).toBeGreaterThan(0);
    expect(p2.body.connectors.length).toBeGreaterThan(0);
    expect(p2.body.topic_groups).toContain(p2.body.topic_group);

    // Part 1 – một câu hỏi, trả lời ngắn (S183)
    const p1 = await c.call('POST', '/impromptu/draw', { program: 'ielts', part: 'part1', topic_group: 'technology' });
    expect(p1.body).toMatchObject({ part: 'part1', topic_group: 'technology', answer_seconds: 40, cue_card: [], framework: { name: 'ARE' } });
    expect(p1.body.text).toMatch(/\?$/);
    // exclude: nhóm technology Part 1 có 2 đề → loại đề vừa gặp thì ra đề kia
    const other = await c.call('POST', '/impromptu/draw', { program: 'ielts', part: 'part1', topic_group: 'technology', exclude: [p1.body.prompt_id] });
    expect(other.body.prompt_id).not.toBe(p1.body.prompt_id);

    expect((await c.call('POST', '/impromptu/draw', { program: 'toeic' })).body).toMatchObject({ part: 'toeic_q11', scale: 'points', framework: { name: 'OREO' } });
    expect((await c.call('POST', '/impromptu/draw', { program: 'toeic', part: 'part2' })).status).toBe(400);
    expect((await c.call('POST', '/impromptu/draw', { program: 'ielts', part: 'part3', topic_group: 'objects' })).status).toBe(404);

    // Danh sách đề Speaking thường không chứa đề ngẫu hứng
    const list = await c.call('GET', '/programs/ielts/speaking-tasks?limit=50');
    expect((list.body.data as Array<{ question_version_id: string }>).some((t) => t.question_version_id === p2.body.prompt_id)).toBe(false);
  });

  it('nộp kind = impromptu → chấm như Speaking; lịch sử lọc kind; tham chiếu sai loại → 400/404', async () => {
    const c = await learner();
    const p = (await c.call('POST', '/impromptu/draw', { program: 'ielts', part: 'part3' })).body as { prompt_id: string; question_id: string };
    // Thiếu prompt_ref_type đúng → 400
    expect((await c.call('POST', '/submissions', { program: 'ielts', kind: 'impromptu', prompt_ref_type: 'question', prompt_ref_id: p.prompt_id, recording_id: await upload(c, wav(20, 1)) })).status).toBe(400);
    // Đề ngẫu hứng không nộp được như Speaking thường (và ngược lại)
    expect((await c.call('POST', '/submissions', { program: 'ielts', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: p.prompt_id, recording_id: await upload(c, wav(20, 2)) })).status).toBe(404);
    const normal = (await c.call('GET', '/programs/ielts/speaking-tasks?task_type=ielts_part3')).body.data[0] as { question_version_id: string };
    expect((await c.call('POST', '/submissions', { program: 'ielts', kind: 'impromptu', prompt_ref_type: 'impromptu_prompt', prompt_ref_id: normal.question_version_id, recording_id: await upload(c, wav(20, 3)) })).status).toBe(404);

    const rec = await upload(c, wav(20, 4));
    const s = await c.call('POST', '/submissions', { program: 'ielts', kind: 'impromptu', prompt_ref_type: 'impromptu_prompt', prompt_ref_id: p.prompt_id, recording_id: rec }, { 'idempotency-key': crypto.randomUUID() });
    expect(s.status).toBe(202);
    expect(s.body).toMatchObject({ kind: 'impromptu', status: expect.stringMatching(/queued|processing|graded/) });
    let done = s;
    for (let i = 0; i < 100 && !['graded', 'failed'].includes(done.body.status); i++) {
      await new Promise((r) => setTimeout(r, 100));
      done = await c.call('GET', `/submissions/${s.body.id}`);
    }
    expect(done.body).toMatchObject({ kind: 'impromptu', status: 'graded', prompt: { task_type: 'ielts_part3', question_version_id: p.prompt_id } });
    expect(done.body.result.overall_score).toEqual(expect.any(Number));
    expect(done.body.text_body).toEqual(expect.any(String));

    const [row] = await dbs.db.select().from(schema.learnSubmissions).where(eq(schema.learnSubmissions.id, s.body.id as string));
    expect(row).toMatchObject({ kind: 'impromptu', promptRefType: 'impromptu_prompt' });
    const hist = await c.call('GET', '/me/submissions?kind=impromptu');
    expect((hist.body.data as Array<{ id: string }>).map((x) => x.id)).toContain(s.body.id);
    expect(((await c.call('GET', '/me/submissions?kind=speaking')).body.data as Array<{ id: string }>).map((x) => x.id)).not.toContain(s.body.id);

    // Làm lại cùng đề ngẫu hứng
    const redo = await c.call('POST', `/submissions/${s.body.id}/redo`, { recording_id: await upload(c, wav(20, 5)) }, { 'idempotency-key': crypto.randomUUID() });
    expect(redo.status).toBe(202);
    expect(redo.body).toMatchObject({ kind: 'impromptu', parent_submission_id: s.body.id });
  });
});
