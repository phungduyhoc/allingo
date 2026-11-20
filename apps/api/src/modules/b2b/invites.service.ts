import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, inArray, lt, or } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { maskEmail, ORG_INVITE_TTL_DAYS, type InviteResult, type MyOrg, type OrgInvite, type OrgInvitePublic, type OrgRole } from '@allingo/schemas';
import { ENV, type Env } from '../../config/env.js';
import type { AuthUser } from '../../shared/auth/auth.guard.js';
import { type DbOrTx } from '../../shared/db/db.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { decodeCursor, encodeCursor } from '../../shared/http/cursor.js';
import { Conflict, Forbidden, NotFound } from '../../shared/http/errors.js';
import { MailerService } from '../../shared/notify/mailer.service.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { OrgBillingService } from '../billing/index.js';
import { NotificationService, NOTIFICATION_TEMPLATES, renderNotification } from '../growth/index.js';
import { UsersService } from '../iam/index.js';
import { OrgAccessService, type OrgScope } from './org-access.service.js';
import type { RequestMeta } from './orgs.service.js';

const { iamOrganizations, iamOrgMemberships, iamClasses, iamOrgInvites } = schema;
type InviteRow = typeof iamOrgInvites.$inferSelect;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

interface PendingMail {
  inviteId: string;
  email: string;
  token: string;
  role: OrgRole;
  orgName: string;
  className: string | null;
  inviterName: string | null;
}

/**
 * Đợt 3 – lời mời vào tổ chức (ADR-0045, A341–A343): mỗi email một lời mời (token ngẫu nhiên 32 byte, DB chỉ lưu SHA-256, hạn 14 ngày),
 * gửi email (kèm liên kết) + thông báo trong app nếu email đã có tài khoản. Học viên tự chấp nhận – không thêm thẳng người khác vào
 * lớp (dữ liệu học tập của họ sẽ hiện trong báo cáo lớp). Ghế: học viên + lời mời học viên đang chờ ≤ số ghế; chấp nhận khoá hàng
 * tổ chức để tuần tự hoá.
 */
@Injectable()
export class InvitesService {
  private readonly logger = getLogger({ component: 'b2b.invites' });

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly access: OrgAccessService,
    private readonly billing: OrgBillingService,
    private readonly users: UsersService,
    private readonly notify: NotificationService,
    private readonly mailer: MailerService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ tạo lời mời
  async inviteStaff(user: AuthUser, orgId: string, input: { emails: string[]; role: 'teacher' | 'org_admin' }, meta: RequestMeta = {}): Promise<InviteResult> {
    const scope = await this.access.forOrg(user, orgId, ['org_admin', 'platform_admin']);
    return this.create(user, scope, input.emails, input.role, null, meta);
  }

  async inviteLearners(user: AuthUser, classId: string, input: { emails: string[] }, meta: RequestMeta = {}): Promise<InviteResult> {
    const scope = await this.access.forClass(user, classId, ['org_admin', 'teacher', 'platform_admin']);
    return this.create(user, scope, input.emails, 'learner', scope.cls, meta);
  }

