import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { ORG_CREATE_LIMIT, type ClassInput, type ClassPatch, type MyOrg, type Organization, type OrganizationInput, type OrganizationPatch, type OrgClass, type OrgMember, type OrgRole } from '@allingo/schemas';
import type { AuthUser } from '../../shared/auth/auth.guard.js';
import { type DbOrTx } from '../../shared/db/db.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { UserDirectory } from '../../shared/events/user-directory.js';
import { decodeCursor, encodeCursor } from '../../shared/http/cursor.js';
import { Conflict, Forbidden, NotFound, ValidationFailed } from '../../shared/http/errors.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { OrgBillingService } from '../billing/index.js';
import { OrgAccessService, type OrgScope } from './org-access.service.js';

const { iamOrganizations, iamOrgMemberships, iamClasses, iamOrgInvites } = schema;
type OrgRow = typeof iamOrganizations.$inferSelect;

export interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Đợt 3 – tổ chức, thành viên, lớp, quỹ credit (ADR-0045). Quyền: org_admin quản trị tổ chức; giáo viên xem/quản lý lớp mình phụ
 * trách; admin hệ thống mọi tổ chức. Mọi thao tác chạy trong transaction RLS của OrgAccessService; thao tác quản trị ghi audit.
 */
@Injectable()
export class OrgsService {
  private readonly logger = getLogger({ component: 'b2b.orgs' });

