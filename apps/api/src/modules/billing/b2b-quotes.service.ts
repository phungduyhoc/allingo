import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNull, lt, lte, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { b2bQuoteTotals, b2bTransferContent, defaultB2BDiscountPct, type B2BBuyer, type B2BQuote, type B2BQuoteAcceptInput, type B2BQuoteCreateInput } from '@allingo/schemas';
import { ENV, type Env } from '../../config/env.js';
import { CLOCK, type Clock } from '../../shared/clock/clock.module.js';
import { DbService, type DbOrTx } from '../../shared/db/db.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { decodeCursor, encodeCursor } from '../../shared/http/cursor.js';
import { Conflict, FeatureDisabled, NotFound } from '../../shared/http/errors.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { buildSimplePdf } from './invoices/minimal-pdf.js';
import { stripVietnamese } from './invoices/einvoice-provider.js';
import { B2B_SEAT_PLAN_CODE, OrgBillingService } from './org-billing.service.js';
import { addMonths } from './subscription-periods.js';
import { FeatureFlagService } from './feature-flags.service.js';
import { CHECKOUT_FLAG } from './orders.service.js';

const { billingB2BQuotes, billingPlans, billingPrices, billingOrders, billingSubscriptions, iamOrganizations, iamUsers } = schema;
export type QuoteRow = typeof billingB2BQuotes.$inferSelect;

/** Sự kiện outbox của báo giá (b2b module nghe để thông báo / đồng bộ quyền học viên) */
export const B2B_QUOTE_EVENTS = { SENT: 'b2b_quote.sent', PAID: 'b2b_quote.paid' } as const;

const OPEN = ['draft', 'sent', 'accepted'] as const;
const DAY = 86_400_000;

/**
 * Đợt 6 (S204, ADR-0052) – bán gói B2B bằng báo giá ghế. Mọi hàm nhận `tx` của transaction đã đặt RLS (`app.org_id` của tổ chức,
 * hoặc `app.role = admin|service`) – bảng `billing.b2b_quotes` có RLS theo org_id. Đơn hàng sinh ra khi chấp thuận là đơn của
 * người chấp thuận (org_id NULL) → thanh toán qua cổng, đối soát, hoá đơn theo MST dùng chung luồng B2C; khi đơn đã trả, ghế được
 * cấp ở `fulfillPaidOrder` (ngữ cảnh service) và module b2b gia hạn quyền học viên khi nhận `b2b_quote.paid`.
 */
