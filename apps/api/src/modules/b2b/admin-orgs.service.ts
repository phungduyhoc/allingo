import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, ilike, inArray, lt, or } from 'drizzle-orm';
import { schema } from '@allingo/db';
import type { AdminOrg, AdminOrgSeats } from '@allingo/schemas';
import type { AuthUser } from '../../shared/auth/auth.guard.js';
import { DbService, type DbOrTx } from '../../shared/db/db.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { decodeCursor, encodeCursor } from '../../shared/http/cursor.js';
import { NotFound } from '../../shared/http/errors.js';
import { OrgBillingService } from '../billing/index.js';
import type { RequestMeta } from './orgs.service.js';

const { iamOrganizations, iamOrgMemberships } = schema;
type OrgRow = typeof iamOrganizations.$inferSelect;

/**
 * Đợt 3 – admin hệ thống quản lý tổ chức B2B: danh sách (ghế, thành viên, quỹ) và cấp ghế + credit theo hợp đồng (A342 – trước khi
 * có luồng bán B2B ở Đợt 6). Chạy với app.role = admin (policy RLS cho phép đọc/ghi hàng của mọi tổ chức); ghi audit.
 */
@Injectable()
export class AdminOrgsService {
  constructor(
    private readonly dbs: DbService,
    private readonly billing: OrgBillingService,
    private readonly audit: AuditService,
  ) {}

  private asAdmin<T>(user: AuthUser, fn: (tx: DbOrTx) => Promise<T>): Promise<T> {
    return this.dbs.withRls({ userId: user.id, role: 'admin' }, fn);
  }

  async list(user: AuthUser, q: { q?: string; cursor?: string; limit: number }): Promise<{ data: AdminOrg[]; next_cursor: string | null }> {
    return this.asAdmin(user, async (tx) => {
      const cur = decodeCursor<{ t: string; id: string }>(q.cursor);
      const rows = await tx
        .select()
        .from(iamOrganizations)
        .where(and(q.q ? ilike(iamOrganizations.name, `%${q.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`) : undefined, cur ? or(lt(iamOrganizations.createdAt, new Date(cur.t)), and(eq(iamOrganizations.createdAt, new Date(cur.t)), lt(iamOrganizations.id, cur.id))) : undefined))
        .orderBy(desc(iamOrganizations.createdAt), desc(iamOrganizations.id))
        .limit(q.limit + 1);
      const page = rows.slice(0, q.limit);
      const last = page.at(-1);
      return { data: await this.dtos(tx, page), next_cursor: rows.length > q.limit && last ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id }) : null };
    });
  }

  private async dtos(tx: DbOrTx, rows: OrgRow[]): Promise<AdminOrg[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const members = await tx.select({ orgId: iamOrgMemberships.orgId, role: iamOrgMemberships.role, n: count() }).from(iamOrgMemberships).where(inArray(iamOrgMemberships.orgId, ids)).groupBy(iamOrgMemberships.orgId, iamOrgMemberships.role);
    const out: AdminOrg[] = [];
    for (const r of rows) {
      const m = members.filter((x) => x.orgId === r.id);
      const seats = await this.billing.seatSummary(tx, r.id);
      out.push({
        id: r.id,
        name: r.name,
        type: r.type,
        status: r.status,
        members: m.reduce((t, x) => t + x.n, 0),
        learners: m.find((x) => x.role === 'learner')?.n ?? 0,
        seats: seats.seats,
        seats_valid_to: seats.valid_to,
        credits: await this.billing.orgBalance(tx, r.id),
        created_at: r.createdAt.toISOString(),
      });
    }
    return out;
  }

  async grantSeats(user: AuthUser, orgId: string, input: AdminOrgSeats, meta: RequestMeta = {}): Promise<AdminOrg> {
    return this.asAdmin(user, async (tx) => {
      const [org] = await tx.select().from(iamOrganizations).where(eq(iamOrganizations.id, orgId)).for('update');
      if (!org) throw new NotFound('organization', orgId);
      const subscriptionId = await this.billing.grantSeats(tx, orgId, { seats: input.seats, validTo: new Date(input.valid_to) });
      if (input.credits) await this.billing.grantOrgCredits(tx, orgId, input.credits, { actorId: user.id, note: input.note });
      const extended = await this.billing.extendLearners(tx, orgId);
      await this.audit.log({ action: 'b2b.seats.grant', actorUserId: user.id, actorRole: 'admin', entityType: 'organization', entityId: orgId, after: { subscription_id: subscriptionId, seats: input.seats, valid_to: input.valid_to, credits: input.credits ?? 0, extended_entitlements: extended, note: input.note }, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null }, tx);
      return (await this.dtos(tx, [org]))[0]!;
    });
  }
}