  constructor(
    private readonly access: OrgAccessService,
    private readonly billing: OrgBillingService,
    private readonly directory: UserDirectory,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ tổ chức
  async create(user: AuthUser, input: OrganizationInput, meta: RequestMeta = {}): Promise<Organization> {
    if (user.isGuest) throw new Forbidden('Sign up before creating an organization', { reason: 'guest_not_allowed' });
    const owned = await this.access.service(async (tx) => (await tx.select({ n: count() }).from(iamOrgMemberships).where(and(eq(iamOrgMemberships.userId, user.id), eq(iamOrgMemberships.role, 'org_admin'))))[0]?.n ?? 0);
    if (owned >= ORG_CREATE_LIMIT) throw new Conflict('Organization limit reached', { reason: 'org_limit', max: ORG_CREATE_LIMIT });
    const orgId = randomUUID();
    const scope: OrgScope = { orgId, userId: user.id, role: 'org_admin' };
    await this.access.run(scope, async (tx) => {
      await tx.insert(iamOrganizations).values({ id: orgId, name: input.name, type: input.type, taxCode: input.tax_code ?? null, domain: input.domain ?? null });
      await tx.insert(iamOrgMemberships).values({ orgId, userId: user.id, role: 'org_admin', classId: null });
      await this.audit.log({ action: 'b2b.org.create', actorUserId: user.id, actorRole: 'org_admin', entityType: 'organization', entityId: orgId, after: { type: input.type }, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null }, tx);
    });
    this.logger.info({ org_id: orgId }, 'organization created');
    return this.access.run(scope, (tx) => this.dto(tx, scope));
  }

  async mine(user: AuthUser): Promise<{ data: MyOrg[] }> {
    // Chỉ membership của chính người gọi (lọc user_id tường minh) – tên lớp cần đọc ngoài app.org_id → vai trò service
    const rows = await this.access.service((tx) =>
      tx
        .select({ orgId: iamOrgMemberships.orgId, role: iamOrgMemberships.role, classId: iamOrgMemberships.classId, name: iamOrganizations.name, type: iamOrganizations.type, className: iamClasses.name })
        .from(iamOrgMemberships)
        .innerJoin(iamOrganizations, eq(iamOrganizations.id, iamOrgMemberships.orgId))
        .leftJoin(iamClasses, eq(iamClasses.id, iamOrgMemberships.classId))
        .where(eq(iamOrgMemberships.userId, user.id))
        .orderBy(desc(iamOrgMemberships.joinedAt)),
    );
    return { data: rows.map((r) => ({ org: { id: r.orgId, name: r.name, type: r.type }, role: r.role, class: r.classId && r.className ? { id: r.classId, name: r.className } : null })) };
  }

  async get(user: AuthUser, orgId: string): Promise<Organization> {
    const scope = await this.access.forOrg(user, orgId, ['org_admin', 'teacher', 'learner', 'platform_admin']);
    return this.access.run(scope, (tx) => this.dto(tx, scope));
  }

  async patch(user: AuthUser, orgId: string, patch: OrganizationPatch, meta: RequestMeta = {}): Promise<Organization> {
    const scope = await this.access.forOrg(user, orgId, ['org_admin', 'platform_admin']);
    return this.access.run(scope, async (tx) => {
      await tx
        .update(iamOrganizations)
        .set({ ...(patch.name !== undefined ? { name: patch.name } : {}), ...(patch.type !== undefined ? { type: patch.type } : {}), ...(patch.tax_code !== undefined ? { taxCode: patch.tax_code } : {}), ...(patch.domain !== undefined ? { domain: patch.domain } : {}), updatedAt: new Date() })
        .where(eq(iamOrganizations.id, orgId));
      await this.audit.log({ action: 'b2b.org.update', actorUserId: user.id, actorRole: scope.role, entityType: 'organization', entityId: orgId, after: { fields: Object.keys(patch) }, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null }, tx);
      return this.dto(tx, scope);
    });
  }

  /** Ghế đang dùng = học viên hiện có; đang chờ = lời mời học viên còn hạn */
  async seatUsage(tx: DbOrTx, orgId: string): Promise<{ used: number; pending: number }> {
    const [u] = await tx.select({ n: count() }).from(iamOrgMemberships).where(and(eq(iamOrgMemberships.orgId, orgId), eq(iamOrgMemberships.role, 'learner')));
    const [p] = await tx.select({ n: count() }).from(iamOrgInvites).where(and(eq(iamOrgInvites.orgId, orgId), eq(iamOrgInvites.role, 'learner'), eq(iamOrgInvites.status, 'pending'), gt(iamOrgInvites.expiresAt, new Date())));
    return { used: u?.n ?? 0, pending: p?.n ?? 0 };
  }

  async dto(tx: DbOrTx, scope: OrgScope): Promise<Organization> {
    const [org] = await tx.select().from(iamOrganizations).where(eq(iamOrganizations.id, scope.orgId)).limit(1);
    if (!org) throw new NotFound('organization', scope.orgId);
    // v1.2 – R1: ghế hiển thị = ghế được dùng (trả phí hoặc miễn phí năm ra mắt, lớn hơn) + nguồn ghế
    const seats = await this.billing.seatAllowance(tx, scope.orgId);
    const usage = await this.seatUsage(tx, scope.orgId);
    return orgDto(org, { seats: seats.seats, validTo: seats.valid_to, used: usage.used, pending: usage.pending, credits: await this.billing.orgBalance(tx, scope.orgId), role: scope.role, seatsSource: seats.source });
  }

  // ------------------------------------------------------------------ thành viên
  async members(user: AuthUser, orgId: string, q: { role?: OrgRole; cursor?: string; limit: number }): Promise<{ data: OrgMember[]; next_cursor: string | null }> {
    const scope = await this.access.forOrg(user, orgId, ['org_admin', 'platform_admin']);
    return this.access.run(scope, (tx) => this.memberPage(tx, and(eq(iamOrgMemberships.orgId, orgId), q.role ? eq(iamOrgMemberships.role, q.role) : undefined), q));
  }

  async classMembers(user: AuthUser, classId: string, q: { cursor?: string; limit: number }): Promise<{ data: OrgMember[]; next_cursor: string | null }> {
    const scope = await this.access.forClass(user, classId, ['org_admin', 'teacher', 'platform_admin']);
    return this.access.run(scope, (tx) => this.memberPage(tx, and(eq(iamOrgMemberships.orgId, scope.orgId), eq(iamOrgMemberships.classId, classId), eq(iamOrgMemberships.role, 'learner')), q));
  }

  private async memberPage(tx: DbOrTx, where: ReturnType<typeof and>, q: { cursor?: string; limit: number }): Promise<{ data: OrgMember[]; next_cursor: string | null }> {
    const cur = decodeCursor<{ t: string; u: string }>(q.cursor);
    const rows = await tx
      .select({ userId: iamOrgMemberships.userId, role: iamOrgMemberships.role, classId: iamOrgMemberships.classId, joinedAt: iamOrgMemberships.joinedAt, className: iamClasses.name })
      .from(iamOrgMemberships)
      .leftJoin(iamClasses, eq(iamClasses.id, iamOrgMemberships.classId))
      .where(and(where, cur ? or(lt(iamOrgMemberships.joinedAt, new Date(cur.t)), and(eq(iamOrgMemberships.joinedAt, new Date(cur.t)), lt(iamOrgMemberships.userId, cur.u))) : undefined))
      .orderBy(desc(iamOrgMemberships.joinedAt), desc(iamOrgMemberships.userId))
      .limit(q.limit + 1);
    const page = rows.slice(0, q.limit);
    const contacts = new Map((await this.directory.contacts(page.map((r) => r.userId))).map((c) => [c.id, c]));
    const last = page.at(-1);
    return {
      data: page.map((r) => ({ user_id: r.userId, display_name: contacts.get(r.userId)?.displayName ?? null, email: contacts.get(r.userId)?.email ?? null, role: r.role, class_id: r.classId, class_name: r.className ?? null, joined_at: r.joinedAt.toISOString() })),
      next_cursor: rows.length > q.limit && last ? encodeCursor({ t: last.joinedAt.toISOString(), u: last.userId }) : null,
    };
  }

  async removeMember(user: AuthUser, orgId: string, memberId: string, meta: RequestMeta = {}): Promise<void> {
    const scope = await this.access.forOrg(user, orgId, ['org_admin', 'platform_admin']);
    await this.access.run(scope, async (tx) => {
      // Khoá tổ chức – tuần tự hoá thay đổi ghế/quản trị viên
      await tx.select({ id: iamOrganizations.id }).from(iamOrganizations).where(eq(iamOrganizations.id, orgId)).for('update');
      const [m] = await tx.select().from(iamOrgMemberships).where(and(eq(iamOrgMemberships.orgId, orgId), eq(iamOrgMemberships.userId, memberId))).limit(1);
      if (!m) throw new NotFound('member', memberId);
      if (m.role === 'org_admin') {
        const [admins] = await tx.select({ n: count() }).from(iamOrgMemberships).where(and(eq(iamOrgMemberships.orgId, orgId), eq(iamOrgMemberships.role, 'org_admin')));
        if ((admins?.n ?? 0) <= 1) throw new Conflict('Cannot remove the last organization admin', { reason: 'last_org_admin' });
      }
      await tx.delete(iamOrgMemberships).where(and(eq(iamOrgMemberships.orgId, orgId), eq(iamOrgMemberships.userId, memberId)));
      await tx.update(iamClasses).set({ teacherUserId: null }).where(and(eq(iamClasses.orgId, orgId), eq(iamClasses.teacherUserId, memberId)));
      if (m.role === 'learner') await this.billing.revokeLearner(tx, orgId, memberId);
      await this.audit.log({ action: 'b2b.member.remove', actorUserId: user.id, actorRole: scope.role, entityType: 'organization', entityId: orgId, before: { member_id: memberId, role: m.role }, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null }, tx);
    });
  }

  // ------------------------------------------------------------------ lớp
  async classes(user: AuthUser, orgId: string, q: { cursor?: string; limit: number }): Promise<{ data: OrgClass[]; next_cursor: string | null }> {
    const scope = await this.access.forOrg(user, orgId, ['org_admin', 'teacher', 'platform_admin']);
    return this.access.run(scope, async (tx) => {
      const cur = decodeCursor<{ t: string; id: string }>(q.cursor);
      const rows = await tx
        .select()
        .from(iamClasses)
        .where(and(eq(iamClasses.orgId, orgId), scope.role === 'teacher' ? eq(iamClasses.teacherUserId, user.id) : undefined, cur ? or(lt(iamClasses.createdAt, new Date(cur.t)), and(eq(iamClasses.createdAt, new Date(cur.t)), lt(iamClasses.id, cur.id))) : undefined))
        .orderBy(desc(iamClasses.createdAt), desc(iamClasses.id))
        .limit(q.limit + 1);
      const page = rows.slice(0, q.limit);
      const last = page.at(-1);
      return { data: await this.classDtos(tx, page), next_cursor: rows.length > q.limit && last ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id }) : null };
    });
  }

  async classDtos(tx: DbOrTx, rows: ReadonlyArray<typeof iamClasses.$inferSelect>): Promise<OrgClass[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const members = await tx.select({ classId: iamOrgMemberships.classId, n: count() }).from(iamOrgMemberships).where(and(inArray(iamOrgMemberships.classId, ids), eq(iamOrgMemberships.role, 'learner'))).groupBy(iamOrgMemberships.classId);
    const invites = await tx.select({ classId: iamOrgInvites.classId, n: count() }).from(iamOrgInvites).where(and(inArray(iamOrgInvites.classId, ids), eq(iamOrgInvites.status, 'pending'), gt(iamOrgInvites.expiresAt, new Date()))).groupBy(iamOrgInvites.classId);
    const teachers = new Map((await this.directory.contacts([...new Set(rows.map((r) => r.teacherUserId).filter((x): x is string => !!x))])).map((c) => [c.id, c]));
    const mc = new Map(members.map((m) => [m.classId, m.n]));
    const ic = new Map(invites.map((m) => [m.classId, m.n]));
    return rows.map((r) => ({
      id: r.id,
      org_id: r.orgId,
      name: r.name,
      program: r.programCode ?? null,
      teacher: r.teacherUserId ? { id: r.teacherUserId, display_name: teachers.get(r.teacherUserId)?.displayName ?? null } : null,
      member_count: mc.get(r.id) ?? 0,
      pending_invites: ic.get(r.id) ?? 0,
      created_at: r.createdAt.toISOString(),
    }));
  }

  /** Giáo viên phụ trách phải là thành viên teacher/org_admin của tổ chức */
  private async assertTeacher(tx: DbOrTx, orgId: string, teacherId: string | null | undefined): Promise<void> {
    if (!teacherId) return;
    const [m] = await tx.select({ role: iamOrgMemberships.role }).from(iamOrgMemberships).where(and(eq(iamOrgMemberships.orgId, orgId), eq(iamOrgMemberships.userId, teacherId))).limit(1);
    if (!m || m.role === 'learner') throw new ValidationFailed({ reason: 'teacher_not_member', issues: [{ path: 'teacher_user_id', message: 'Teacher must be a teacher or admin of the organization' }] });
  }

  async createClass(user: AuthUser, orgId: string, input: ClassInput, meta: RequestMeta = {}): Promise<OrgClass> {
    const scope = await this.access.forOrg(user, orgId, ['org_admin', 'platform_admin']);
    return this.access.run(scope, async (tx) => {
      await this.assertTeacher(tx, orgId, input.teacher_user_id);
      const [row] = await tx.insert(iamClasses).values({ orgId, name: input.name, programCode: input.program ?? null, teacherUserId: input.teacher_user_id ?? null }).returning();
      if (input.teacher_user_id) await tx.update(iamOrgMemberships).set({ classId: row!.id }).where(and(eq(iamOrgMemberships.orgId, orgId), eq(iamOrgMemberships.userId, input.teacher_user_id), eq(iamOrgMemberships.role, 'teacher'), sql`${iamOrgMemberships.classId} is null`));
      await this.audit.log({ action: 'b2b.class.create', actorUserId: user.id, actorRole: scope.role, entityType: 'class', entityId: row!.id, after: { org_id: orgId, program: input.program ?? null }, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null }, tx);
      return (await this.classDtos(tx, [row!]))[0]!;
    });
  }

  async patchClass(user: AuthUser, classId: string, patch: ClassPatch, meta: RequestMeta = {}): Promise<OrgClass> {
    const scope = await this.access.forClass(user, classId, ['org_admin', 'platform_admin']);
    return this.access.run(scope, async (tx) => {
      if (patch.teacher_user_id !== undefined) await this.assertTeacher(tx, scope.orgId, patch.teacher_user_id);
      const [row] = await tx
        .update(iamClasses)
        .set({ ...(patch.name !== undefined ? { name: patch.name } : {}), ...(patch.program !== undefined ? { programCode: patch.program } : {}), ...(patch.teacher_user_id !== undefined ? { teacherUserId: patch.teacher_user_id } : {}) })
        .where(eq(iamClasses.id, classId))
        .returning();
      // Đổi chương trình của lớp → quyền theo ghế của học viên trong lớp theo chương trình mới
      if (patch.program !== undefined && patch.program !== scope.cls.programCode) {
        const learners = await tx.select({ userId: iamOrgMemberships.userId }).from(iamOrgMemberships).where(and(eq(iamOrgMemberships.classId, classId), eq(iamOrgMemberships.role, 'learner')));
        for (const l of learners) await this.billing.syncLearner(tx, scope.orgId, l.userId, [patch.program ?? null]);
      }
      await this.audit.log({ action: 'b2b.class.update', actorUserId: user.id, actorRole: scope.role, entityType: 'class', entityId: classId, after: { fields: Object.keys(patch) }, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null }, tx);
      return (await this.classDtos(tx, [row!]))[0]!;
    });
  }

  // ------------------------------------------------------------------ quỹ credit
  async allocateCredits(user: AuthUser, orgId: string, input: { user_id: string; amount: number; note?: string }, meta: RequestMeta = {}): Promise<{ org_balance: number; user_id: string; amount: number }> {
    const scope = await this.access.forOrg(user, orgId, ['org_admin', 'platform_admin']);
    return this.access.run(scope, async (tx) => {
      const [m] = await tx.select({ userId: iamOrgMemberships.userId }).from(iamOrgMemberships).where(and(eq(iamOrgMemberships.orgId, orgId), eq(iamOrgMemberships.userId, input.user_id))).limit(1);
      if (!m) throw new NotFound('member', input.user_id);
      const after = await this.billing.allocate(tx, orgId, input.user_id, input.amount, { actorId: user.id, note: input.note ?? null });
      await this.audit.log({ action: 'b2b.credits.allocate', actorUserId: user.id, actorRole: scope.role, entityType: 'organization', entityId: orgId, after: { member_id: input.user_id, amount: input.amount, org_balance: after }, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null }, tx);
      return { org_balance: after, user_id: input.user_id, amount: input.amount };
    });
  }
}

export function orgDto(org: OrgRow, x: { seats: number; validTo: string | null; used: number; pending: number; credits: number; role: Organization['my_role']; seatsSource?: 'paid' | 'launch' }): Organization {
  return {
    id: org.id,
    name: org.name,
    type: org.type,
    tax_code: org.taxCode ?? null,
    domain: org.domain ?? null,
    status: org.status,
    seats: x.seats,
    seats_used: x.used,
    seats_pending: x.pending,
    seats_valid_to: x.validTo,
    credits: x.credits,
    my_role: x.role,
    created_at: org.createdAt.toISOString(),
    seats_source: x.seatsSource ?? 'paid',
  };
}