@Injectable()
export class B2BQuotesService {
  private readonly logger = getLogger({ component: 'billing.b2b_quotes' });

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly dbs: DbService,
    private readonly orgBilling: OrgBillingService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly flags: FeatureFlagService,
  ) {}

  /**
   * v1.2 – R1: báo giá dẫn tới thanh toán (lập/gửi/chấp thuận, job gia hạn) chỉ chạy khi bật bán hàng `ff.billing.checkout` – năm ra mắt
   * tắt checkout → 503 `feature_disabled` (tổ chức dùng ghế miễn phí – OrgBillingService.seatAllowance).
   */
  async assertCheckout(userId: string | null): Promise<void> {
    if (!(await this.flags.isEnabled(CHECKOUT_FLAG, { userId }))) throw new FeatureDisabled(CHECKOUT_FLAG);
  }

  private now(): Date {
    return new Date(this.clock.now());
  }

  get termsVersion(): string {
    return this.env.B2B_TERMS_VERSION;
  }

  /** Gói b2b_seat + giá niêm yết VND/ghế/tháng đang hiệu lực */
  async listPrice(tx: DbOrTx): Promise<{ planId: string; priceId: string; unitPrice: number }> {
    const [r] = await tx
      .select({ planId: billingPlans.id, priceId: billingPrices.id, amount: billingPrices.amount })
      .from(billingPlans)
      .innerJoin(billingPrices, eq(billingPrices.planId, billingPlans.id))
      .where(and(eq(billingPlans.code, B2B_SEAT_PLAN_CODE), eq(billingPrices.currency, 'VND'), sql`(${billingPrices.validTo} is null or ${billingPrices.validTo} > now())`))
      .orderBy(desc(billingPrices.validFrom))
      .limit(1);
    if (!r) throw new NotFound('price', B2B_SEAT_PLAN_CODE);
    return { planId: r.planId, priceId: r.priceId, unitPrice: Math.round(Number(r.amount)) };
  }

  private newNumber(now: Date): string {
    const ymd = now.toISOString().slice(2, 10).replace(/-/g, '');
    return `Q${ymd}-${randomBytes(3).toString('hex').toUpperCase()}`;
  }

  async create(tx: DbOrTx, orgId: string, actorId: string | null, input: B2BQuoteCreateInput & { renewalOf?: string | null }): Promise<QuoteRow> {
    if (actorId) await this.assertCheckout(actorId);
    const [org] = await tx.select({ id: iamOrganizations.id }).from(iamOrganizations).where(eq(iamOrganizations.id, orgId)).limit(1);
    if (!org) throw new NotFound('organization', orgId);
    const now = this.now();
    const unitPrice = input.unit_price ?? (await this.listPrice(tx)).unitPrice;
    const discountPct = input.discount_pct ?? defaultB2BDiscountPct(input.seats, input.months);
    const t = b2bQuoteTotals({ seats: input.seats, months: input.months, unitPrice, discountPct });
    const [row] = await tx
      .insert(billingB2BQuotes)
      .values({
        orgId,
        number: this.newNumber(now),
        status: input.send ? 'sent' : 'draft',
        seats: input.seats,
        months: input.months,
        unitPrice: String(unitPrice),
        discountPct: String(discountPct),
        subtotal: String(t.subtotal),
        discount: String(t.discount),
        total: String(t.total),
        validUntil: new Date(now.getTime() + (input.valid_days ?? 14) * DAY),
        notes: input.notes ?? null,
        renewalOf: input.renewalOf ?? null,
        createdBy: actorId,
        sentAt: input.send ? now : null,
      })
      .returning();
    if (input.send) await this.emitSent(tx, row!);
    await this.audit.log({ action: 'b2b.quote.create', actorUserId: actorId, actorRole: actorId ? 'admin' : 'system', entityType: 'b2b_quote', entityId: row!.id, after: { org_id: orgId, number: row!.number, seats: input.seats, months: input.months, unit_price: unitPrice, discount_pct: discountPct, total: t.total, status: row!.status, renewal_of: input.renewalOf ?? null } }, tx);
    return row!;
  }

  private async emitSent(tx: DbOrTx, q: QuoteRow): Promise<void> {
    await this.outbox.write(tx, { aggregateType: 'b2b_quote', aggregateId: q.id, eventType: B2B_QUOTE_EVENTS.SENT, payload: { quote_id: q.id, org_id: q.orgId, number: q.number, total: Number(q.total), valid_until: q.validUntil.toISOString(), renewal: !!q.renewalOf } });
  }

  async get(tx: DbOrTx, quoteId: string, orgId?: string): Promise<QuoteRow> {
    const [q] = await tx
      .select()
      .from(billingB2BQuotes)
      .where(and(eq(billingB2BQuotes.id, quoteId), orgId ? eq(billingB2BQuotes.orgId, orgId) : undefined))
      .limit(1);
    // Tổ chức không thấy bản nháp của nhân viên
    if (!q || (orgId && q.status === 'draft')) throw new NotFound('quote', quoteId);
    return q;
  }

  async list(tx: DbOrTx, orgId: string, opts: { includeDrafts: boolean; cursor?: string; limit: number }): Promise<{ data: QuoteRow[]; next_cursor: string | null }> {
    const c = opts.cursor ? decodeCursor<{ t: string; id: string }>(opts.cursor) : null;
    const rows = await tx
      .select()
      .from(billingB2BQuotes)
      .where(
        and(
          eq(billingB2BQuotes.orgId, orgId),
          opts.includeDrafts ? undefined : sql`${billingB2BQuotes.status} <> 'draft'`,
          c ? sql`(${billingB2BQuotes.createdAt}, ${billingB2BQuotes.id}) < (${c.t}::timestamptz, ${c.id}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(billingB2BQuotes.createdAt), desc(billingB2BQuotes.id))
      .limit(opts.limit + 1);
    const page = rows.slice(0, opts.limit);
    const last = page.at(-1);
    return { data: page, next_cursor: rows.length > opts.limit && last ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id }) : null };
  }

  async send(tx: DbOrTx, quoteId: string, actorId: string): Promise<QuoteRow> {
    await this.assertCheckout(actorId);
    const q = await this.lock(tx, quoteId);
    if (q.status !== 'draft') throw new Conflict('Only draft quotes can be sent', { reason: 'quote_not_draft', status: q.status });
    const now = this.now();
    const [row] = await tx.update(billingB2BQuotes).set({ status: 'sent', sentAt: now }).where(eq(billingB2BQuotes.id, q.id)).returning();
    await this.emitSent(tx, row!);
    await this.audit.log({ action: 'b2b.quote.send', actorUserId: actorId, actorRole: 'admin', entityType: 'b2b_quote', entityId: q.id, after: { number: q.number } }, tx);
    return row!;
  }

  async cancel(tx: DbOrTx, quoteId: string, actorId: string): Promise<QuoteRow> {
    const q = await this.lock(tx, quoteId);
    if (!(OPEN as readonly string[]).includes(q.status)) throw new Conflict('Quote cannot be cancelled', { reason: 'quote_not_open', status: q.status });
    if (q.orderId) await tx.update(billingOrders).set({ status: 'cancelled' }).where(and(eq(billingOrders.id, q.orderId), inArray(billingOrders.status, ['pending', 'failed'])));
    const [row] = await tx.update(billingB2BQuotes).set({ status: 'cancelled' }).where(eq(billingB2BQuotes.id, q.id)).returning();
    await this.audit.log({ action: 'b2b.quote.cancel', actorUserId: actorId, actorRole: 'admin', entityType: 'b2b_quote', entityId: q.id, before: { status: q.status }, after: { status: 'cancelled' } }, tx);
    return row!;
  }

  private async lock(tx: DbOrTx, quoteId: string): Promise<QuoteRow> {
    const [q] = await tx.select().from(billingB2BQuotes).where(eq(billingB2BQuotes.id, quoteId)).limit(1).for('update');
    if (!q) throw new NotFound('quote', quoteId);
    return q;
  }

  /**
   * Chấp thuận (org_admin) = hợp đồng điện tử: ghi người mua (MST) + phiên bản điều khoản + người/thời điểm chấp thuận, tạo đơn
   * hàng của người chấp thuận (gói b2b_seat, quantity = ghế, tổng = báo giá, hạn thanh toán = hạn báo giá). Idempotent.
   */
  async accept(tx: DbOrTx, orgId: string, quoteId: string, userId: string, input: B2BQuoteAcceptInput): Promise<QuoteRow> {
    await this.assertCheckout(userId);
    const [q] = await tx.select().from(billingB2BQuotes).where(and(eq(billingB2BQuotes.id, quoteId), eq(billingB2BQuotes.orgId, orgId))).limit(1).for('update');
    if (!q || q.status === 'draft') throw new NotFound('quote', quoteId);
    if (q.status === 'accepted' || q.status === 'paid') return q;
    const now = this.now();
    if (q.status === 'expired' || (q.status === 'sent' && q.validUntil <= now)) throw new Conflict('Quote has expired', { reason: 'quote_expired' });
    if (q.status !== 'sent') throw new Conflict('Quote is not open', { reason: 'quote_not_open', status: q.status });
    if (input.terms_version !== this.termsVersion) throw new Conflict('B2B terms have been updated', { reason: 'terms_outdated', terms_version: this.termsVersion });
    const price = await this.listPrice(tx);
    const buyer: B2BBuyer = input.buyer;
    const [order] = await tx
      .insert(billingOrders)
      .values({
        userId,
        orgId: null,
        planId: price.planId,
        priceId: price.priceId,
        quantity: q.seats,
        currency: 'VND',
        subtotal: q.subtotal,
        discount: q.discount,
        total: q.total,
        status: 'pending',
        idempotencyKey: `b2b-quote:${q.id}`,
        buyerInfo: { type: 'business', company: buyer.company, tax_code: buyer.tax_code, address: buyer.address, email: buyer.email, name: buyer.name ?? buyer.company },
        expiresAt: q.validUntil,
      })
      .onConflictDoNothing({ target: billingOrders.idempotencyKey })
      .returning({ id: billingOrders.id });
    const orderId = order?.id ?? (await tx.select({ id: billingOrders.id }).from(billingOrders).where(eq(billingOrders.idempotencyKey, `b2b-quote:${q.id}`)).limit(1))[0]!.id;
    const [row] = await tx
      .update(billingB2BQuotes)
      .set({ status: 'accepted', buyer, termsVersion: input.terms_version, acceptedBy: userId, acceptedAt: now, orderId })
      .where(eq(billingB2BQuotes.id, q.id))
      .returning();
    await this.audit.log({ action: 'b2b.quote.accept', actorUserId: userId, actorRole: 'org_admin', entityType: 'b2b_quote', entityId: q.id, after: { number: q.number, order_id: orderId, terms_version: input.terms_version, tax_code: buyer.tax_code, total: Number(q.total) } }, tx);
    return row!;
  }

  /**
   * Đơn của báo giá đã trả (outbox `order.paid`, ngữ cảnh service): subscription ghế của tổ chức – báo giá gia hạn nối tiếp cuối kỳ
   * subscription được gia hạn (không mất ngày), báo giá mới bắt đầu ngay. Idempotent (báo giá đã `paid` → bỏ qua).
   */
  async fulfillPaidOrder(orderId: string): Promise<{ quoteId: string; orgId: string; subscriptionId: string; validTo: string } | null> {
    const res = await this.dbs.withRls({ role: 'service' }, async (tx) => {
      const [q] = await tx.select().from(billingB2BQuotes).where(eq(billingB2BQuotes.orderId, orderId)).limit(1).for('update');
      if (!q || q.status === 'paid') return null;
      const now = this.now();
      let start = now;
      if (q.renewalOf) {
        const [prev] = await tx.select({ end: billingSubscriptions.currentPeriodEnd }).from(billingSubscriptions).where(eq(billingSubscriptions.id, q.renewalOf)).limit(1);
        if (prev?.end && prev.end > now) start = prev.end;
      }
      const end = addMonths(start, q.months);
      // Kỳ mới bắt đầu ngay dùng now() của transaction (để seatSummary đếm được trong cùng transaction); kỳ gia hạn bắt đầu ở cuối kỳ cũ
      const subscriptionId = await this.orgBilling.grantSeats(tx, q.orgId, { seats: q.seats, validTo: end, startAt: start > now ? start : undefined, sourceOrderId: orderId });
      await tx.update(billingB2BQuotes).set({ status: 'paid', paidAt: now, subscriptionId }).where(eq(billingB2BQuotes.id, q.id));
      // Học viên đang có quyền theo ghế → gia hạn tới hạn ghế mới (ghế bắt đầu ngay; kỳ nối tiếp được tính khi tới hạn)
      await this.orgBilling.extendLearners(tx, q.orgId, end);
      const payload = { quote_id: q.id, org_id: q.orgId, number: q.number, seats: q.seats, valid_from: start.toISOString(), valid_to: end.toISOString(), subscription_id: subscriptionId, order_id: orderId };
      await this.outbox.write(tx, { aggregateType: 'b2b_quote', aggregateId: q.id, eventType: B2B_QUOTE_EVENTS.PAID, payload });
      await this.audit.log({ action: 'b2b.quote.paid', actorRole: 'system', entityType: 'b2b_quote', entityId: q.id, after: payload }, tx);
      return { quoteId: q.id, orgId: q.orgId, subscriptionId, validTo: end.toISOString() };
    });
    if (res) this.logger.info({ quote_id: res.quoteId, org_id: res.orgId }, 'b2b seats granted from paid quote');
    return res;
  }

  /** Job `b2b.quotes`: báo giá gửi/chấp thuận quá hạn chưa trả → expired */
  async expireDue(now: Date = this.now()): Promise<number> {
    return this.dbs.withRls({ role: 'service' }, async (tx) => {
      const rows = await tx
        .update(billingB2BQuotes)
        .set({ status: 'expired' })
        .where(and(inArray(billingB2BQuotes.status, ['sent', 'accepted']), lt(billingB2BQuotes.validUntil, now)))
        .returning({ id: billingB2BQuotes.id });
      return rows.length;
    });
  }

  /**
   * Job `b2b.quotes` (S204 – tự gia hạn ghế): subscription ghế của tổ chức hết hạn trong B2B_RENEWAL_DAYS ngày, chưa có báo giá gia hạn
   * đang mở → báo giá gia hạn (đã gửi, cùng số ghế/kỳ/đơn giá/chiết khấu của báo giá gốc; không có → kỳ 12 tháng giá niêm yết), hạn =
   * ngày hết ghế (≥ 3 ngày). Unique index `ux_b2b_quotes_renewal` chặn tạo trùng giữa các replica.
   */
  async createRenewals(now: Date = this.now()): Promise<number> {
    // v1.2 – R1: chưa bán hàng (checkout tắt) → không tạo báo giá gia hạn (tổ chức dùng ghế miễn phí năm ra mắt)
    if (!(await this.flags.isEnabled(CHECKOUT_FLAG, {}))) return 0;
    return this.dbs.withRls({ role: 'service' }, async (tx) => {
      const horizon = new Date(now.getTime() + this.env.B2B_RENEWAL_DAYS * DAY);
      const subs = await tx
        .select({ id: billingSubscriptions.id, orgId: billingSubscriptions.orgId, seats: billingSubscriptions.seats, end: billingSubscriptions.currentPeriodEnd })
        .from(billingSubscriptions)
        .innerJoin(billingPlans, eq(billingPlans.id, billingSubscriptions.planId))
        .where(
          and(
            eq(billingPlans.code, B2B_SEAT_PLAN_CODE),
            eq(billingSubscriptions.status, 'active'),
            sql`${billingSubscriptions.orgId} is not null`,
            gt(billingSubscriptions.currentPeriodEnd, now),
            lte(billingSubscriptions.currentPeriodEnd, horizon),
            eq(billingSubscriptions.cancelAtPeriodEnd, false),
            sql`not exists (select 1 from billing.b2b_quotes r where r.renewal_of = ${billingSubscriptions.id} and r.status in ('draft','sent','accepted','paid'))`,
            // Đã có kỳ ghế khác nối tiếp (gia hạn tay/hợp đồng mới) → không tạo
            sql`not exists (select 1 from billing.subscriptions n where n.org_id = ${billingSubscriptions.orgId} and n.plan_id = ${billingSubscriptions.planId} and n.status = 'active' and n.current_period_end > ${billingSubscriptions.currentPeriodEnd})`,
          ),
        );
      let created = 0;
      for (const s of subs) {
        const [src] = await tx.select().from(billingB2BQuotes).where(and(eq(billingB2BQuotes.subscriptionId, s.id), isNull(billingB2BQuotes.renewalOf))).limit(1);
        const [srcAny] = src ? [src] : await tx.select().from(billingB2BQuotes).where(eq(billingB2BQuotes.subscriptionId, s.id)).limit(1);
        const validDays = Math.max(3, Math.ceil((s.end!.getTime() - now.getTime()) / DAY));
        try {
          await this.create(tx, s.orgId!, null, {
            seats: s.seats ?? srcAny?.seats ?? 1,
            months: srcAny?.months ?? 12,
            unit_price: srcAny ? Math.round(Number(srcAny.unitPrice)) : undefined,
            discount_pct: srcAny ? Number(srcAny.discountPct) : undefined,
            valid_days: Math.min(60, validDays),
            notes: 'Gia hạn ghế tự động (Đợt 6)',
            send: true,
            renewalOf: s.id,
          });
          created++;
        } catch (err) {
          // Replica khác vừa tạo (unique ux_b2b_quotes_renewal) → bỏ qua
          if ((err as { code?: string }).code !== '23505') throw err;
        }
      }
      return created;
    });
  }

  // ------------------------------------------------------------------ DTO + PDF
  async toDto(tx: DbOrTx, q: QuoteRow): Promise<B2BQuote> {
    const [org] = await tx.select({ name: iamOrganizations.name }).from(iamOrganizations).where(eq(iamOrganizations.id, q.orgId)).limit(1);
    const [acc] = q.acceptedBy ? await tx.select({ name: iamUsers.displayName }).from(iamUsers).where(eq(iamUsers.id, q.acceptedBy)).limit(1) : [];
    const [o] = q.orderId ? await tx.select({ id: billingOrders.id, status: billingOrders.status, total: billingOrders.total, expiresAt: billingOrders.expiresAt }).from(billingOrders).where(eq(billingOrders.id, q.orderId)).limit(1) : [];
    const unpaid = q.status === 'accepted' && !!o && ['pending', 'failed'].includes(o.status);
    return {
      id: q.id,
      org_id: q.orgId,
      org_name: org?.name ?? null,
      number: q.number,
      status: q.status as B2BQuote['status'],
      seats: q.seats,
      months: q.months,
      unit_price: Math.round(Number(q.unitPrice)),
      discount_pct: Number(q.discountPct),
      subtotal: Math.round(Number(q.subtotal)),
      discount: Math.round(Number(q.discount)),
      total: Math.round(Number(q.total)),
      currency: q.currency.trim(),
      valid_until: q.validUntil.toISOString(),
      notes: q.notes ?? null,
      is_renewal: !!q.renewalOf,
      terms_version: q.termsVersion ?? null,
      terms_version_current: this.termsVersion,
      buyer: (q.buyer as B2BBuyer | null) ?? null,
      accepted_at: q.acceptedAt?.toISOString() ?? null,
      accepted_by_name: acc?.name ?? null,
      sent_at: q.sentAt?.toISOString() ?? null,
      paid_at: q.paidAt?.toISOString() ?? null,
      order: o ? { id: o.id, status: o.status, total: Math.round(Number(o.total)), expires_at: o.expiresAt?.toISOString() ?? null } : null,
      payment: unpaid ? { bank_name: this.env.B2B_BANK_NAME, account_no: this.env.B2B_BANK_ACCOUNT_NO, account_name: this.env.B2B_BANK_ACCOUNT_NAME, transfer_content: b2bTransferContent(q.number), amount: Math.round(Number(q.total)) } : null,
      created_at: q.createdAt.toISOString(),
    };
  }

  /**
   * Báo giá / xác nhận hợp đồng dạng PDF một trang (chữ không dấu – PDF tối giản dùng font chuẩn, như hoá đơn giả lập). Bản điều
   * khoản B2B: bản tóm tắt trên trang báo giá của tổ chức; bản đầy đủ chờ luật sư duyệt (T6).
   */
  pdf(d: B2BQuote): Buffer {
    const vnd = (n: number) => `${n.toLocaleString('en-US')} VND`;
    const a = (s: string) => stripVietnamese(s);
    const lines = [
      { text: d.status === 'paid' || d.status === 'accepted' ? 'XAC NHAN HOP DONG CUNG CAP GHE HOC VIEN ALLINGO' : 'BAO GIA GHE HOC VIEN ALLINGO', size: 14, bold: true, gap: 24 },
      { text: `So: ${d.number}    Ngay lap: ${d.created_at.slice(0, 10)}    Hieu luc den: ${d.valid_until.slice(0, 10)}` },
      { text: `Ben cung cap: ${a(this.env.EINVOICE_SELLER_NAME)} - MST ${this.env.EINVOICE_SELLER_TAX_CODE}` },
      { text: `To chuc: ${a(d.org_name ?? d.org_id)}`, gap: 22 },
      { text: `So ghe: ${d.seats}    Thoi han: ${d.months} thang${d.is_renewal ? ' (gia han)' : ''}` },
      { text: `Don gia: ${vnd(d.unit_price)} / ghe / thang` },
      { text: `Thanh tien: ${vnd(d.subtotal)}` },
      { text: `Chiet khau (${d.discount_pct}%): -${vnd(d.discount)}` },
      { text: `TONG CONG: ${vnd(d.total)} (${a(this.env.EINVOICE_VAT_RATE === 'KCT' ? 'khong chiu thue GTGT' : `da gom thue GTGT ${this.env.EINVOICE_VAT_RATE}%`)})`, bold: true },
      ...(d.notes ? [{ text: `Ghi chu: ${a(d.notes).slice(0, 110)}` }] : []),
      ...(d.buyer && d.accepted_at
        ? [
            { text: 'BEN MUA (thong tin xuat hoa don)', bold: true, gap: 24 },
            { text: `${a(d.buyer.company)} - MST ${d.buyer.tax_code}` },
            { text: `Dia chi: ${a(d.buyer.address).slice(0, 110)}` },
            { text: `Email nhan hoa don: ${d.buyer.email}` },
            { text: `Chap thuan dieu khoan B2B phien ban ${d.terms_version ?? '-'} boi ${a(d.accepted_by_name ?? '-')} luc ${d.accepted_at.replace('T', ' ').slice(0, 16)} UTC`, gap: 18 },
          ]
        : []),
      ...(d.payment ? [{ text: 'THANH TOAN CHUYEN KHOAN', bold: true, gap: 24 }, { text: `${a(d.payment.bank_name)} - STK ${d.payment.account_no} - ${a(d.payment.account_name)}` }, { text: `Noi dung: ${d.payment.transfer_content}    So tien: ${vnd(d.payment.amount)}` }] : []),
      { text: `Trang thai: ${d.status}${d.paid_at ? ` - da thanh toan ${d.paid_at.slice(0, 10)}` : ''}`, gap: 24 },
      { text: `Dieu khoan cung cap ghe B2B phien ban ${this.termsVersion} (tom tat tren trang bao gia cua to chuc). Hoa don dien tu xuat theo MST ben mua sau khi thanh toan.`, size: 8 },
    ];
    return buildSimplePdf(lines, { title: `Allingo ${d.number}` });
  }
}
