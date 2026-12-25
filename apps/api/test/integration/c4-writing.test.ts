import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { ModelRouter, MockProvider } from '../../src/modules/ai-gateway/index.js';
import { CreditService } from '../../src/modules/billing/index.js';
import { SubmissionsService } from '../../src/modules/grading/index.js';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const PASSWORD = 'Allingo@2026';
const IELTS_FLAG = 'ff.catalog.program.ielts';
const uniq = () => Math.random().toString(36).slice(2, 8);

/** Bài Task 2 tự viết (~270 từ) có lỗi hoà hợp chủ ngữ – động từ "people is" để mock trích dẫn và server định vị */
const ESSAY_T2 = [
  'Many people is convinced that universities should require students to complete unpaid community work before they graduate.',
  'Others argue that such work only has value when it is chosen freely. In this essay I will discuss both views and explain why I support a flexible approach.',
  'On the one hand, compulsory service can expose young adults to problems they would otherwise never see. A student of engineering who spends a semester repairing bicycles for a local charity learns practical skills, patience and empathy.',
  'Moreover, a requirement guarantees that every student benefits, not only those who already volunteer. Employers also value graduates who can show real responsibility outside the classroom.',
  'On the other hand, forcing students to help others may produce resentment rather than generosity. Many learners already work part-time to pay their fees, and an extra obligation could damage their studies or their health.',
  'In addition, community organisations need committed helpers; volunteers who are present only to tick a box may create more work than they save.',
  'In my opinion, universities should strongly encourage community work and reward it with credits, but they should not make it a strict condition for a degree.',
  'A system of options, such as short projects, online mentoring or summer placements, would allow students to contribute in ways that suit their circumstances.',
  'To conclude, although compulsory service has clear advantages for both students and society, a voluntary scheme with real incentives is fairer and is likely to produce more meaningful results for everyone involved in the long term.',
].join(' ');

