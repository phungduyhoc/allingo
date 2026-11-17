import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { sql } from 'drizzle-orm';
import { MailerService } from '../../src/shared/notify/mailer.service.js';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const uniq = () => Math.random().toString(36).slice(2, 8);
const PASSWORD = 'Allingo@2026';

/**
 * Đợt 3 – B2B: API chạy bằng vai trò DB `allingo_app` (NOBYPASSRLS – như production) nên policy RLS có hiệu lực thật. Tổ chức →
 * mời giáo viên (email + chấp nhận) → lớp → ghế (admin hệ thống cấp theo hợp đồng) → mời học viên (kiểm ghế) → chấp nhận (quyền
 * theo ghế) → cấp credit từ quỹ → gỡ học viên (thu hồi quyền); cô lập giữa hai tổ chức; org_admin cuối không gỡ được.
 */
describe('Đợt 3 – B2B tổ chức, lời mời, ghế, RLS (integration, vai trò allingo_app)', () => {
  let app: NestFastifyApplication;
  let mailer: MailerService;

  async function user(prefix: string) {
    const c = client(app);
    const email = `${prefix}-${uniq()}@school.example`;
    expect((await c.call('POST', '/auth/register', { email, password: 'Hoc-vien#D3-qT7n', display_name: `D3 ${prefix}`, accept_terms: true })).status).toBe(201);
    const id = (await c.call('GET', '/me')).body.id as string;
    return { c, email, id };
  }

  /** Token trong liên kết của email mời gần nhất */
  function tokenFor(email: string): string {
    const m = mailer.lastTo(email);
    expect(m, `mail to ${email}`).toBeTruthy();
    const t = /org-invites\/([A-Za-z0-9_-]{20,})/.exec(m!.text);
    expect(t).toBeTruthy();
    return t![1]!;
  }

  beforeAll(async () => {
    process.env.JOBS_INLINE = 'true';
    app = await bootTestApp({ appRole: true });
    mailer = app.get(MailerService);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('API chạy bằng vai trò không BYPASSRLS', async () => {
    const [r] = (await app.get(DbService).db.execute(sql`select current_user as u, (select rolbypassrls from pg_roles where rolname = current_user) as bypass`)) as unknown as Array<{ u: string; bypass: boolean }>;
    expect(r).toEqual({ u: 'allingo_app', bypass: false });
  });

  it('tổ chức → giáo viên → lớp → ghế → học viên → credit → gỡ học viên; cô lập tổ chức', async () => {
    const owner = await user('owner');
    const created = await owner.c.call('POST', '/orgs', { name: `Trường D3 ${uniq()}`, type: 'school' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ my_role: 'org_admin', seats: 0, seats_used: 0, credits: 0 });
    const orgId = created.body.id as string;
    expect((await owner.c.call('GET', '/me/orgs')).body.data).toEqual([expect.objectContaining({ org: expect.objectContaining({ id: orgId }), role: 'org_admin' })]);

    // Giáo viên: mời bằng email → đăng ký → chấp nhận
    const teacher = await user('teacher');
    const ti = await owner.c.call('POST', `/orgs/${orgId}/members`, { emails: [teacher.email], role: 'teacher' });
    expect(ti.status).toBe(201);
    expect(ti.body.invited).toHaveLength(1);
    const tView = await teacher.c.call('GET', `/org-invites/${tokenFor(teacher.email)}`);
    expect(tView.body).toMatchObject({ role: 'teacher', status: 'pending', email_matches: true });
    expect((await teacher.c.call('POST', `/org-invites/${tokenFor(teacher.email)}/accept`, {})).body).toMatchObject({ role: 'teacher', org: { id: orgId } });
    // Mời lại người đã là giáo viên → bỏ qua
    expect((await owner.c.call('POST', `/orgs/${orgId}/members`, { emails: [teacher.email], role: 'teacher' })).body.skipped).toEqual([{ email: teacher.email, reason: 'already_member' }]);

    // Lớp do giáo viên phụ trách; giáo viên không tạo lớp được
    const cls = await owner.c.call('POST', `/orgs/${orgId}/classes`, { name: 'TOEIC 650+', program: 'toeic', teacher_user_id: teacher.id });
    expect(cls.status).toBe(201);
    expect(cls.body).toMatchObject({ program: 'toeic', teacher: { id: teacher.id }, member_count: 0 });
    const classId = cls.body.id as string;
    expect((await teacher.c.call('POST', `/orgs/${orgId}/classes`, { name: 'x' })).status).toBe(403);
    expect((await teacher.c.call('GET', `/orgs/${orgId}/classes`)).body.data.map((c: { id: string }) => c.id)).toEqual([classId]);

    // Chưa có ghế → mời học viên 409 seats_exhausted
    const l1 = await user('learner1');
    const l2 = await user('learner2');
    const noSeat = await teacher.c.call('POST', `/classes/${classId}/members`, { emails: [l1.email] });
    expect(noSeat.status).toBe(409);
    expect(noSeat.body.error.details).toMatchObject({ reason: 'seats_exhausted', seats: 0 });

    // Admin hệ thống cấp 2 ghế + 500 credit cho quỹ (người thường gọi → 403)
    expect((await owner.c.call('POST', `/admin/orgs/${orgId}/seats`, { seats: 2, valid_to: new Date(Date.now() + 30 * 86_400_000).toISOString(), note: 'HĐ-01' })).status).toBe(403);
    const admin = client(app);
    expect((await admin.call('POST', '/auth/login', { email: 'admin@allingo.dev', password: PASSWORD })).status).toBe(200);
    const seats = await admin.call('POST', `/admin/orgs/${orgId}/seats`, { seats: 2, valid_to: new Date(Date.now() + 30 * 86_400_000).toISOString(), credits: 500, note: 'HĐ-01' });
    expect(seats.status).toBe(200);
    expect(seats.body).toMatchObject({ seats: 2, credits: 500, members: 2, learners: 0 });
    expect((await admin.call('GET', `/admin/orgs?q=${encodeURIComponent('Trường D3')}`)).body.data.some((o: { id: string }) => o.id === orgId)).toBe(true);

    // 3 email > 2 ghế → 409; 2 email → mời được (giáo viên lớp)
    expect((await teacher.c.call('POST', `/classes/${classId}/members`, { emails: [l1.email, l2.email, `x-${uniq()}@school.example`] })).status).toBe(409);
    const inv = await teacher.c.call('POST', `/classes/${classId}/members`, { emails: [l1.email, l2.email.toUpperCase()] });
    expect(inv.status).toBe(201);
    expect(inv.body.invited.map((i: { email: string }) => i.email).sort()).toEqual([l1.email, l2.email].sort());
    expect((await owner.c.call('GET', `/orgs/${orgId}`)).body).toMatchObject({ seats: 2, seats_used: 0, seats_pending: 2 });
    expect((await teacher.c.call('GET', `/orgs/${orgId}/invites?class_id=${classId}`)).body.data).toHaveLength(2);

    // Email khác email được mời → 403; đúng người → học viên + quyền Pro TOEIC theo ghế
    const stranger = await user('stranger');
    const wrong = await stranger.c.call('POST', `/org-invites/${tokenFor(l1.email)}/accept`, {});
    expect(wrong.status).toBe(403);
    expect(wrong.body.error.details.reason).toBe('invite_email_mismatch');
    expect((await l1.c.call('GET', '/me/entitlements?program=toeic')).body.features).not.toContain('grade_writing');
    const ok = await l1.c.call('POST', `/org-invites/${tokenFor(l1.email)}/accept`, {});
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ role: 'learner', class: { id: classId } });
    const ent = await l1.c.call('GET', '/me/entitlements?program=toeic');
    expect(ent.body.is_pro).toBe(true);
    expect(ent.body.features).toContain('grade_writing');
    // Chấp nhận lại cùng lời mời → idempotent
    expect((await l1.c.call('POST', `/org-invites/${tokenFor(l1.email)}/accept`, {})).status).toBe(200);
    expect((await owner.c.call('GET', `/orgs/${orgId}`)).body).toMatchObject({ seats_used: 1, seats_pending: 1 });
    expect((await teacher.c.call('GET', `/classes/${classId}/members`)).body.data.map((m: { user_id: string }) => m.user_id)).toEqual([l1.id]);
    expect((await l1.c.call('GET', `/orgs/${orgId}/members`)).status).toBe(403);

    // Quỹ credit: org_admin cấp 100 cho học viên (quỹ 500 → 400); vượt quỹ → 402
    const before = (await l1.c.call('GET', '/me/credits')).body.balance as number;
    const alloc = await owner.c.call('POST', `/orgs/${orgId}/credits/allocate`, { user_id: l1.id, amount: 100, note: 'thưởng tuần 1' });
    expect(alloc.status).toBe(200);
    expect(alloc.body).toEqual({ org_balance: 400, user_id: l1.id, amount: 100 });
    expect((await l1.c.call('GET', '/me/credits')).body.balance).toBe(before + 100);
    expect((await owner.c.call('POST', `/orgs/${orgId}/credits/allocate`, { user_id: l1.id, amount: 1000 })).status).toBe(402);
    expect((await owner.c.call('POST', `/orgs/${orgId}/credits/allocate`, { user_id: stranger.id, amount: 1 })).status).toBe(404);

    // Cô lập: tổ chức khác không thấy tổ chức A (404), giáo viên A không thấy lớp của B
    const other = await user('other-owner');
    const orgB = (await other.c.call('POST', '/orgs', { name: `Trung tâm D3 ${uniq()}`, type: 'center' })).body.id as string;
    expect((await other.c.call('GET', `/orgs/${orgId}`)).status).toBe(404);
    expect((await other.c.call('GET', `/orgs/${orgId}/classes`)).status).toBe(404);
    expect((await teacher.c.call('GET', `/orgs/${orgB}`)).status).toBe(404);
    expect((await other.c.call('GET', `/classes/${classId}/members`)).status).toBe(404);

    // Gỡ học viên → quyền theo ghế hết; org_admin cuối không gỡ được
    expect((await owner.c.call('DELETE', `/orgs/${orgId}/members/${l1.id}`)).status).toBe(204);
    expect((await l1.c.call('GET', '/me/entitlements?program=toeic')).body.features).not.toContain('grade_writing');
    expect((await owner.c.call('GET', `/orgs/${orgId}`)).body.seats_used).toBe(0);
    const last = await owner.c.call('DELETE', `/orgs/${orgId}/members/${owner.id}`);
    expect(last.status).toBe(409);
    expect(last.body.error.details.reason).toBe('last_org_admin');
    // Huỷ lời mời còn lại
    const pending = (await owner.c.call('GET', `/orgs/${orgId}/invites`)).body.data as Array<{ id: string }>;
    expect((await owner.c.call('DELETE', `/orgs/${orgId}/invites/${pending[0]!.id}`)).status).toBe(204);
    expect((await l2.c.call('POST', `/org-invites/${tokenFor(l2.email)}/accept`, {})).body.error.details.reason).toBe('invite_used');
  });
});
