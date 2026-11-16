import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { addDays, localDate } from '@allingo/planner';
import { bootTestApp, client } from './setup.js';
import { DbService } from '../../src/shared/db/db.module.js';

const uniq = () => Math.random().toString(36).slice(2, 8);

const mcq = (stem: string, correct: string) => ({
  question: {
    type: 'mcq_single',
    stem,
    options: ['A', 'B', 'C', 'D'].map((key) => ({ key, text: `option ${key}` })),
    answer_key: { correct },
    explanation: { vi: `Giải thích: ${correct}`, en: `Explanation: ${correct}` },
    tags: [],
  },
});

/**
 * Đợt 1 – bài học từng bước: GET /lessons (cursor, khoá theo gói, tiến độ), GET /lessons/{id} (chỉ published, bước check không lộ
 * đáp án, loại bước cũ text → teach), POST /lessons/{id}/steps/{n}/complete (tuần tự 409, check bắt buộc answer + chấm, % đúng lần
 * đầu, bước cuối → completed + outbox lesson.completed + XP 30 một lần + lộ trình tự xong task bài học).
 */
describe('Đợt 1 – bài học từng bước (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  let freeLesson: string;
  let paidLesson: string;
  let draftLesson: string;

  async function learner(features: string[] = []) {
    const c = client(app);
    expect((await c.call('POST', '/auth/register', { email: `d1l-${uniq()}@example.com`, password: 'Hoc-vien#D1-qT7n', display_name: 'Learner D1', accept_terms: true })).status).toBe(201);
    const userId = (await c.call('GET', '/me')).body.id as string;
    for (const featureCode of features) await dbs.db.insert(schema.billingEntitlements).values({ userId, programCode: 'toeic', featureCode, source: 'promo', validFrom: new Date(Date.now() - 60_000), validTo: null });
    return { c, userId };
  }

  async function lesson(opts: { isFree: boolean; status: 'published' | 'draft'; steps: Array<{ type: string; content: unknown }> }) {
    const tag = uniq();
    const [l] = await dbs.db
      .insert(schema.catalogLessons)
      .values({ programCode: 'toeic', kind: 'grammar', title: { vi: `Bài thử ${tag}`, en: `Test lesson ${tag}` }, summary: { vi: 'Tóm tắt', en: 'Summary' }, estMinutes: 8, isFree: opts.isFree, sortOrder: 900, status: opts.status, source: 'human' })
      .returning({ id: schema.catalogLessons.id });
    // sort_order chừa khoảng (10, 20…) – step_no vẫn là vị trí 1-based
    await dbs.db.insert(schema.catalogLessonSteps).values(opts.steps.map((s, i) => ({ lessonId: l!.id, sortOrder: (i + 1) * 10, stepType: s.type, content: s.content as Record<string, unknown> })));
    return l!.id;
  }

  beforeAll(async () => {
    process.env.CATALOG_CACHE_TTL_SECONDS = '0';
    app = await bootTestApp();
    dbs = app.get(DbService);
    freeLesson = await lesson({
      isFree: true,
      status: 'published',
      steps: [
        { type: 'text', content: { vi: '## Học', en: '## Learn' } },
        { type: 'check', content: mcq('Câu 1 ____', 'B') },
        { type: 'practice', content: { question_ids: [] } },
        { type: 'check', content: mcq('Câu 2 ____', 'C') },
      ],
    });
    paidLesson = await lesson({ isFree: false, status: 'published', steps: [{ type: 'teach', content: { vi: 'Pro', en: 'Pro' } }] });
    draftLesson = await lesson({ isFree: true, status: 'draft', steps: [{ type: 'teach', content: { vi: 'Nháp', en: 'Draft' } }] });
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('khách: danh sách chỉ bản published (cursor), khoá = !is_free; chi tiết không lộ đáp án bước check; nháp → 404', async () => {
    const anon = client(app);
    const all = await anon.call('GET', '/lessons?program=toeic&limit=100');
    expect(all.status).toBe(200);
    const byId = new Map((all.body.data as Array<{ id: string }>).map((l) => [l.id, l]));
    expect(byId.get(freeLesson)).toMatchObject({ program: 'toeic', kind: 'grammar', is_free: true, locked: false, progress: null, step_count: 4 });
    expect(byId.get(paidLesson)).toMatchObject({ is_free: false, locked: true });
    expect(byId.has(draftLesson)).toBe(false);
    // cursor
    const p1 = await anon.call('GET', '/lessons?program=toeic&limit=1');
    expect(p1.body.data).toHaveLength(1);
    if (all.body.data.length > 1) {
      expect(p1.body.next_cursor).toEqual(expect.any(String));
      const p2 = await anon.call('GET', `/lessons?program=toeic&limit=1&cursor=${encodeURIComponent(p1.body.next_cursor)}`);
      expect(p2.body.data[0].id).not.toBe(p1.body.data[0].id);
    }

    const d = await anon.call('GET', `/lessons/${freeLesson}`);
    expect(d.status).toBe(200);
    expect(d.body.steps.map((s: { step_no: number; step_type: string }) => [s.step_no, s.step_type])).toEqual([[1, 'teach'], [2, 'check'], [3, 'practice'], [4, 'check']]);
    const q = d.body.steps[1].content.question;
    expect(q).toMatchObject({ type: 'mcq_single', stem: 'Câu 1 ____' });
    expect(q.answer_key).toBeUndefined();
    expect(q.explanation).toBeUndefined();
    expect(d.body.progress).toBeNull();
    expect((await anon.call('GET', `/lessons/${draftLesson}`)).status).toBe(404);
    // Hoàn thành bước cần đăng nhập
    expect((await anon.call('POST', `/lessons/${freeLesson}/steps/1/complete`, {})).status).toBe(401);
  });

  it('làm tuần tự: 409 khi nhảy bước; check bắt buộc answer + chấm; bước cuối → completed, outbox, XP 30 một lần, task lộ trình tự xong', async () => {
    const { c, userId } = await learner();
    // Lộ trình có task bài học trỏ tới bài này (gắn vào task đầu của hôm nay)
    const plan = await c.call('POST', '/me/plan', { program: 'toeic', target_score: 650, exam_date: addDays(localDate(Date.now(), 'Asia/Ho_Chi_Minh'), 56), weekly_minutes: 300, study_days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], reminder_time: '19:00', timezone: 'Asia/Ho_Chi_Minh' });
    expect(plan.status).toBe(201);
    const today = (await c.call('GET', '/me/plan/today?program=toeic')).body;
    const taskId = today.tasks[0].id as string;
    await dbs.db.update(schema.learnPlanTasks).set({ refType: 'lesson', refId: freeLesson, taskType: 'grammar', status: 'pending' }).where(eq(schema.learnPlanTasks.id, taskId));

    const skip = await c.call('POST', `/lessons/${freeLesson}/steps/2/complete`, { answer: { type: 'mcq_single', selected: 'B' } });
    expect(skip.status).toBe(409);
    expect(skip.body.error.details).toMatchObject({ reason: 'step_out_of_order', current_step: 1 });

    const s1 = await c.call('POST', `/lessons/${freeLesson}/steps/1/complete`, {});
    expect(s1.status).toBe(200);
    expect(s1.body).toMatchObject({ step_no: 1, done: true, result: null, next_step: 2, lesson_completed: false, xp_earned: 0, progress: { status: 'in_progress', current_step: 2, score: null } });

    expect((await c.call('POST', `/lessons/${freeLesson}/steps/2/complete`, {})).body.error.details).toMatchObject({ reason: 'answer_required' });
    expect((await c.call('POST', `/lessons/${freeLesson}/steps/2/complete`, { answer: { type: 'fill_blank', blanks: { '1': 'x' } } })).body.error.details).toMatchObject({ reason: 'answer_type_mismatch' });
    // Sai vẫn sang bước sau; đáp án + giải thích chỉ có ở đây
    const s2 = await c.call('POST', `/lessons/${freeLesson}/steps/2/complete`, { answer: { type: 'mcq_single', selected: 'A' } });
    expect(s2.body).toMatchObject({ result: { correct: false, correct_answer: 'B', explanation: { vi: 'Giải thích: B' } }, next_step: 3, progress: { current_step: 3, score: 0 } });
    // Trả lời lại bước đã xong → không đổi điểm
    const again = await c.call('POST', `/lessons/${freeLesson}/steps/2/complete`, { answer: { type: 'mcq_single', selected: 'B' } });
    expect(again.body).toMatchObject({ result: { correct: true }, progress: { current_step: 3, score: 0 } });
    expect((await c.call('POST', `/lessons/${freeLesson}/steps/3/complete`, {})).body).toMatchObject({ next_step: 4 });
    const last = await c.call('POST', `/lessons/${freeLesson}/steps/4/complete`, { answer: { type: 'mcq_single', selected: 'C' } });
    expect(last.body).toMatchObject({ lesson_completed: true, xp_earned: 30, next_step: null, result: { correct: true }, progress: { status: 'completed', current_step: 5, score: 50 } });
    expect(last.body.progress.completed_at).toEqual(expect.any(String));
    // Bước cuối lần nữa → idempotent
    expect((await c.call('POST', `/lessons/${freeLesson}/steps/4/complete`, { answer: { type: 'mcq_single', selected: 'C' } })).body).toMatchObject({ lesson_completed: false, xp_earned: 0 });

    const events = await dbs.db.select().from(schema.opsOutbox).where(and(eq(schema.opsOutbox.eventType, 'lesson.completed'), eq(schema.opsOutbox.aggregateId, freeLesson)));
    expect(events.filter((e) => (e.payload as { user_id?: string }).user_id === userId)).toHaveLength(1);
    const xp = await dbs.db.select().from(schema.learnXpEvents).where(and(eq(schema.learnXpEvents.userId, userId), eq(schema.learnXpEvents.kind, 'lesson_completed')));
    expect(xp).toHaveLength(1);
    expect(xp[0]).toMatchObject({ amount: 30, refType: 'lesson', refId: freeLesson });

    // Chi tiết + danh sách: mọi bước done, tiến độ completed
    const d = (await c.call('GET', `/lessons/${freeLesson}`)).body;
    expect(d.steps.every((s: { done: boolean }) => s.done)).toBe(true);
    expect(d.progress).toMatchObject({ status: 'completed', score: 50 });
    const listed = ((await c.call('GET', '/lessons?program=toeic&limit=100')).body.data as Array<{ id: string; progress: unknown }>).find((l) => l.id === freeLesson);
    expect(listed?.progress).toMatchObject({ status: 'completed' });

    // lesson.completed (local, cùng process) → task lộ trình tự xong
    let task: typeof schema.learnPlanTasks.$inferSelect | undefined;
    for (let i = 0; i < 40; i++) {
      [task] = await dbs.db.select().from(schema.learnPlanTasks).where(eq(schema.learnPlanTasks.id, taskId));
      if (task?.status === 'done') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(task).toMatchObject({ status: 'done' });
    expect(task!.resultRef).toMatchObject({ lesson_id: freeLesson, source: 'auto' });
  });

  it('bài trả phí: Free → locked + nội dung rỗng + 403 upgrade; Pro mở được', async () => {
    const free = await learner();
    const d = (await free.c.call('GET', `/lessons/${paidLesson}`)).body;
    expect(d).toMatchObject({ locked: true });
    expect(d.steps[0].content).toEqual({});
    const r = await free.c.call('POST', `/lessons/${paidLesson}/steps/1/complete`, {});
    expect(r.status).toBe(403);
    expect(r.body.error.details).toMatchObject({ feature: 'lesson', upgrade: true });

    const pro = await learner(['full_test', 'ai_explain']);
    const pd = (await pro.c.call('GET', `/lessons/${paidLesson}`)).body;
    expect(pd).toMatchObject({ locked: false });
    expect(pd.steps[0].content).toMatchObject({ vi: 'Pro' });
    expect((await pro.c.call('POST', `/lessons/${paidLesson}/steps/1/complete`, {})).body).toMatchObject({ lesson_completed: true, xp_earned: 30 });
    expect((await pro.c.call('POST', `/lessons/${paidLesson}/steps/9/complete`, {})).status).toBe(404);
  });
});
