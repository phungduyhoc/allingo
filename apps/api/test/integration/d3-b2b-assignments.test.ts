import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { MailerService } from '../../src/shared/notify/mailer.service.js';
import { bootTestApp, client } from './setup.js';

const uniq = () => Math.random().toString(36).slice(2, 8);
const PASSWORD = 'Allingo@2026';
const ESSAY = Array.from({ length: 14 }, (_, i) => `Point ${i + 1}: working from home saves time and money, although some people miss talking with their colleagues every day.`).join(' ');

/**
 * Đợt 3 – giao bài & báo cáo lớp (API chạy bằng allingo_app – RLS thật): kiểm tham chiếu (đã phát hành, đúng loại, cùng chương
 * trình), học viên thấy bài ở /me/assignments + thông báo, tự hoàn thành từ attempt.graded (đề luyện) và submission.graded (Writing
 * lẻ), báo cáo lớp JSON + CSV, quyền (học viên không xem báo cáo).
 */
describe('Đợt 3 – giao bài, tự hoàn thành, báo cáo lớp (integration, vai trò allingo_app)', () => {
  let app: NestFastifyApplication;
  let mailer: MailerService;

  async function user(prefix: string) {
    const c = client(app);
    const email = `${prefix}-${uniq()}@school.example`;
    expect((await c.call('POST', '/auth/register', { email, password: 'Hoc-vien#D3-qT7n', display_name: `D3 ${prefix}`, accept_terms: true })).status).toBe(201);
    return { c, email, id: (await c.call('GET', '/me')).body.id as string };
  }
  const tokenFor = (email: string) => /org-invites\/([A-Za-z0-9_-]{20,})/.exec(mailer.lastTo(email)!.text)![1]!;

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    process.env.CATALOG_CACHE_TTL_SECONDS = '0';
    app = await bootTestApp({ appRole: true });
    mailer = app.get(MailerService);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('giao đề luyện + Writing + bài học → học viên hoàn thành → báo cáo + CSV', async () => {
    const owner = await user('owner');
    const orgId = (await owner.c.call('POST', '/orgs', { name: `Trường giao bài ${uniq()}`, type: 'school' })).body.id as string;
    const classId = (await owner.c.call('POST', `/orgs/${orgId}/classes`, { name: 'TOEIC sáng', program: 'toeic', teacher_user_id: owner.id })).body.id as string;
    const admin = client(app);
    expect((await admin.call('POST', '/auth/login', { email: 'admin@allingo.dev', password: PASSWORD })).status).toBe(200);
    expect((await admin.call('POST', `/admin/orgs/${orgId}/seats`, { seats: 5, valid_to: new Date(Date.now() + 30 * 86_400_000).toISOString(), note: 'HĐ-02' })).status).toBe(200);
    const learner = await user('learner');
    expect((await owner.c.call('POST', `/classes/${classId}/members`, { emails: [learner.email] })).status).toBe(201);
    expect((await learner.c.call('POST', `/org-invites/${tokenFor(learner.email)}/accept`, {})).status).toBe(200);

    // Nội dung tham chiếu: đề luyện Part (TOEIC), đề Writing lẻ, bài học
    const sets = (await learner.c.call('GET', '/programs/toeic/test-sets?limit=100')).body.data as Array<{ id: string; kind: string }>;
    const drill = sets.find((s) => s.kind === 'part_drill')!;
    const full = sets.find((s) => s.kind === 'full')!;
    const writing = (await learner.c.call('GET', '/programs/toeic/writing-tasks?task_type=toeic_w_q8')).body.data[0] as { question_id: string; question_version_id: string };
    const lesson = (await learner.c.call('GET', '/lessons?program=toeic')).body.data[0] as { id: string };
    const ieltsSet = ((await learner.c.call('GET', '/programs/ielts/test-sets?limit=100')).body.data as Array<{ id: string }>)[0]!;

    // Tham chiếu sai → 400 invalid_ref (không tồn tại / sai loại / khác chương trình)
    const bad = async (body: Record<string, unknown>) => {
      const r = await owner.c.call('POST', `/classes/${classId}/assignments`, { title: 'x', ...body });
      expect(r.status, JSON.stringify(body)).toBe(400);
      return r.body.error.details.reason;
    };
    expect(await bad({ task_type: 'part_drill', ref_type: 'test_set', ref_id: '00000000-0000-4000-8000-000000000000' })).toBe('invalid_ref');
    expect(await bad({ task_type: 'part_drill', ref_type: 'test_set', ref_id: full.id })).toBe('invalid_ref');
    expect(await bad({ task_type: 'full_test', ref_type: 'test_set', ref_id: ieltsSet.id })).toBe('invalid_ref');
    expect(await bad({ task_type: 'speaking', ref_type: 'question', ref_id: writing.question_id })).toBe('invalid_ref');
    expect((await owner.c.call('POST', `/classes/${classId}/assignments`, { title: 'x', task_type: 'lesson', ref_type: 'test_set', ref_id: drill.id })).status).toBe(400);

    const due = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const a1 = await owner.c.call('POST', `/classes/${classId}/assignments`, { title: 'Luyện Part 5', task_type: 'part_drill', ref_type: 'test_set', ref_id: drill.id, due_at: due });
    expect(a1.status).toBe(201);
    expect(a1.body).toMatchObject({ learner_count: 1, completed_count: 0, due_at: due });
    expect((await owner.c.call('POST', `/classes/${classId}/assignments`, { title: 'Viết luận Q8', task_type: 'writing', ref_type: 'question', ref_id: writing.question_id })).status).toBe(201);
    expect((await owner.c.call('POST', `/classes/${classId}/assignments`, { title: 'Bài học Part 5', task_type: 'lesson', ref_type: 'lesson', ref_id: lesson.id })).status).toBe(201);
    // Học viên không giao bài được
    expect((await learner.c.call('POST', `/classes/${classId}/assignments`, { title: 'x', task_type: 'lesson', ref_type: 'lesson', ref_id: lesson.id })).status).toBe(403);

    // Học viên thấy 3 bài đang chờ + thông báo in-app
    const mine = await learner.c.call('GET', '/me/assignments');
    expect(mine.status).toBe(200);
    expect(mine.body.data.map((a: { title: string; status: string }) => [a.title, a.status]).sort()).toEqual([
      ['Bài học Part 5', 'pending'],
      ['Luyện Part 5', 'pending'],
      ['Viết luận Q8', 'pending'],
    ]);
    expect(mine.body.data[0]).toMatchObject({ class: { id: classId }, org: { id: orgId }, program: 'toeic' });
    const notes = await learner.c.call('GET', '/me/notifications');
    expect(JSON.stringify(notes.body)).toContain('b2b.assignment_new');

    // Hoàn thành đề luyện (attempt.graded) và bài Writing lẻ (submission.graded)
    const att = await learner.c.call('POST', '/attempts', { program: 'toeic', test_set_id: drill.id, mode: 'practice' });
    expect(att.status).toBe(201);
    expect((await learner.c.call('POST', `/attempts/${att.body.id}/submit`, {})).status).toBe(200);
    const sub = await learner.c.call('POST', '/submissions', { program: 'toeic', kind: 'writing', prompt_ref_type: 'question', prompt_ref_id: writing.question_version_id, text_body: ESSAY, time_spent_sec: 600 }, { 'idempotency-key': `d3-${uniq()}` });
    expect(sub.status).toBe(202);
    let done: Array<{ title: string; status: string; result: Record<string, unknown> | null }> = [];
    for (let i = 0; i < 100; i++) {
      done = (await learner.c.call('GET', '/me/assignments?status=done')).body.data;
      if (done.length >= 2) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(done.map((d) => d.title).sort()).toEqual(['Luyện Part 5', 'Viết luận Q8']);
    expect(done.find((d) => d.title === 'Luyện Part 5')!.result).toMatchObject({ attempt_id: att.body.id });
    expect((await learner.c.call('GET', '/me/assignments?status=pending')).body.data.map((d: { title: string }) => d.title)).toEqual(['Bài học Part 5']);
    const list = await owner.c.call('GET', `/classes/${classId}/assignments`);
    expect(list.body.data.find((a: { title: string }) => a.title === 'Luyện Part 5')).toMatchObject({ completed_count: 1, learner_count: 1 });

    // Báo cáo lớp: 2/3 bài, có lượt làm; CSV có BOM + tiêu đề cột; học viên không xem được
    const rep = await owner.c.call('GET', `/classes/${classId}/report`);
    expect(rep.status).toBe(200);
    expect(rep.body.summary).toMatchObject({ learners: 1, assignments: 3, avg_completion: 66.7, active_learners: 1 });
    expect(rep.body.learners[0]).toMatchObject({ user_id: learner.id, assignments_done: 2, assignments_total: 3, completion_rate: 66.7 });
    expect(rep.body.learners[0].attempts).toBeGreaterThanOrEqual(1);
    const csv = await owner.c.call('GET', `/classes/${classId}/report?format=csv`);
    expect(csv.status).toBe(200);
    expect(String(csv.headers['content-type'])).toContain('text/csv');
    expect(csv.raw.startsWith('﻿user_id,display_name,assignments_done')).toBe(true);
    expect(csv.raw).toContain(learner.id);
    expect((await learner.c.call('GET', `/classes/${classId}/report`)).status).toBe(403);
    expect((await owner.c.call('GET', `/classes/${classId}/report?from=2026-12-01&to=2026-01-01`)).status).toBe(400);
  });
});