  private async create(user: AuthUser, scope: OrgScope, emails: string[], role: OrgRole, cls: { id: string; name: string } | null, meta: RequestMeta): Promise<InviteResult> {
    const mails: PendingMail[] = [];
    const result = await this.access.run(scope, async (tx) => {
      const [org] = await tx.select({ id: iamOrganizations.id, name: iamOrganizations.name }).from(iamOrganizations).where(eq(iamOrganizations.id, scope.orgId)).for('update');
      const skipped: InviteResult['skipped'] = [];
      const fresh: string[] = [];
      const pending = new Set((await tx.select({ email: iamOrgInvites.email }).from(iamOrgInvites).where(and(eq(iamOrgInvites.orgId, scope.orgId), inArray(iamOrgInvites.email, emails), eq(iamOrgInvites.status, 'pending'), gt(iamOrgInvites.expiresAt, new Date())))).map((r) => r.email.toLowerCase()));
      for (const email of emails) {
        if (pending.has(email)) {
          skipped.push({ email, reason: 'already_invited' });
          continue;
        }
        const existing = await this.users.findByEmail(email);
        const current = existing ? await this.access.roleIn(existing.id, scope.orgId, tx) : null;
        // Đã cùng vai trò (học viên: trong tổ chức) → bỏ qua; khác vai trò → lời mời đổi vai trò khi chấp nhận
        if (current && (current === role || (role === 'learner' && current !== 'learner'))) {
          skipped.push({ email, reason: 'already_member' });
          continue;
        }
        fresh.push(email);
      }
      if (role === 'learner' && fresh.length) {
        // v1.2 – R1: ghế trả phí hoặc ghế miễn phí năm ra mắt (lớn hơn)
        const seats = await this.billing.seatAllowance(tx, scope.orgId);
        const usage = await this.usage(tx, scope.orgId);
        if (usage.used + usage.pending + fresh.length > seats.seats) throw new Conflict('Not enough learner seats', { reason: 'seats_exhausted', seats: seats.seats, used: usage.used + usage.pending, requested: fresh.length });
      }
      // Lời mời cũ đã hết hạn của cùng email → huỷ (chỉ một lời mời chờ / email – ux_org_invites_pending)
      if (fresh.length) await tx.update(iamOrgInvites).set({ status: 'revoked' }).where(and(eq(iamOrgInvites.orgId, scope.orgId), inArray(iamOrgInvites.email, fresh), eq(iamOrgInvites.status, 'pending')));
      const invited: InviteResult['invited'] = [];
      const expiresAt = new Date(Date.now() + ORG_INVITE_TTL_DAYS * 86_400_000);
      const inviter = await this.users.findById(user.id);
      for (const email of fresh) {
        const token = randomBytes(32).toString('base64url');
        const [row] = await tx.insert(iamOrgInvites).values({ orgId: scope.orgId, email, role, classId: cls?.id ?? null, tokenHash: hashToken(token), invitedBy: user.id, expiresAt }).returning({ id: iamOrgInvites.id });
        invited.push({ email, invite_id: row!.id });
        mails.push({ inviteId: row!.id, email, token, role, orgName: org!.name, className: cls?.name ?? null, inviterName: inviter?.displayName ?? null });
      }
      if (invited.length) await this.audit.log({ action: 'b2b.invite.create', actorUserId: user.id, actorRole: scope.role, entityType: 'organization', entityId: scope.orgId, after: { role, class_id: cls?.id ?? null, count: invited.length }, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null }, tx);
      return { invited, skipped };
    });
    // Sau commit: email + thông báo trong app (lỗi gửi không huỷ lời mời – người quản trị gửi lại bằng cách mời lại sau khi huỷ)
    for (const m of mails) await this.deliver(m).catch((err: Error) => this.logger.warn({ invite_id: m.inviteId, err: err.message.slice(0, 200) }, 'org invite delivery failed'));
    return result;
  }

  private async usage(tx: DbOrTx, orgId: string): Promise<{ used: number; pending: number }> {
    const learners = await tx.select({ userId: iamOrgMemberships.userId }).from(iamOrgMemberships).where(and(eq(iamOrgMemberships.orgId, orgId), eq(iamOrgMemberships.role, 'learner')));
    const pending = await tx.select({ id: iamOrgInvites.id }).from(iamOrgInvites).where(and(eq(iamOrgInvites.orgId, orgId), eq(iamOrgInvites.role, 'learner'), eq(iamOrgInvites.status, 'pending'), gt(iamOrgInvites.expiresAt, new Date())));
    return { used: learners.length, pending: pending.length };
  }

  private async deliver(m: PendingMail): Promise<void> {
    const web = this.env.WEB_PUBLIC_URL.replace(/\/+$/, '');
    const existing = await this.users.findByEmail(m.email);
    const locale = existing?.uiLocale === 'en' ? 'en' : 'vi';
    const data = { org_name: m.orgName, class_name: m.className ?? '', role: m.role, inviter: m.inviterName ?? '', token: m.token, link: `${web}/${locale}/org-invites/${m.token}`, expires_at: new Date(Date.now() + ORG_INVITE_TTL_DAYS * 86_400_000).toISOString() };
    const def = NOTIFICATION_TEMPLATES['b2b.org_invite'];
    const rendered = renderNotification(def, locale, data, { appUrl: `${web}/${locale}`, manageUrl: `${web}/${locale}/settings/notifications`, unsubscribeUrl: null });
    await this.mailer.send({ to: m.email, subject: rendered.subject, text: rendered.text, html: rendered.html, tags: { kind: 'org_invite' } });
    if (existing) await this.notify.send(existing.id, 'b2b.org_invite', data, { channels: ['inapp'] });
  }