describe('C4 – Writing: nộp, chấm AI (mock), Upgrade your phrasing (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  let admin: ReturnType<typeof client>;
  let flagBefore: { enabled: boolean; rules: unknown } | null = null;

  async function learner(opts: { pro: boolean; credits?: number }): Promise<{ c: ReturnType<typeof client>; userId: string }> {
    const c = client(app);
    const r = await c.call('POST', '/auth/register', { email: `c4-${uniq()}@example.com`, password: 'Hoc-vien#C4-wR8q', display_name: 'Learner C4', accept_terms: true });
    expect(r.status).toBe(201);
    const me = await c.call('GET', '/me');
    const userId = me.body.id as string;
    if (opts.pro) {
      // Quyền chấm Writing cho cả hai chương trình (promo – không cần đơn hàng); gói "Pro" không subscription → planKind monthly
      for (const program of ['ielts', 'toeic']) {
        await dbs.db.insert(schema.billingEntitlements).values({ userId, programCode: program, featureCode: 'grade_writing', source: 'promo', validFrom: new Date(Date.now() - 60_000), validTo: null });
      }
    }
    if (opts.credits !== undefined) {
      const credits = app.get(CreditService);
      const bal = await credits.balance(userId);
      const [adminRow] = await dbs.db.select({ id: schema.iamUsers.id }).from(schema.iamUsers).where(eq(schema.iamUsers.email, 'admin@allingo.dev'));
      if (opts.credits !== bal) await dbs.db.transaction((tx) => credits.adjust(tx, userId, opts.credits! - bal, { actorId: adminRow!.id, note: 'c4 test' }));
    }
    return { c, userId };
  }

  async function waitGraded(c: ReturnType<typeof client>, id: string) {
    for (let i = 0; i < 50; i++) {
      const r = await c.call('GET', `/submissions/${id}`);
      if (r.body.status === 'graded' || r.body.status === 'failed') return r;
      await new Promise((res) => setTimeout(res, 50));
    }
    throw new Error(`submission ${id} not graded`);
  }

  async function task(c: ReturnType<typeof client>, program: string, taskType: string) {
    const r = await c.call('GET', `/programs/${program}/writing-tasks?task_type=${taskType}`);
    expect(r.status).toBe(200);
    expect(r.body.data.length).toBeGreaterThan(0);
    return r.body.data[0] as { question_id: string; question_version_id: string; task_type: string; word_limit: { min: number }; keywords: string[] };
  }

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    process.env.CATALOG_CACHE_TTL_SECONDS = '0';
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
  });

  it('liệt kê đề theo chương trình (không lộ image_description/answer_key), chi tiết đề', async () => {
    const { c } = await learner({ pro: false });
    const ielts = await c.call('GET', '/programs/ielts/writing-tasks');
    expect(ielts.status).toBe(200);
    const types = new Set(ielts.body.data.map((t: { task_type: string }) => t.task_type));
    expect([...types]).toEqual(expect.arrayContaining(['ielts_task1_academic', 'ielts_task1_general', 'ielts_task2']));
    expect(JSON.stringify(ielts.body)).not.toContain('image_description');
    expect(JSON.stringify(ielts.body)).not.toContain('answer_key');
    const toeic = await c.call('GET', '/programs/toeic/writing-tasks?task_type=toeic_w_q1_5');
    expect(toeic.body.data.every((t: { task_type: string; keywords: string[] }) => t.task_type === 'toeic_w_q1_5' && t.keywords.length === 2)).toBe(true);
    const one = await c.call('GET', `/writing-tasks/${toeic.body.data[0].question_id}`);
    expect(one.status).toBe(200);
    expect(one.body).toMatchObject({ scale: 'points', max_score: 3, my_last: null });
    expect((await c.call('GET', '/writing-tasks/00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });

  it('Free → 403 upgrade; dưới số từ nhận chấm → 400 không tiêu lượt; thiếu credit → 402; dạng chưa hỗ trợ → 400', async () => {
    const free = await learner({ pro: false });
    const t2 = await task(free.c, 'ielts', 'ielts_task2');
    const body = { program: 'ielts', kind: 'writing', prompt_ref_type: 'question', prompt_ref_id: t2.question_version_id, text_body: ESSAY_T2 };
    const r1 = await free.c.call('POST', '/submissions', body);
    expect(r1.status).toBe(403);
    expect(r1.body.error).toMatchObject({ code: 'forbidden', details: { gate: 'grade_writing', upgrade: true } });

    const pro = await learner({ pro: true, credits: 10 });
    const short = await pro.c.call('POST', '/submissions', { ...body, text_body: 'Too short to grade.' });
    expect(short.status).toBe(400);
    expect(short.body.error.details.reason).toBe('text_too_short');
    const poor = await pro.c.call('POST', '/submissions', body);
    expect(poor.status).toBe(402);
    expect(poor.body.error.details).toMatchObject({ required: 60, balance: 10 });
    const speaking = await pro.c.call('POST', '/submissions', { ...body, kind: 'speaking' });
    expect(speaking.status).toBe(400);
    expect(speaking.body.error.details.reason).toBe('unsupported');
    const rows = await dbs.db.select().from(schema.learnSubmissions).where(eq(schema.learnSubmissions.userId, pro.userId));
    expect(rows).toHaveLength(0);
  });

  it('IELTS Task 2: 202 → job → band server tính lại, lỗi định vị, gợi ý ẩn, credit trừ cùng transaction, idempotent, outbox', async () => {
    const { c, userId } = await learner({ pro: true, credits: 500 });
    const t2 = await task(c, 'ielts', 'ielts_task2');
    const body = { program: 'ielts', kind: 'writing', prompt_ref_type: 'question', prompt_ref_id: t2.question_version_id, text_body: ESSAY_T2, time_spent_sec: 1800 };
    const key = `c4-${uniq()}`;
    const r = await c.call('POST', '/submissions', body, { 'idempotency-key': key });
    expect(r.status).toBe(202);
    expect(['queued', 'processing', 'graded']).toContain(r.body.status);
    expect(r.body.prompt).toMatchObject({ task_type: 'ielts_task2', question_version_id: t2.question_version_id });

    const again = await c.call('POST', '/submissions', body, { 'idempotency-key': key });
    expect(again.status).toBe(202);
    expect(again.body.id).toBe(r.body.id);
    const reused = await c.call('POST', '/submissions', { ...body, text_body: `${ESSAY_T2} Extra.` }, { 'idempotency-key': key });
    expect(reused.status).toBe(409);
    expect(reused.body.error.details.reason).toBe('idempotency_key_reused');

    const g = await waitGraded(c, r.body.id);
    expect(g.body.status).toBe('graded');
    expect(g.body.word_count).toBeGreaterThanOrEqual(250);
    expect(g.body.duration_ms).toBe(1_800_000);
    expect(g.body.credits_charged).toBe(60);
    const res = g.body.result;
    expect(res).toMatchObject({ scale: 'band', max_score: 9, is_estimate: true, rubric_code: 'ielts_writing_t2' });
    // Mock: 6 / 6 / 6.5 / 5.5 → trung bình 6.0 (server tính lại theo quy tắc .25/.75)
    expect(res.criterion_scores).toEqual({ task: 6, coherence_cohesion: 6, lexical_resource: 6.5, grammatical_range_accuracy: 5.5 });
    expect(res.overall_score).toBe(6);
    expect(res.weakest_criterion).toBe('grammatical_range_accuracy');
    expect(res.feedback.by_criterion.task.how_to_improve.length).toBeGreaterThan(0);
    const sva = res.errors.find((e: { type: string }) => e.type === 'subject_verb_agreement');
    expect(sva).toBeTruthy();
    expect(ESSAY_T2.slice(sva.span[0], sva.span[1])).toBe('people is');
    expect(sva).toMatchObject({ suggestion_hidden: true, suggestion: null, fix: null });
    expect(res.model_answer_meta.highlights.length).toBeGreaterThanOrEqual(6);
    // D7: hướng dẫn làm bài của tác giả cho đề đã nộp (content.explanation của đề demo)
    expect(g.body.author_explanation?.vi?.length ?? 0).toBeGreaterThan(50);
    expect(g.body.author_explanation?.en?.length ?? 0).toBeGreaterThan(30);

    const credits = app.get(CreditService);
    expect(await credits.balance(userId)).toBe(440);
    const ledger = await dbs.db.select().from(schema.billingCreditLedger).where(and(eq(schema.billingCreditLedger.userId, userId), eq(schema.billingCreditLedger.reason, 'consume')));
    expect(ledger.map((l) => l.delta)).toEqual([-60]);
    const events = await dbs.db.select({ type: schema.opsOutbox.eventType }).from(schema.opsOutbox).where(eq(schema.opsOutbox.aggregateId, r.body.id));
    expect(events.map((e) => e.type).sort()).toEqual(['submission.created', 'submission.graded']);

    // Danh sách: bản tóm tắt (không text/lỗi/bài mẫu); my_last của đề
    const list = await c.call('GET', '/me/submissions?program=ielts&task_type=ielts_task2');
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ id: r.body.id, text_body: null, result: { overall_score: 6, errors: [], model_answer: null }, author_explanation: null, author_model_answer: null });
    const tasks = await c.call('GET', '/programs/ielts/writing-tasks?task_type=ielts_task2');
    expect(tasks.body.data.find((t: { question_id: string }) => t.question_id === t2.question_id).my_last).toMatchObject({ submission_id: r.body.id, overall_score: 6, status: 'graded' });

    // Người khác không xem được
    const other = await learner({ pro: false });
    expect((await other.c.call('GET', `/submissions/${r.body.id}`)).status).toBe(404);
  });

  it('Bài quá ngắn: cờ too_short, TR ≤ 5, confidence low + cảnh báo; làm lại liên kết parent và previous_overall', async () => {
    const { c } = await learner({ pro: true, credits: 500 });
    const t2 = await task(c, 'ielts', 'ielts_task2');
    const shortEssay = ESSAY_T2.split(' ').slice(0, 120).join(' ');
    const r = await c.call('POST', '/submissions', { program: 'ielts', kind: 'writing', prompt_ref_type: 'question', prompt_ref_id: t2.question_version_id, text_body: shortEssay });
    expect(r.status).toBe(202);
    const g = await waitGraded(c, r.body.id);
    expect(g.body.result.flags.too_short).toBe(true);
    expect(g.body.result.criterion_scores.task).toBeLessThanOrEqual(5);
    expect(g.body.result.confidence).toBe('low');
    expect(g.body.result.warnings).toEqual(expect.arrayContaining(['too_short', 'low_confidence']));

    const redo = await c.call('POST', `/submissions/${r.body.id}/redo`, { text_body: ESSAY_T2 });
    expect(redo.status).toBe(202);
    expect(redo.body.parent_submission_id).toBe(r.body.id);
    const g2 = await waitGraded(c, redo.body.id);
    expect(g2.body.result.previous_overall).toBe(g.body.result.overall_score);
    expect(g2.body.result.overall_score).toBeGreaterThan(g.body.result.overall_score);
  });

  it('Upgrade your phrasing: not_yet giữ ẩn gợi ý; fixed lộ gợi ý; trừ credit 2; ghi phrasing_fixes', async () => {
    const { c, userId } = await learner({ pro: true, credits: 500 });
    const t2 = await task(c, 'ielts', 'ielts_task2');
    const r = await c.call('POST', '/submissions', { program: 'ielts', kind: 'writing', prompt_ref_type: 'question', prompt_ref_id: t2.question_version_id, text_body: ESSAY_T2 });
    const g = await waitGraded(c, r.body.id);
    const err = g.body.result.errors.find((e: { type: string }) => e.type === 'subject_verb_agreement');
    const url = `/grading-results/${g.body.result.id}/phrasing-fixes`;

    const bad = await c.call('POST', url, { error_index: err.index, user_rewrite: 'Many people is convinced that universities should require students to complete unpaid community work before they graduate.' });
    expect(bad.status).toBe(200);
    expect(bad.body).toMatchObject({ verdict: 'not_yet', suggestion: null, attempts: 1 });
    expect(bad.body.remaining_today).toBe(49);
    const good = await c.call('POST', url, { error_index: err.index, user_rewrite: 'Many people are convinced that universities should require community work.' });
    expect(good.body).toMatchObject({ verdict: 'fixed', suggestion: 'people are', attempts: 2 });
    expect((await c.call('POST', url, { error_index: 99, user_rewrite: 'x' })).status).toBe(400);

    const after = await c.call('GET', `/submissions/${r.body.id}`);
    const e2 = after.body.result.errors.find((e: { index: number }) => e.index === err.index);
    expect(e2).toMatchObject({ suggestion_hidden: false, suggestion: 'people are', fix: { verdict: 'fixed', attempts: 2 } });
    expect(await app.get(CreditService).balance(userId)).toBe(500 - 60 - 2 - 2);
    const fixes = await dbs.db.select().from(schema.learnPhrasingFixes).where(eq(schema.learnPhrasingFixes.gradingResultId, g.body.result.id));
    expect(fixes.map((f) => f.verdict)).toEqual(['not_yet', 'fixed']);
  });

  it('TOEIC Q1–5: đủ 2 từ khoá → 3/3, credit 5/câu; Q8 dưới 150 từ bị trần ≤ 2', async () => {
    const { c, userId } = await learner({ pro: true, credits: 100 });
    const q1 = await task(c, 'toeic', 'toeic_w_q1_5');
    const sentence = `The woman is ${q1.keywords[0]}ing a ${q1.keywords[1]} beside the office window.`;
    const r = await c.call('POST', '/submissions', { program: 'toeic', kind: 'writing', prompt_ref_type: 'question', prompt_ref_id: q1.question_version_id, text_body: sentence });
    expect(r.status).toBe(202);
    const g = await waitGraded(c, r.body.id);
    expect(g.body.result).toMatchObject({ scale: 'points', max_score: 3, overall_score: 3, criterion_scores: { score: 3 } });
    expect(g.body.credits_charged).toBe(5);
    expect(await app.get(CreditService).balance(userId)).toBe(95);

    const q8 = await task(c, 'toeic', 'toeic_w_q8');
    const r8 = await c.call('POST', '/submissions', { program: 'toeic', kind: 'writing', prompt_ref_type: 'question', prompt_ref_id: q8.question_version_id, text_body: ESSAY_T2.split(' ').slice(0, 100).join(' ') });
    const g8 = await waitGraded(c, r8.body.id);
    expect(g8.body.result.overall_score).toBeLessThanOrEqual(2);
    expect(g8.body.result.warnings).toContain('too_short');
  });

  it('AI lỗi mọi model → failed (ai_failed), không trừ credit, hoàn quota; Exam Mode → 403', async () => {
    const { c, userId } = await learner({ pro: true, credits: 200 });
    const t2 = await task(c, 'ielts', 'ielts_task2');
    const router = app.get(ModelRouter);
    const original = router.mock;
    router.setAdapter('mock', new MockProvider({ failTaskCodes: new Set(['grade_writing_ielts']) }));
    try {
      const r = await c.call('POST', '/submissions', { program: 'ielts', kind: 'writing', prompt_ref_type: 'question', prompt_ref_id: t2.question_version_id, text_body: ESSAY_T2 });
      expect(r.status).toBe(202);
      const g = await waitGraded(c, r.body.id);
      expect(g.body).toMatchObject({ status: 'failed', error_code: 'ai_failed', result: null, credits_charged: null });
    } finally {
      router.setAdapter('mock', original);
    }
    expect(await app.get(CreditService).balance(userId)).toBe(200);
    const failed = await dbs.db.select({ type: schema.opsOutbox.eventType }).from(schema.opsOutbox).where(eq(schema.opsOutbox.eventType, 'submission.failed'));
    expect(failed.length).toBeGreaterThan(0);

    // Exam Mode: attempt exam in_progress → nộp Writing và phrasing-fix bị khoá
    const sets = await c.call('GET', '/programs/toeic/test-sets?kind=full');
    // Chọn đích danh đề Reading: danh sách xếp theo id ngẫu nhiên, đề Speaking đầy đủ cần thêm quyền grade_speaking (403)
    const reading = sets.body.data.find((t: { code: string }) => t.code === 'toeic-reading-full-01');
    const attempt = await c.call('POST', '/attempts', { program: 'toeic', test_set_id: reading.id, mode: 'exam' });
    expect(attempt.status).toBe(201);
    const locked = await c.call('POST', '/submissions', { program: 'ielts', kind: 'writing', prompt_ref_type: 'question', prompt_ref_id: t2.question_version_id, text_body: ESSAY_T2 });
    expect(locked.status).toBe(403);
    expect(locked.body.error.code).toBe('exam_mode_locked');
    await c.call('POST', `/attempts/${attempt.body.id}/submit`, {});
    const rows = await dbs.db.select().from(schema.learnSubmissions).where(and(eq(schema.learnSubmissions.userId, userId), eq(schema.learnSubmissions.status, 'graded')));
    expect(rows).toHaveLength(0);
  });

  it('Dữ liệu cá nhân: xoá theo yêu cầu (cascade) và vòng đời expires_at (giữ bài làm lại còn hạn)', async () => {
    const { c, userId } = await learner({ pro: true, credits: 500 });
    const t2 = await task(c, 'ielts', 'ielts_task2');
    const r = await c.call('POST', '/submissions', { program: 'ielts', kind: 'writing', prompt_ref_type: 'question', prompt_ref_id: t2.question_version_id, text_body: ESSAY_T2 });
    await waitGraded(c, r.body.id);
    const redo = await c.call('POST', `/submissions/${r.body.id}/redo`, { text_body: ESSAY_T2 });
    await waitGraded(c, redo.body.id);
    const [row] = await dbs.db.select({ expiresAt: schema.learnSubmissions.expiresAt, createdAt: schema.learnSubmissions.createdAt }).from(schema.learnSubmissions).where(eq(schema.learnSubmissions.id, r.body.id));
    // Không có subscription Pro thật → Free 90 ngày (UploadsService.retentionDays)
    expect(Math.round((row!.expiresAt!.getTime() - row!.createdAt.getTime()) / 86_400_000)).toBeGreaterThanOrEqual(90);

    const svc = app.get(SubmissionsService);
    await dbs.db.update(schema.learnSubmissions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.learnSubmissions.id, r.body.id));
    expect((await svc.purgeExpired(new Date())).deleted).toBeGreaterThanOrEqual(1);
    expect((await c.call('GET', `/submissions/${r.body.id}`)).status).toBe(404);
    const kept = await c.call('GET', `/submissions/${redo.body.id}`);
    expect(kept.status).toBe(200);
    expect(kept.body.parent_submission_id).toBeNull();

    expect(await svc.purgeUser(userId)).toBe(1);
    expect((await c.call('GET', `/submissions/${redo.body.id}`)).status).toBe(404);
  });

  it('Đợt 1 – dàn ý của tôi (S176): lưu + trả về, làm lại kèm dàn ý mới; dàn ý rỗng → 400; Speaking không nhận dàn ý', async () => {
    const { c, userId } = await learner({ pro: true, credits: 500 });
    const t2 = await task(c, 'ielts', 'ielts_task2');
    const body = { program: 'ielts', kind: 'writing', prompt_ref_type: 'question', prompt_ref_id: t2.question_version_id, text_body: ESSAY_T2 };
    expect((await c.call('POST', '/submissions', { ...body, outline: { main_points: [] } })).status).toBe(400);
    const outline = { thesis: 'Encourage but do not require community work', main_points: ['benefits for students', 'resentment if forced'], conclusion: 'voluntary scheme with incentives' };
    const r = await c.call('POST', '/submissions', { ...body, outline });
    expect(r.status).toBe(202);
    expect(r.body.outline).toEqual(outline);
    const done = await waitGraded(c, r.body.id as string);
    expect(done.body).toMatchObject({ status: 'graded', outline });
    const [row] = await dbs.db.select().from(schema.learnSubmissions).where(eq(schema.learnSubmissions.id, r.body.id as string));
    expect(row!.outline).toEqual(outline);
    // Danh sách (tóm tắt) không trả dàn ý
    const hist = await c.call('GET', '/me/submissions?kind=writing');
    expect(hist.body.data.find((x: { id: string }) => x.id === r.body.id).outline).toBeNull();

    const redo = await c.call('POST', `/submissions/${r.body.id}/redo`, { text_body: ESSAY_T2, outline: { thesis: 'Make it optional' } });
    expect(redo.status).toBe(202);
    expect(redo.body.outline).toEqual({ thesis: 'Make it optional', main_points: [] });
    const plain = await c.call('POST', `/submissions/${r.body.id}/redo`, { text_body: ESSAY_T2 });
    expect(plain.body.outline).toBeNull();

    const sp = await c.call('POST', '/submissions', { program: 'ielts', kind: 'speaking', prompt_ref_type: 'question', prompt_ref_id: t2.question_version_id, recording_id: '00000000-0000-4000-8000-000000000001', outline });
    expect(sp.status).toBe(400);
    expect(await dbs.db.select().from(schema.learnSubmissions).where(eq(schema.learnSubmissions.userId, userId))).toHaveLength(3);
  });
});
