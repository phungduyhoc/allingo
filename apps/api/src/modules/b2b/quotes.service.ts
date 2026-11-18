import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { and, eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import type { AdminConfirmTransferInput, B2BQuote, B2BQuoteAcceptInput, B2BQuoteCreateInput } from '@allingo/schemas';
import type { AuthUser } from '../../shared/auth/auth.guard.js';
import { DbService, type DbOrTx } from '../../shared/db/db.module.js';
import type { OutboxEvent } from '../../shared/events/outbox.service.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { B2B_QUOTE_EVENTS, B2BQuotesService, PaymentsService } from '../billing/index.js';
import { NotificationService } from '../growth/index.js';
import { OrgAccessService } from './org-access.service.js';

const { iamOrgMemberships, iamOrganizations } = schema;

/**
 * Đợt 6 (S204, ADR-0052) – báo giá ghế phía tổ chức và nhân viên Allingo: kiểm vai trò trong tổ chức (OrgAccessService) rồi gọi
 * API công khai của billing trong transaction RLS tương ứng. Quản trị tổ chức xem/chấp thuận/tải PDF; nhân viên (admin/superadmin)
 * lập, gửi, huỷ, xác nhận chuyển khoản. Thông báo quản trị tổ chức khi báo giá được gửi / đã thanh toán (outbox → NotificationService).
 */
@Injectable()
export class OrgQuotesService {
  private readonly logger = getLogger({ component: 'b2b.quotes' });

  constructor(
    private readonly access: OrgAccessService,
    private readonly quotes: B2BQuotesService,
    private readonly payments: PaymentsService,
    private readonly notify: NotificationService,
    private readonly dbs: DbService,
  ) {}

  private admin<T>(user: AuthUser, fn: (tx: DbOrTx) => Promise<T>): Promise<T> {
    return this.dbs.withRls({ userId: user.id, role: 'admin' }, fn);
  }

  // ------------------------------------------------------------------ quản trị tổ chức
  async list(user: AuthUser, orgId: string, q: { cursor?: string; limit: number }): Promise<{ data: B2BQuote[]; next_cursor: string | null }> {
    const scope = await this.access.forOrg(user, orgId, ['org_admin', 'platform_admin']);
    return this.access.run(scope, async (tx) => {
      const page = await this.quotes.list(tx, orgId, { includeDrafts: scope.role === 'platform_admin', cursor: q.cursor, limit: q.limit });
      return { data: await Promise.all(page.data.map((r) => this.quotes.toDto(tx, r))), next_cursor: page.next_cursor };
    });
  }

  async get(user: AuthUser, orgId: string, quoteId: string): Promise<B2BQuote> {
    const scope = await this.access.forOrg(user, orgId, ['org_admin', 'platform_admin']);
    return this.access.run(scope, async (tx) => this.quotes.toDto(tx, await this.quotes.get(tx, quoteId, scope.role === 'platform_admin' ? undefined : orgId)));
  }

  /** Chỉ quản trị tổ chức (người đại diện ký) – nhân viên Allingo không chấp thuận thay */
  async accept(user: AuthUser, orgId: string, quoteId: string, input: B2BQuoteAcceptInput): Promise<B2BQuote> {
    const scope = await this.access.forOrg(user, orgId, ['org_admin']);
    return this.access.run(scope, async (tx) => this.quotes.toDto(tx, await this.quotes.accept(tx, orgId, quoteId, user.id, input)));
  }

  async pdf(user: AuthUser, orgId: string, quoteId: string): Promise<{ number: string; body: Buffer }> {
    const d = await this.get(user, orgId, quoteId);
    return { number: d.number, body: this.quotes.pdf(d) };
  }

  // ------------------------------------------------------------------ nhân viên Allingo
  async adminList(user: AuthUser, orgId: string, q: { cursor?: string; limit: number }): Promise<{ data: B2BQuote[]; next_cursor: string | null }> {
    await this.access.forOrg(user, orgId, ['platform_admin']);
    return this.admin(user, async (tx) => {
      const page = await this.quotes.list(tx, orgId, { includeDrafts: true, cursor: q.cursor, limit: q.limit });
      return { data: await Promise.all(page.data.map((r) => this.quotes.toDto(tx, r))), next_cursor: page.next_cursor };
    });
  }

  async adminCreate(user: AuthUser, orgId: string, input: B2BQuoteCreateInput): Promise<B2BQuote> {
    await this.access.forOrg(user, orgId, ['platform_admin']);
    return this.admin(user, async (tx) => this.quotes.toDto(tx, await this.quotes.create(tx, orgId, user.id, input)));
  }

  async adminSend(user: AuthUser, quoteId: string): Promise<B2BQuote> {
    return this.admin(user, async (tx) => this.quotes.toDto(tx, await this.quotes.send(tx, quoteId, user.id)));
  }

  async adminCancel(user: AuthUser, quoteId: string): Promise<B2BQuote> {
    return this.admin(user, async (tx) => this.quotes.toDto(tx, await this.quotes.cancel(tx, quoteId, user.id)));
  }

  confirmTransfer(user: AuthUser, orderId: string, input: AdminConfirmTransferInput, meta: { ip?: string | null; userAgent?: string | null }) {
    return this.payments.confirmBankTransfer(orderId, { reference: input.reference, amount: input.amount, paidAt: input.paid_at ? new Date(input.paid_at) : undefined, note: input.note }, user, meta);
  }

  // ------------------------------------------------------------------ thông báo quản trị tổ chức
  private async orgAdmins(orgId: string): Promise<{ ids: string[]; orgName: string | null }> {
    return this.access.service(async (tx) => {
      const rows = await tx.select({ userId: iamOrgMemberships.userId }).from(iamOrgMemberships).where(and(eq(iamOrgMemberships.orgId, orgId), eq(iamOrgMemberships.role, 'org_admin')));
      const [org] = await tx.select({ name: iamOrganizations.name }).from(iamOrganizations).where(eq(iamOrganizations.id, orgId)).limit(1);
      return { ids: rows.map((r) => r.userId), orgName: org?.name ?? null };
    });
  }

  @OnEvent(`outbox.${B2B_QUOTE_EVENTS.SENT}`)
  async onSent(ev: OutboxEvent<{ quote_id: string; org_id: string; number: string; total: number; valid_until: string; renewal: boolean }>): Promise<void> {
    const p = ev.payload;
    const { ids, orgName } = await this.orgAdmins(p.org_id);
    for (const id of ids) await this.notify.send(id, 'b2b.quote_sent', { ...p, org_name: orgName }, { dedupeKey: `quote_sent:${p.quote_id}` });
    this.logger.info({ quote_id: p.quote_id, recipients: ids.length }, 'b2b quote sent notification');
  }

  @OnEvent(`outbox.${B2B_QUOTE_EVENTS.PAID}`)
  async onPaid(ev: OutboxEvent<{ quote_id: string; org_id: string; number: string; seats: number; valid_to: string }>): Promise<void> {
    const p = ev.payload;
    const { ids, orgName } = await this.orgAdmins(p.org_id);
    for (const id of ids) await this.notify.send(id, 'b2b.quote_paid', { ...p, org_name: orgName }, { dedupeKey: `quote_paid:${p.quote_id}` });
  }
}
