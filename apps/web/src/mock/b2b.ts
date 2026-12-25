import { ASSIGNMENT_REF_OF, assignmentInputSchema, b2bBuyerSchema, b2bQuoteTotals, b2bTransferContent, classReportCsv, defaultB2BDiscountPct, maskEmail, ORG_CREATE_LIMIT, ORG_INVITE_TTL_DAYS, type AssignmentTaskType, type B2BQuote, type ClassReport, type MyAssignment, type Organization, type OrgRole } from '@allingo/schemas/api/b2b';
import type { MockHandler, MockRouteDef } from './billing';
import { notify } from './billing-core';
import type { MockState, MockUserRecord } from './state';

/**
 * Đợt 3 – B2B giả lập (bám `docs/spec/allingo-openapi.yaml` tag B2B): tổ chức, lớp, lời mời (token chỉ có trong "email" – E2E đọc
 * từ trạng thái mock), seat, quỹ credit, giao bài, báo cáo lớp + CSV, admin cấp seat. Hoàn thành bài giao tính LƯỜI khi đọc từ trạng
 * thái mock sẵn có (lượt làm đã chấm của đề, tiến độ bài học, bài Writing/Speaking đã chấm) – API thật ghi khi nhận sự kiện.
 */

export interface MockOrg {
  id: string;
  name: string;
  type: Organization['type'];
  status: 'active';
  created_at: string;
  seats: number;
  seats_valid_to: string | null;
  credits: number;
}
export interface MockOrgMember {
  org_id: string;
  user_id: string;
  role: OrgRole;
  class_id: string | null;
  joined_at: string;
}
export interface MockClass {
  id: string;
  org_id: string;
  name: string;
  program: string | null;
  teacher_user_id: string | null;
  created_at: string;
}
export interface MockInvite {
  id: string;
  org_id: string;
  email: string;
  role: OrgRole;
  class_id: string | null;
  token: string;
  status: 'pending' | 'accepted' | 'revoked';
  expires_at: string;
  created_at: string;
}
export interface MockAssignment {
  id: string;
  org_id: string;
  class_id: string;
  title: string;
  task_type: AssignmentTaskType;
  ref_type: string;
  ref_id: string;
  due_at: string | null;
  created_at: string;
}
export interface MockB2bState {
  /** Đợt 6: báo giá ghế (dạng API B2BQuote) */
  quotes?: Record<string, B2BQuote>;
  orgs: Record<string, MockOrg>;
  members: MockOrgMember[];
  classes: Record<string, MockClass>;
  invites: Record<string, MockInvite>;
  assignments: Record<string, MockAssignment>;
}

export interface B2bDeps {
  state: MockState & { b2b?: MockB2bState };
  persist: () => void;
  route: (method: string, path: string, handler: MockHandler) => MockRouteDef;
  json: (status: number, body: unknown, headers?: Record<string, string>) => Response;
  error: (status: number, code: string, message: string, details?: Record<string, unknown>) => Response;
  uuid: () => string;
  nowIso: () => string;
  requireUser: () => MockUserRecord | Response;
  currentUser: () => MockUserRecord | null;
  /** Đề đã phát hành theo id (chương trình + loại) – kiểm tham chiếu bài giao */
  testSet: (id: string) => { program: string; kind: string } | null;
  /** Bài học mock theo id (chương trình) */
  lesson: (id: string) => { program: string } | null;
  /** Câu Writing/Speaking lẻ theo question_id */
  task: (kind: 'writing' | 'speaking', questionId: string) => { program: string } | null;
  /** Lượt làm đã chấm của người dùng (đề luyện) */
  gradedAttempts: (userId: string) => Array<{ id: string; test_set_id: string; submitted_at: string | null; scaled: number | null }>;
  lessonCompletedAt: (userId: string, lessonId: string) => string | null;
  /** Bài Writing/Speaking lẻ đã chấm xong (question_id, mốc) */
  gradedSubmissions: (userId: string) => Array<{ id: string; kind: string; question_id: string; graded_at: string; overall: number | null }>;
  /** Demo: đề Part + bài học giao sẵn cho lớp demo */
  demo: { part5SetId: string | null; lessonId: string | null; password: string };
}

const DAY = 86_400_000;
const PAGE = <T>(data: T[]) => ({ data, next_cursor: null });

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const newToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

/** Đợt 6: phiên bản điều khoản B2B + giá niêm yết ghế (như seed core) */
export const MOCK_B2B_TERMS = '2026-11';
export const MOCK_B2B_LIST_PRICE = 99_000;

export const MOCK_ORG_DEMO = {
  name: 'Trung tâm Ngoại ngữ ABC (demo)',
  className: 'TOEIC 650+ Khoá 1',
  orgAdmin: { email: 'org_admin@allingo.dev', display_name: 'Trung tâm ABC' },
  teacher: { email: 'teacher@allingo.dev', display_name: 'Cô Hương' },
};

