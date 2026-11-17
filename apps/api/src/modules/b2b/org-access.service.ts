import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import type { OrgRole, OrgViewerRole } from '@allingo/schemas';
import type { AuthUser } from '../../shared/auth/auth.guard.js';
import { DbService, type DbOrTx } from '../../shared/db/db.module.js';
import { Forbidden, NotFound } from '../../shared/http/errors.js';

const { iamOrganizations, iamOrgMemberships, iamClasses } = schema;

export type ClassRow = typeof iamClasses.$inferSelect;

/** Phạm vi truy cập một tổ chức của người gọi – quyết định SET LOCAL app.* của transaction (RLS – CLAUDE.md §5.10) */
export interface OrgScope {
  orgId: string;
  userId: string;
  role: OrgViewerRole;
}

const PLATFORM_ROLES = new Set(['admin', 'superadmin']);

/**
 * Đợt 3 – ngữ cảnh tổ chức (ADR-0045): vai trò của người gọi trong tổ chức suy từ `iam.org_memberships` (không tin tham số client),
 * admin hệ thống (admin/superadmin) = `platform_admin` với mọi tổ chức. Mọi đọc/ghi dữ liệu tổ chức chạy trong `run(scope)` –
 * transaction đặt `app.user_id`, `app.org_id`, `app.role` để policy RLS lọc ở DB (vai trò DB không BYPASSRLS).
 * `service()` (app.role = service) chỉ dùng cho tra cứu nội bộ có điều kiện tường minh: suy org_id từ id lớp / token lời mời,
 * danh sách tổ chức của chính người gọi.
 */
@Injectable()
export class OrgAccessService {
  constructor(private readonly dbs: DbService) {}

  isPlatform(user: Pick<AuthUser, 'roles'>): boolean {
    return user.roles.some((r) => PLATFORM_ROLES.has(r));
  }

  run<T>(scope: OrgScope, fn: (tx: DbOrTx) => Promise<T>): Promise<T> {
    return this.dbs.withRls({ userId: scope.userId, orgId: scope.orgId, role: scope.role === 'platform_admin' ? 'admin' : scope.role }, fn);
  }

  service<T>(fn: (tx: DbOrTx) => Promise<T>): Promise<T> {
    return this.dbs.withRls({ role: 'service' }, fn);
  }

  /** Vai trò trong tổ chức (đọc bằng app.user_id – policy cho phép thấy membership của chính mình); không là thành viên → null */
  async roleIn(userId: string, orgId: string, db?: DbOrTx): Promise<OrgRole | null> {
    const q = (tx: DbOrTx) => tx.select({ role: iamOrgMemberships.role }).from(iamOrgMemberships).where(and(eq(iamOrgMemberships.orgId, orgId), eq(iamOrgMemberships.userId, userId))).limit(1);
    const [m] = db ? await q(db) : await this.dbs.withRls({ userId, role: 'learner' }, q);
    return m?.role ?? null;
  }

  /** Tổ chức tồn tại và người gọi có vai trò thuộc `allowed`; không là thành viên → 404 (không lộ sự tồn tại), thiếu quyền → 403 */
  async forOrg(user: AuthUser, orgId: string, allowed: readonly OrgViewerRole[]): Promise<OrgScope> {
    const [org] = await this.dbs.db.select({ id: iamOrganizations.id }).from(iamOrganizations).where(eq(iamOrganizations.id, orgId)).limit(1);
    if (!org) throw new NotFound('organization', orgId);
    const role: OrgViewerRole | null = this.isPlatform(user) ? 'platform_admin' : await this.roleIn(user.id, orgId);
    if (!role) throw new NotFound('organization', orgId);
    if (!allowed.includes(role)) throw new Forbidden('Organization role required', { reason: 'org_role_required', required: allowed });
    return { orgId, userId: user.id, role };
  }

  /** Lớp + phạm vi tổ chức; giáo viên chỉ với lớp mình phụ trách (403 `not_class_teacher`) */
  async forClass(user: AuthUser, classId: string, allowed: readonly OrgViewerRole[]): Promise<OrgScope & { cls: ClassRow }> {
    const [cls] = await this.service((tx) => tx.select().from(iamClasses).where(eq(iamClasses.id, classId)).limit(1));
    if (!cls) throw new NotFound('class', classId);
    let scope: OrgScope;
    try {
      scope = await this.forOrg(user, cls.orgId, allowed);
    } catch (err) {
      if (err instanceof NotFound) throw new NotFound('class', classId);
      throw err;
    }
    if (scope.role === 'teacher' && cls.teacherUserId !== user.id) throw new Forbidden('Only the class teacher can do this', { reason: 'not_class_teacher' });
    return { ...scope, cls };
  }
}