  // ------------------------------------------------------------------ xem / huỷ
  async list(user: AuthUser, orgId: string, q: { class_id?: string; cursor?: string; limit: number }): Promise<{ data: OrgInvite[]; next_cursor: string | null }> {
    let scope: OrgScope;
    if (q.class_id) {
      const c = await this.access.forClass(user, q.class_id, ['org_admin', 'teacher', 'platform_admin']);
      if (c.orgId !== orgId) throw new NotFound('class', q.class_id);
      scope = c;
    } else {
      scope = await this.access.forOrg(user, orgId, ['org_admin', 'platform_admin']);
    }
    return this.access.run(scope, async (tx) => {
      const cur = decodeCursor<{ t: string; id: string }>(q.cursor);
      const rows = await tx
        .select({ inv: iamOrgInvites, className: iamClasses.name })
        .from(iamOrgInvites)
        .leftJoin(iamClasses, eq(iamClasses.id, iamOrgInvites.classId))
        .where(and(eq(iamOrgInvites.orgId, orgId), eq(iamOrgInvites.status, 'pending'), gt(iamOrgInvites.expiresAt, new Date()), q.class_id ? eq(iamOrgInvites.classId, q.class_id) : undefined, cur ? or(lt(iamOrgInvites.createdAt, new Date(cur.t)), and(eq(iamOrgInvites.createdAt, new Date(cur.t)), lt(iamOrgInvites.id, cur.id))) : undefined))
        .orderBy(desc(iamOrgInvites.createdAt), desc(iamOrgInvites.id))
        .limit(q.limit + 1);
      const page = rows.slice(0, q.limit);
      const last = page.at(-1);
      return { data: page.map((r) => inviteDto(r.inv, r.className ?? null)), next_cursor: rows.length > q.limit && last ? encodeCursor({ t: last.inv.createdAt.toISOString(), id: last.inv.id }) : null };
    });
  }

  async revoke(user: AuthUser, orgId: string, inviteId: string, meta: RequestMeta = {}): Promise<void> {
    const scope = await this.access.forOrg(user, orgId, ['org_admin', 'teacher', 'platform_admin']);
    await this.access.run(scope, async (tx) => {
      const [inv] = await tx.select({ inv: iamOrgInvites, teacher: iamClasses.teacherUserId }).from(iamOrgInvites).leftJoin(iamClasses, eq(iamClasses.id, iamOrgInvites.classId)).where(and(eq(iamOrgInvites.id, inviteId), eq(iamOrgInvites.orgId, orgId), eq(iamOrgInvites.status, 'pending'))).limit(1);
      if (!inv) throw new NotFound('invite', inviteId);
      // Giáo viên chỉ huỷ lời mời vào lớp mình phụ trách
      if (scope.role === 'teacher' && inv.teacher !== user.id) throw new Forbidden('Only the class teacher can do this', { reason: 'not_class_teacher' });
      await tx.update(iamOrgInvites).set({ status: 'revoked' }).where(eq(iamOrgInvites.id, inviteId));
      await this.audit.log({ action: 'b2b.invite.revoke', actorUserId: user.id, actorRole: scope.role, entityType: 'organization', entityId: orgId, before: { invite_id: inviteId }, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null }, tx);
    });
  }

  /** Tra lời mời theo token (vai trò service – người được mời chưa thuộc tổ chức) */
  private async byToken(token: string): Promise<{ inv: InviteRow; orgName: string; className: string | null } | null> {
    const [r] = await this.access.service((tx) =>
      tx.select({ inv: iamOrgInvites, orgName: iamOrganizations.name, className: iamClasses.name }).from(iamOrgInvites).innerJoin(iamOrganizations, eq(iamOrganizations.id, iamOrgInvites.orgId)).leftJoin(iamClasses, eq(iamClasses.id, iamOrgInvites.classId)).where(eq(iamOrgInvites.tokenHash, hashToken(token))).limit(1),
    );
    return r ? { inv: r.inv, orgName: r.orgName, className: r.className ?? null } : null;
  }

  async view(user: AuthUser, token: string): Promise<OrgInvitePublic> {
    const r = await this.byToken(token);
    if (!r) throw new NotFound('invite', 'token');
    const me = user.isGuest ? null : await this.users.findById(user.id);
    const status = r.inv.status === 'pending' && r.inv.expiresAt.getTime() < Date.now() ? 'expired' : (r.inv.status as OrgInvitePublic['status']);
    return {
      org: { id: r.inv.orgId, name: r.orgName },
      role: r.inv.role,
      class: r.inv.classId && r.className ? { id: r.inv.classId, name: r.className } : null,
      email_hint: maskEmail(r.inv.email),
      email_matches: !!me?.email && me.email.toLowerCase() === r.inv.email.toLowerCase(),
      status,
      expires_at: r.inv.expiresAt.toISOString(),
    };
  }