export function b2bRoutes(d: B2bDeps): MockRouteDef[] {
  const { state, persist, route, json, error, uuid, nowIso, requireUser } = d;
  const st = (): MockB2bState => (state.b2b ??= { orgs: {}, members: [], classes: {}, invites: {}, assignments: {} });

  // ------------------------------------------------------------------ demo (như db/seed/demo): tổ chức + lớp + 2 bài giao
  const ensureUser = (email: string, name: string, roles: MockUserRecord['roles']) => {
    const found = Object.values(state.users).find((u) => u.email === email);
    if (found) return found.id;
    const id = uuid();
    state.users[id] = { id, email, password: d.demo.password, display_name: name, phone: null, avatar_url: null, ui_locale: 'vi', explain_locale: 'vi', timezone: 'Asia/Ho_Chi_Minh', roles, active_program: 'toeic', created_at: nowIso(), is_guest: false, plan: 'free' };
    return id;
  };
  if (!Object.values(st().orgs).some((o) => o.name === MOCK_ORG_DEMO.name)) {
    const adminId = ensureUser(MOCK_ORG_DEMO.orgAdmin.email, MOCK_ORG_DEMO.orgAdmin.display_name, ['learner', 'org_admin']);
    const teacherId = ensureUser(MOCK_ORG_DEMO.teacher.email, MOCK_ORG_DEMO.teacher.display_name, ['learner', 'teacher']);
    const org: MockOrg = { id: uuid(), name: MOCK_ORG_DEMO.name, type: 'center', status: 'active', created_at: nowIso(), seats: 30, seats_valid_to: new Date(Date.now() + 365 * DAY).toISOString(), credits: 1000 };
    st().orgs[org.id] = org;
    const cls: MockClass = { id: uuid(), org_id: org.id, name: MOCK_ORG_DEMO.className, program: 'toeic', teacher_user_id: teacherId, created_at: nowIso() };
    st().classes[cls.id] = cls;
    st().members.push({ org_id: org.id, user_id: adminId, role: 'org_admin', class_id: null, joined_at: nowIso() }, { org_id: org.id, user_id: teacherId, role: 'teacher', class_id: cls.id, joined_at: nowIso() });
    const due = new Date(Date.now() + 7 * DAY).toISOString();
    if (d.demo.part5SetId) st().assignments[uuid()] = { id: '', org_id: org.id, class_id: cls.id, title: 'Luyện Part 5 – tuần 1', task_type: 'part_drill', ref_type: 'test_set', ref_id: d.demo.part5SetId, due_at: due, created_at: new Date(Date.now() - 60_000).toISOString() };
    if (d.demo.lessonId) st().assignments[uuid()] = { id: '', org_id: org.id, class_id: cls.id, title: 'Ôn ngữ pháp Part 5', task_type: 'lesson', ref_type: 'lesson', ref_id: d.demo.lessonId, due_at: null, created_at: new Date(Date.now() - 60_000).toISOString() };
    for (const [id, a] of Object.entries(st().assignments)) a.id = id;
    persist();
  }

  // ------------------------------------------------------------------ quyền & DTO
  const isPlatform = (u: MockUserRecord) => u.roles.some((r) => r === 'admin' || r === 'superadmin');
  const membership = (orgId: string, userId: string) => st().members.find((m) => m.org_id === orgId && m.user_id === userId) ?? null;
  type Scope = { org: MockOrg; role: OrgRole | 'platform_admin' };
  const forOrg = (u: MockUserRecord, orgId: string, allowed: ReadonlyArray<OrgRole>): Scope | Response => {
    const org = st().orgs[orgId];
    if (!org) return error(404, 'not_found', 'Organization not found');
    if (isPlatform(u)) return { org, role: 'platform_admin' };
    const m = membership(orgId, u.id);
    if (!m) return error(404, 'not_found', 'Organization not found');
    if (!allowed.includes(m.role)) return error(403, 'forbidden', 'Organization role required', { reason: 'org_role_required', required: allowed });
    return { org, role: m.role };
  };
  const forClass = (u: MockUserRecord, classId: string, allowed: ReadonlyArray<OrgRole>): (Scope & { cls: MockClass }) | Response => {
    const cls = st().classes[classId];
    if (!cls) return error(404, 'not_found', 'Class not found');
    const s = forOrg(u, cls.org_id, allowed);
    if (s instanceof Response) return s.status === 404 ? error(404, 'not_found', 'Class not found') : s;
    if (s.role === 'teacher' && cls.teacher_user_id !== u.id) return error(403, 'forbidden', 'Only the class teacher can do this', { reason: 'not_class_teacher' });
    return { ...s, cls };
  };
  const learnersOf = (orgId: string) => st().members.filter((m) => m.org_id === orgId && m.role === 'learner');
  const pendingLearnerInvites = (orgId: string) => Object.values(st().invites).filter((i) => i.org_id === orgId && i.role === 'learner' && i.status === 'pending' && Date.parse(i.expires_at) > Date.now());
  const seatsValid = (o: MockOrg) => (o.seats_valid_to && Date.parse(o.seats_valid_to) > Date.now() ? o.seats : 0);
  // ------------------------------------------------------------------ Đợt 6: báo giá ghế (giống API: bậc chiết khấu, tổng làm tròn đồng)
  const quotes = (): Record<string, B2BQuote> => (st().quotes ??= {});
  const newQuote = (orgId: string, o: { seats: number; months: number; unitPrice?: number; discountPct?: number; validDays: number; notes: string | null; send: boolean; renewal?: boolean }): B2BQuote => {
    const unit = o.unitPrice ?? MOCK_B2B_LIST_PRICE;
    const pct = o.discountPct ?? defaultB2BDiscountPct(o.seats, o.months);
    const t = b2bQuoteTotals({ seats: o.seats, months: o.months, unitPrice: unit, discountPct: pct });
    const now = nowIso();
    const q: B2BQuote = {
      id: uuid(), org_id: orgId, org_name: st().orgs[orgId]?.name ?? null, number: `Q${now.slice(2, 10).replace(/-/g, '')}-${uuid().slice(0, 6).toUpperCase()}`, status: o.send ? 'sent' : 'draft',
      seats: o.seats, months: o.months, unit_price: unit, discount_pct: pct, ...t, currency: 'VND', valid_until: new Date(Date.now() + o.validDays * DAY).toISOString(), notes: o.notes,
      is_renewal: !!o.renewal, terms_version: null, terms_version_current: MOCK_B2B_TERMS, buyer: null, accepted_at: null, accepted_by_name: null, sent_at: o.send ? now : null, paid_at: null, order: null, payment: null, created_at: now,
    };
    quotes()[q.id] = q;
    return q;
  };
  /** Demo: tổ chức demo có sẵn một báo giá đã gửi (như seed demo) */
  const quotesOf = (orgId: string): B2BQuote[] => {
    const demo = st().orgs[orgId]?.name === MOCK_ORG_DEMO.name;
    if (demo && !Object.values(quotes()).some((q) => q.org_id === orgId)) {
      newQuote(orgId, { seats: 60, months: 12, validDays: 14, notes: 'Báo giá năm học 2026–2027 (demo)', send: true });
      persist();
    }
    return Object.values(quotes()).filter((q) => q.org_id === orgId).sort((a, b) => b.created_at.localeCompare(a.created_at));
  };
  /** Hướng dẫn chuyển khoản chỉ khi đã chấp thuận, chưa trả */
  const view = (q: B2BQuote): B2BQuote => ({ ...q, payment: q.status === 'accepted' && q.order?.status === 'pending' ? { bank_name: 'Ngân hàng TMCP (demo)', account_no: '0123456789', account_name: 'CONG TY TNHH ALLINGO', transfer_content: b2bTransferContent(q.number), amount: q.total } : null });
  const orgDto = (o: MockOrg, role: Scope['role']): Organization => ({
    id: o.id,
    name: o.name,
    type: o.type,
    tax_code: null,
    domain: null,
    status: o.status,
    seats: seatsValid(o),
    seats_used: learnersOf(o.id).length,
    seats_pending: pendingLearnerInvites(o.id).length,
    seats_valid_to: o.seats_valid_to,
    credits: o.credits,
    my_role: role,
    created_at: o.created_at,
  });
  const memberDto = (m: MockOrgMember) => {
    const u = state.users[m.user_id];
    return { user_id: m.user_id, display_name: u?.display_name ?? null, email: u?.email ?? null, role: m.role, class_id: m.class_id, class_name: m.class_id ? (st().classes[m.class_id]?.name ?? null) : null, joined_at: m.joined_at };
  };
  const classDto = (c: MockClass) => {
    const t = c.teacher_user_id ? state.users[c.teacher_user_id] : null;
    return {
      id: c.id,
      org_id: c.org_id,
      name: c.name,
      program: c.program,
      teacher: c.teacher_user_id ? { id: c.teacher_user_id, display_name: t?.display_name ?? null } : null,
      member_count: st().members.filter((m) => m.class_id === c.id && m.role === 'learner').length,
      pending_invites: Object.values(st().invites).filter((i) => i.class_id === c.id && i.status === 'pending').length,
      created_at: c.created_at,
    };
  };
  const inviteDto = (i: MockInvite) => ({ id: i.id, email: i.email, role: i.role, class_id: i.class_id, class_name: i.class_id ? (st().classes[i.class_id]?.name ?? null) : null, status: i.status, expires_at: i.expires_at, created_at: i.created_at });

  /** Hoàn thành (lười): mốc + kết quả của học viên cho một bài giao, chỉ tính việc làm SAU khi giao */
  const completionOf = (a: MockAssignment, userId: string): { at: string; result: Record<string, unknown> } | null => {
    const after = (iso: string | null) => !!iso && iso >= a.created_at;
    if (a.ref_type === 'test_set') {
      const att = d.gradedAttempts(userId).filter((x) => x.test_set_id === a.ref_id && after(x.submitted_at)).sort((x, y) => (x.submitted_at ?? '').localeCompare(y.submitted_at ?? ''))[0];
      return att ? { at: att.submitted_at!, result: { attempt_id: att.id, scaled_score: att.scaled } } : null;
    }
    if (a.ref_type === 'lesson') {
      const at = d.lessonCompletedAt(userId, a.ref_id);
      return at && after(at) ? { at, result: { lesson_id: a.ref_id } } : null;
    }
    const sub = d.gradedSubmissions(userId).filter((s) => s.kind === a.task_type && s.question_id === a.ref_id && after(s.graded_at)).sort((x, y) => x.graded_at.localeCompare(y.graded_at))[0];
    return sub ? { at: sub.graded_at, result: { submission_id: sub.id, overall_score: sub.overall } } : null;
  };
  const assignmentDto = (a: MockAssignment) => {
    const learners = st().members.filter((m) => m.class_id === a.class_id && m.role === 'learner');
    return { id: a.id, class_id: a.class_id, title: a.title, task_type: a.task_type, ref_type: a.ref_type, ref_id: a.ref_id, due_at: a.due_at, created_at: a.created_at, completed_count: learners.filter((m) => completionOf(a, m.user_id)).length, learner_count: learners.length };
  };

  const sendInvites = (u: MockUserRecord, org: MockOrg, emails: string[], role: OrgRole, cls: MockClass | null) => {
    const invited: Array<{ email: string; invite_id: string }> = [];
    const skipped: Array<{ email: string; reason: 'already_member' | 'already_invited' }> = [];
    const fresh: string[] = [];
    for (const raw of emails) {
      const email = raw.trim().toLowerCase();
      if (Object.values(st().invites).some((i) => i.org_id === org.id && i.email === email && i.status === 'pending')) {
        skipped.push({ email, reason: 'already_invited' });
        continue;
      }
      const existing = Object.values(state.users).find((x) => x.email?.toLowerCase() === email);
      if (existing && membership(org.id, existing.id)) {
        skipped.push({ email, reason: 'already_member' });
        continue;
      }
      fresh.push(email);
    }
    if (role === 'learner') {
      const used = learnersOf(org.id).length + pendingLearnerInvites(org.id).length;
      if (used + fresh.length > seatsValid(org)) return error(409, 'conflict', 'Not enough learner seats', { reason: 'seats_exhausted', seats: seatsValid(org), used, requested: fresh.length });
    }
    for (const email of fresh) {
      const inv: MockInvite = { id: uuid(), org_id: org.id, email, role, class_id: cls?.id ?? null, token: newToken(), status: 'pending', expires_at: new Date(Date.now() + ORG_INVITE_TTL_DAYS * DAY).toISOString(), created_at: nowIso() };
      st().invites[inv.id] = inv;
      invited.push({ email, invite_id: inv.id });
      const target = Object.values(state.users).find((x) => x.email?.toLowerCase() === email);
      if (target) notify(state, target.id, 'b2b.org_invite', { org_name: org.name, class_name: cls?.name ?? '', role, inviter: u.display_name ?? '' }, { category: 'learning', url: `/org-invites/${inv.token}` });
    }
    persist();
    return json(201, { invited, skipped });
  };

  const findInvite = (token: string) => Object.values(st().invites).find((i) => i.token === token) ?? null;
  const inviteStatus = (i: MockInvite) => (i.status === 'pending' && Date.parse(i.expires_at) < Date.now() ? 'expired' : i.status);

  const reportOf = (cls: MockClass, from: string, to: string): ClassReport => {
    const learners = st().members.filter((m) => m.class_id === cls.id && m.role === 'learner');
    const assignments = Object.values(st().assignments).filter((a) => a.class_id === cls.id);
    const rows = learners.map((m) => {
      const done = assignments.filter((a) => completionOf(a, m.user_id)).length;
      const atts = d.gradedAttempts(m.user_id).filter((x) => (x.submitted_at ?? '').slice(0, 10) >= from && (x.submitted_at ?? '').slice(0, 10) <= to);
      const last = atts.sort((x, y) => (y.submitted_at ?? '').localeCompare(x.submitted_at ?? ''))[0];
      return {
        user_id: m.user_id,
        display_name: state.users[m.user_id]?.display_name ?? null,
        assignments_done: done,
        assignments_total: assignments.length,
        completion_rate: assignments.length ? Math.round((done / assignments.length) * 1000) / 10 : null,
        latest_scaled: last?.scaled ?? null,
        attempts: atts.length,
        study_minutes: atts.length * 10,
        last_active_at: last?.submitted_at ?? null,
      };
    });
    const rates = rows.map((r) => r.completion_rate).filter((x): x is number => x !== null);
    const scaled = rows.map((r) => r.latest_scaled).filter((x): x is number => x !== null);
    return {
      class: { id: cls.id, name: cls.name, program: cls.program },
      from,
      to,
      summary: { learners: rows.length, assignments: assignments.length, avg_completion: rates.length ? Math.round((rates.reduce((s, x) => s + x, 0) / rates.length) * 10) / 10 : null, avg_scaled: scaled.length ? Math.round(scaled.reduce((s, x) => s + x, 0) / scaled.length) : null, active_learners: rows.filter((r) => r.attempts > 0).length },
      learners: rows,
    };
  };

  return [
    route('POST', '/orgs', ({ body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (u.is_guest) return error(403, 'forbidden', 'Sign up before creating an organization', { reason: 'guest_not_allowed' });
      const b = (body ?? {}) as { name?: string; type?: Organization['type'] };
      if (!b.name || b.name.trim().length < 2) return error(400, 'validation_failed', 'Invalid name', { issues: [{ path: 'name', message: 'too short' }] });
      if (st().members.filter((m) => m.user_id === u.id && m.role === 'org_admin').length >= ORG_CREATE_LIMIT) return error(409, 'conflict', 'Organization limit reached', { reason: 'org_limit', max: ORG_CREATE_LIMIT });
      const org: MockOrg = { id: uuid(), name: b.name.trim(), type: b.type ?? 'center', status: 'active', created_at: nowIso(), seats: 0, seats_valid_to: null, credits: 0 };
      st().orgs[org.id] = org;
      st().members.push({ org_id: org.id, user_id: u.id, role: 'org_admin', class_id: null, joined_at: nowIso() });
      persist();
      return json(201, orgDto(org, 'org_admin'));
    }),
    route('GET', '/me/orgs', () => {
      const u = requireUser();
      if (u instanceof Response) return u;
      return json(200, { data: st().members.filter((m) => m.user_id === u.id && st().orgs[m.org_id]).map((m) => ({ org: { id: m.org_id, name: st().orgs[m.org_id]!.name, type: st().orgs[m.org_id]!.type }, role: m.role, class: m.class_id && st().classes[m.class_id] ? { id: m.class_id, name: st().classes[m.class_id]!.name } : null })) });
    }),
    route('GET', '/orgs/{orgId}', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forOrg(u, params.orgId!, ['org_admin', 'teacher']);
      return s instanceof Response ? s : json(200, orgDto(s.org, s.role));
    }),
    route('GET', '/orgs/{orgId}/members', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forOrg(u, params.orgId!, ['org_admin']);
      return s instanceof Response ? s : json(200, PAGE(st().members.filter((m) => m.org_id === s.org.id).map(memberDto)));
    }),
    route('POST', '/orgs/{orgId}/members', ({ params, body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forOrg(u, params.orgId!, ['org_admin']);
      if (s instanceof Response) return s;
      const b = (body ?? {}) as { emails?: string[]; role?: 'teacher' | 'org_admin' };
      if (!b.emails?.length || !b.role) return error(400, 'validation_failed', 'emails and role are required');
      return sendInvites(u, s.org, b.emails, b.role, null);
    }),
    route('DELETE', '/orgs/{orgId}/members/{userId}', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forOrg(u, params.orgId!, ['org_admin']);
      if (s instanceof Response) return s;
      const m = membership(s.org.id, params.userId!);
      if (!m) return error(404, 'not_found', 'Member not found');
      if (m.role === 'org_admin' && st().members.filter((x) => x.org_id === s.org.id && x.role === 'org_admin').length <= 1) return error(409, 'conflict', 'Cannot remove the last organization admin', { reason: 'last_org_admin' });
      st().members = st().members.filter((x) => x !== m);
      persist();
      return new Response(null, { status: 204 });
    }),
    route('GET', '/orgs/{orgId}/invites', ({ params, url }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forOrg(u, params.orgId!, ['org_admin', 'teacher']);
      if (s instanceof Response) return s;
      const classId = url.searchParams.get('class_id');
      return json(200, PAGE(Object.values(st().invites).filter((i) => i.org_id === s.org.id && i.status === 'pending' && (!classId || i.class_id === classId)).map(inviteDto)));
    }),
    route('DELETE', '/orgs/{orgId}/invites/{inviteId}', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forOrg(u, params.orgId!, ['org_admin', 'teacher']);
      if (s instanceof Response) return s;
      const inv = st().invites[params.inviteId!];
      if (!inv || inv.org_id !== s.org.id) return error(404, 'not_found', 'Invitation not found');
      inv.status = 'revoked';
      persist();
      return new Response(null, { status: 204 });
    }),
    route('GET', '/org-invites/{token}', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const inv = findInvite(params.token!);
      const org = inv ? st().orgs[inv.org_id] : null;
      if (!inv || !org) return error(404, 'not_found', 'Invitation not found');
      const cls = inv.class_id ? st().classes[inv.class_id] : null;
      return json(200, { org: { id: org.id, name: org.name }, role: inv.role, class: cls ? { id: cls.id, name: cls.name } : null, email_hint: maskEmail(inv.email), email_matches: u.email?.toLowerCase() === inv.email, status: inviteStatus(inv), expires_at: inv.expires_at });
    }),
    route('POST', '/org-invites/{token}/accept', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (u.is_guest) return error(403, 'forbidden', 'Sign up before accepting an invitation', { reason: 'guest_not_allowed' });
      const inv = findInvite(params.token!);
      const org = inv ? st().orgs[inv.org_id] : null;
      if (!inv || !org) return error(404, 'not_found', 'Invitation not found');
      if (inv.status !== 'pending') return error(409, 'conflict', 'Invitation is no longer valid', { reason: 'invite_used' });
      if (Date.parse(inv.expires_at) < Date.now()) return error(409, 'conflict', 'Invitation has expired', { reason: 'invite_expired' });
      if (u.email?.toLowerCase() !== inv.email) return error(403, 'forbidden', 'This invitation was sent to another email address', { reason: 'invite_email_mismatch', email_hint: maskEmail(inv.email) });
      const prev = membership(org.id, u.id);
      if (prev) st().members = st().members.filter((x) => x !== prev);
      st().members.push({ org_id: org.id, user_id: u.id, role: inv.role, class_id: inv.class_id, joined_at: nowIso() });
      inv.status = 'accepted';
      // Học viên có seat → quyền Pro theo seat (như entitlement source = org của API)
      if (inv.role === 'learner' && seatsValid(org) > 0 && (u.plan ?? 'free') === 'free') u.plan = 'monthly';
      persist();
      const cls = inv.class_id ? st().classes[inv.class_id] : null;
      return json(200, { org: { id: org.id, name: org.name, type: org.type }, role: inv.role, class: cls ? { id: cls.id, name: cls.name } : null });
    }),
    route('GET', '/orgs/{orgId}/classes', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forOrg(u, params.orgId!, ['org_admin', 'teacher']);
      if (s instanceof Response) return s;
      return json(200, PAGE(Object.values(st().classes).filter((c) => c.org_id === s.org.id && (s.role !== 'teacher' || c.teacher_user_id === u.id)).map(classDto)));
    }),
    route('POST', '/orgs/{orgId}/classes', ({ params, body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forOrg(u, params.orgId!, ['org_admin']);
      if (s instanceof Response) return s;
      const b = (body ?? {}) as { name?: string; program?: string | null; teacher_user_id?: string | null };
      if (!b.name?.trim()) return error(400, 'validation_failed', 'Name is required');
      if (b.teacher_user_id) {
        const m = membership(s.org.id, b.teacher_user_id);
        if (!m || m.role === 'learner') return error(400, 'validation_failed', 'Teacher must be a member', { reason: 'teacher_not_member' });
      }
      const cls: MockClass = { id: uuid(), org_id: s.org.id, name: b.name.trim(), program: b.program ?? null, teacher_user_id: b.teacher_user_id ?? null, created_at: nowIso() };
      st().classes[cls.id] = cls;
      persist();
      return json(201, classDto(cls));
    }),
    route('GET', '/classes/{classId}/members', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forClass(u, params.classId!, ['org_admin', 'teacher']);
      return s instanceof Response ? s : json(200, PAGE(st().members.filter((m) => m.class_id === s.cls.id && m.role === 'learner').map(memberDto)));
    }),
    route('POST', '/classes/{classId}/members', ({ params, body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forClass(u, params.classId!, ['org_admin', 'teacher']);
      if (s instanceof Response) return s;
      const b = (body ?? {}) as { emails?: string[] };
      if (!b.emails?.length) return error(400, 'validation_failed', 'emails are required');
      return sendInvites(u, s.org, b.emails, 'learner', s.cls);
    }),
    route('GET', '/classes/{classId}/assignments', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forClass(u, params.classId!, ['org_admin', 'teacher']);
      if (s instanceof Response) return s;
      return json(200, PAGE(Object.values(st().assignments).filter((a) => a.class_id === s.cls.id).sort((x, y) => y.created_at.localeCompare(x.created_at)).map(assignmentDto)));
    }),
    route('POST', '/classes/{classId}/assignments', ({ params, body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forClass(u, params.classId!, ['org_admin', 'teacher']);
      if (s instanceof Response) return s;
      const parsed = assignmentInputSchema.safeParse(body);
      if (!parsed.success) return error(400, 'validation_failed', 'Invalid assignment', { issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
      const input = parsed.data;
      const bad = (message: string) => error(400, 'validation_failed', message, { reason: 'invalid_ref', issues: [{ path: 'ref_id', message }] });
      const ts = input.ref_type === 'test_set' ? d.testSet(input.ref_id) : null;
      const ref = ts ?? (input.ref_type === 'lesson' ? d.lesson(input.ref_id) : input.ref_type === 'question' ? d.task(input.task_type as 'writing' | 'speaking', input.ref_id) : null);
      if (!ref) return bad('Content not found');
      if (ts && (input.task_type === 'full_test' ? ts.kind !== 'full' : !['part_drill', 'mini'].includes(ts.kind))) return bad('Test set kind does not match');
      if (s.cls.program && ref.program !== s.cls.program) return bad('Content belongs to another program');
      const a: MockAssignment = { id: uuid(), org_id: s.org.id, class_id: s.cls.id, title: input.title, task_type: input.task_type, ref_type: ASSIGNMENT_REF_OF[input.task_type], ref_id: input.ref_id, due_at: input.due_at ?? null, created_at: nowIso() };
      st().assignments[a.id] = a;
      for (const m of st().members.filter((x) => x.class_id === s.cls.id && x.role === 'learner')) notify(state, m.user_id, 'b2b.assignment_new', { title: a.title, class_name: s.cls.name, due_at: a.due_at ?? '' }, { category: 'learning', url: '/assignments' });
      persist();
      return json(201, assignmentDto(a));
    }),
    route('GET', '/classes/{classId}/report', ({ params, url }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forClass(u, params.classId!, ['org_admin', 'teacher']);
      if (s instanceof Response) return s;
      const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
      const to = url.searchParams.get('to') ?? today;
      const from = url.searchParams.get('from') ?? new Date(Date.parse(to) - 29 * DAY).toISOString().slice(0, 10);
      if (from > to) return error(400, 'validation_failed', 'from must be before to', { reason: 'invalid_range' });
      const r = reportOf(s.cls, from, to);
      if (url.searchParams.get('format') === 'csv') return new Response(classReportCsv(r), { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="class-report-${from}-${to}.csv"` } });
      return json(200, r);
    }),
    route('GET', '/me/assignments', ({ url }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const filter = url.searchParams.get('status') ?? 'all';
      const mine = st().members.filter((m) => m.user_id === u.id && m.role === 'learner' && m.class_id);
      const rows: MyAssignment[] = mine.flatMap((m) =>
        Object.values(st().assignments)
          .filter((a) => a.class_id === m.class_id)
          .map((a) => {
            const c = completionOf(a, u.id);
            const cls = st().classes[a.class_id]!;
            const org = st().orgs[a.org_id]!;
            const status: MyAssignment['status'] = c ? 'done' : a.due_at && Date.parse(a.due_at) < Date.now() ? 'overdue' : 'pending';
            return { id: a.id, title: a.title, task_type: a.task_type, ref_type: a.ref_type, ref_id: a.ref_id, program: cls.program, due_at: a.due_at, class: { id: cls.id, name: cls.name }, org: { id: org.id, name: org.name }, status, completed_at: c?.at ?? null, result: c?.result ?? null };
          }),
      );
      const out = rows.filter((r) => filter === 'all' || (filter === 'done' ? r.status === 'done' : r.status !== 'done')).sort((x, y) => (x.due_at ?? '9999').localeCompare(y.due_at ?? '9999'));
      return json(200, PAGE(out));
    }),
    route('POST', '/orgs/{orgId}/credits/allocate', ({ params, body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = forOrg(u, params.orgId!, ['org_admin']);
      if (s instanceof Response) return s;
      const b = (body ?? {}) as { user_id?: string; amount?: number };
      if (!b.user_id || !b.amount || b.amount < 1) return error(400, 'validation_failed', 'user_id and amount are required');
      if (!membership(s.org.id, b.user_id)) return error(404, 'not_found', 'Member not found');
      if (s.org.credits < b.amount) return error(402, 'insufficient_credits', 'Insufficient credits', { required: b.amount, balance: s.org.credits });
      s.org.credits -= b.amount;
      state.credits[b.user_id] = (state.credits[b.user_id] ?? 0) + b.amount;
      persist();
      return json(200, { org_balance: s.org.credits, user_id: b.user_id, amount: b.amount });
    }),
    route('GET', '/admin/orgs', ({ url }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!isPlatform(u)) return error(403, 'forbidden', 'Admin only');
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const rows = Object.values(st().orgs)
        .filter((o) => !q || o.name.toLowerCase().includes(q))
        .sort((x, y) => y.created_at.localeCompare(x.created_at))
        .map((o) => ({ id: o.id, name: o.name, type: o.type, status: o.status, members: st().members.filter((m) => m.org_id === o.id).length, learners: learnersOf(o.id).length, seats: seatsValid(o), seats_valid_to: o.seats_valid_to, credits: o.credits, created_at: o.created_at }));
      return json(200, PAGE(rows));
    }),
    route('POST', '/admin/orgs/{orgId}/seats', ({ params, body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!isPlatform(u)) return error(403, 'forbidden', 'Admin only');
      const org = st().orgs[params.orgId!];
      if (!org) return error(404, 'not_found', 'Organization not found');
      const b = (body ?? {}) as { seats?: number; valid_to?: string; credits?: number; note?: string };
      if (!b.seats || !b.valid_to || !b.note || b.note.trim().length < 3) return error(400, 'validation_failed', 'seats, valid_to and note are required');
      org.seats = b.seats;
      org.seats_valid_to = b.valid_to;
      org.credits += b.credits ?? 0;
      persist();
      return json(200, { id: org.id, name: org.name, type: org.type, status: org.status, members: st().members.filter((m) => m.org_id === org.id).length, learners: learnersOf(org.id).length, seats: seatsValid(org), seats_valid_to: org.seats_valid_to, credits: org.credits, created_at: org.created_at });
    }),
    // ------------------------------------------------------------------ Đợt 6: báo giá ghế B2B (S204)
    route('GET', '/orgs/{orgId}/quotes', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const sc = forOrg(u, params.orgId!, ['org_admin']);
      if (sc instanceof Response) return sc;
      return json(200, PAGE(quotesOf(sc.org.id).filter((q) => isPlatform(u) || q.status !== 'draft').map(view)));
    }),
    route('GET', '/orgs/{orgId}/quotes/{quoteId}', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const sc = forOrg(u, params.orgId!, ['org_admin']);
      if (sc instanceof Response) return sc;
      const q = quotesOf(sc.org.id).find((x) => x.id === params.quoteId && (isPlatform(u) || x.status !== 'draft'));
      return q ? json(200, view(q)) : error(404, 'not_found', 'Quote not found');
    }),
    route('POST', '/orgs/{orgId}/quotes/{quoteId}/accept', ({ params, body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const sc = forOrg(u, params.orgId!, ['org_admin']);
      if (sc instanceof Response) return sc;
      const q = quotesOf(sc.org.id).find((x) => x.id === params.quoteId && x.status !== 'draft');
      if (!q) return error(404, 'not_found', 'Quote not found');
      if (q.status === 'accepted' || q.status === 'paid') return json(200, view(q));
      if (q.status !== 'sent') return error(409, 'conflict', 'Quote is not open', { reason: q.status === 'expired' ? 'quote_expired' : 'quote_not_open' });
      const b = (body ?? {}) as { buyer?: unknown; accept_terms?: boolean; terms_version?: string };
      const buyer = b2bBuyerSchema.safeParse(b.buyer);
      if (!buyer.success || b.accept_terms !== true) return error(400, 'validation_failed', 'Invalid buyer or terms');
      if (b.terms_version !== MOCK_B2B_TERMS) return error(409, 'conflict', 'B2B terms have been updated', { reason: 'terms_outdated', terms_version: MOCK_B2B_TERMS });
      Object.assign(q, { status: 'accepted', buyer: buyer.data, terms_version: b.terms_version, accepted_at: nowIso(), accepted_by_name: u.display_name, order: { id: uuid(), status: 'pending', total: q.total, expires_at: q.valid_until } });
      persist();
      return json(200, view(q));
    }),
    route('GET', '/orgs/{orgId}/quotes/{quoteId}/pdf', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const sc = forOrg(u, params.orgId!, ['org_admin']);
      if (sc instanceof Response) return sc;
      const q = quotesOf(sc.org.id).find((x) => x.id === params.quoteId);
      if (!q) return error(404, 'not_found', 'Quote not found');
      return new Response(`%PDF-1.4\n% Allingo mock ${q.number}\n%%EOF\n`, { status: 200, headers: { 'content-type': 'application/pdf' } });
    }),
    route('GET', '/admin/orgs/{orgId}/quotes', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!isPlatform(u)) return error(403, 'forbidden', 'Admin only');
      if (!st().orgs[params.orgId!]) return error(404, 'not_found', 'Organization not found');
      return json(200, PAGE(quotesOf(params.orgId!).map(view)));
    }),
    route('POST', '/admin/orgs/{orgId}/quotes', ({ params, body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!isPlatform(u)) return error(403, 'forbidden', 'Admin only');
      const org = st().orgs[params.orgId!];
      if (!org) return error(404, 'not_found', 'Organization not found');
      const b = (body ?? {}) as { seats?: number; months?: number; unit_price?: number; discount_pct?: number; valid_days?: number; notes?: string; send?: boolean };
      if (!b.seats || !b.months || b.seats < 1 || b.months < 1 || b.months > 36) return error(400, 'validation_failed', 'seats and months are required');
      const q = newQuote(org.id, { seats: b.seats, months: b.months, unitPrice: b.unit_price, discountPct: b.discount_pct, validDays: b.valid_days ?? 14, notes: b.notes ?? null, send: !!b.send });
      persist();
      return json(201, view(q));
    }),
    route('POST', '/admin/quotes/{quoteId}/send', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!isPlatform(u)) return error(403, 'forbidden', 'Admin only');
      const q = quotes()[params.quoteId!];
      if (!q) return error(404, 'not_found', 'Quote not found');
      if (q.status !== 'draft') return error(409, 'conflict', 'Only draft quotes can be sent', { reason: 'quote_not_draft' });
      Object.assign(q, { status: 'sent', sent_at: nowIso() });
      persist();
      return json(200, view(q));
    }),
    route('POST', '/admin/quotes/{quoteId}/cancel', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!isPlatform(u)) return error(403, 'forbidden', 'Admin only');
      const q = quotes()[params.quoteId!];
      if (!q) return error(404, 'not_found', 'Quote not found');
      if (!['draft', 'sent', 'accepted'].includes(q.status)) return error(409, 'conflict', 'Quote cannot be cancelled', { reason: 'quote_not_open' });
      q.status = 'cancelled';
      persist();
      return json(200, view(q));
    }),
    route('POST', '/admin/orders/{orderId}/confirm-transfer', ({ params, body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (!isPlatform(u)) return error(403, 'forbidden', 'Admin only');
      const q = Object.values(quotes()).find((x) => x.order?.id === params.orderId);
      if (!q) return error(404, 'not_found', 'Order not found');
      const b = (body ?? {}) as { reference?: string; amount?: number };
      if (!b.reference || b.reference.length < 3) return error(400, 'validation_failed', 'reference is required');
      if (q.status === 'paid') return json(200, { order_id: params.orderId, status: 'paid', already_confirmed: true });
      if (b.amount !== q.total) return error(409, 'conflict', 'Transferred amount does not match order total', { reason: 'amount_mismatch', expected_amount: q.total, received_amount: b.amount ?? null });
      const org = st().orgs[q.org_id]!;
      const base = org.seats_valid_to && Date.parse(org.seats_valid_to) > Date.now() ? Date.parse(org.seats_valid_to) : Date.now();
      org.seats = seatsValid(org) + q.seats;
      org.seats_valid_to = new Date(Math.max(base, Date.now() + q.months * 30 * DAY)).toISOString();
      Object.assign(q, { status: 'paid', paid_at: nowIso(), order: { ...q.order!, status: 'paid' } });
      notify(state, (st().members.find((m) => m.org_id === org.id && m.role === 'org_admin')?.user_id) ?? u.id, 'b2b.quote_paid', { number: q.number, seats: q.seats, valid_to: org.seats_valid_to, org_id: org.id, quote_id: q.id }, { category: 'billing', url: `/org/${org.id}?tab=billing&quote=${q.id}` });
      persist();
      return json(200, { order_id: params.orderId, status: 'paid', already_confirmed: false });
    }),
  ];
}