  // ------------------------------------------------------------------ chấp nhận
  async accept(user: AuthUser, token: string, meta: RequestMeta = {}): Promise<MyOrg> {
    if (user.isGuest) throw new Forbidden('Sign up before accepting an invitation', { reason: 'guest_not_allowed' });
    const r = await this.byToken(token);
    if (!r) throw new NotFound('invite', 'token');
    const inv = r.inv;
    if (inv.status === 'accepted' && inv.acceptedBy === user.id) return { org: { id: inv.orgId, name: r.orgName, type: '' }, role: inv.role, class: inv.classId && r.className ? { id: inv.classId, name: r.className } : null };
    if (inv.status !== 'pending') throw new Conflict('Invitation is no longer valid', { reason: 'invite_used' });
    if (inv.expiresAt.getTime() < Date.now()) throw new Conflict('Invitation has expired', { reason: 'invite_expired' });
    const me = await this.users.findById(user.id);
    if (!me?.email || me.email.toLowerCase() !== inv.email.toLowerCase()) throw new Forbidden('This invitation was sent to another email address', { reason: 'invite_email_mismatch', email_hint: maskEmail(inv.email) });
    const scope: OrgScope = { orgId: inv.orgId, userId: user.id, role: inv.role };
    return this.access.run(scope, async (tx) => {
      const [org] = await tx.select({ id: iamOrganizations.id, name: iamOrganizations.name, type: iamOrganizations.type }).from(iamOrganizations).where(eq(iamOrganizations.id, inv.orgId)).for('update');
      const [fresh] = await tx.select({ status: iamOrgInvites.status }).from(iamOrgInvites).where(eq(iamOrgInvites.id, inv.id)).limit(1);
      if (fresh?.status !== 'pending') throw new Conflict('Invitation is no longer valid', { reason: 'invite_used' });
      const [existing] = await tx.select().from(iamOrgMemberships).where(and(eq(iamOrgMemberships.orgId, inv.orgId), eq(iamOrgMemberships.userId, user.id))).limit(1);
      if (inv.role === 'learner' && existing?.role !== 'learner') {
        const seats = await this.billing.seatAllowance(tx, inv.orgId);
        const { used } = await this.usage(tx, inv.orgId);
        if (used >= seats.seats) throw new Conflict('Not enough learner seats', { reason: 'seats_exhausted', seats: seats.seats, used });
      }
      // Lớp của lời mời có thể đã bị xoá (class_id SET NULL) – giữ lớp hiện tại của thành viên
      const classId = inv.classId ?? existing?.classId ?? null;
      if (existing) await tx.update(iamOrgMemberships).set({ role: inv.role, classId }).where(and(eq(iamOrgMemberships.orgId, inv.orgId), eq(iamOrgMemberships.userId, user.id)));
      else await tx.insert(iamOrgMemberships).values({ orgId: inv.orgId, userId: user.id, role: inv.role, classId });
      await tx.update(iamOrgInvites).set({ status: 'accepted', acceptedBy: user.id, acceptedAt: new Date() }).where(eq(iamOrgInvites.id, inv.id));
      if (inv.role === 'learner') {
        const [cls] = classId ? await tx.select({ program: iamClasses.programCode }).from(iamClasses).where(eq(iamClasses.id, classId)).limit(1) : [];
        await this.billing.syncLearner(tx, inv.orgId, user.id, [cls?.program ?? null]);
      } else if (existing?.role === 'learner') {
        await this.billing.revokeLearner(tx, inv.orgId, user.id);
      }
      await this.audit.log({ action: 'b2b.invite.accept', actorUserId: user.id, actorRole: inv.role, entityType: 'organization', entityId: inv.orgId, after: { invite_id: inv.id, role: inv.role, class_id: classId }, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null }, tx);
      return { org: { id: org!.id, name: org!.name, type: org!.type }, role: inv.role, class: classId && r.className ? { id: classId, name: r.className } : null };
    });
  }
}

export function inviteDto(inv: InviteRow, className: string | null): OrgInvite {
  return { id: inv.id, email: inv.email, role: inv.role, class_id: inv.classId, class_name: className, status: inv.status as OrgInvite['status'], expires_at: inv.expiresAt.toISOString(), created_at: inv.createdAt.toISOString() };
}
