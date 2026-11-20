import { Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { type DbOrTx } from '../../shared/db/db.module.js';
import { InsufficientCredits, NotFound } from '../../shared/http/errors.js';
import { CreditService } from './credit.service.js';
import { EntitlementService } from './entitlement.service.js';
import { LaunchAccessService } from './launch-access.service.js';

const { billingSubscriptions, billingPlans, billingEntitlements, billingCreditBalances, billingCreditLedger } = schema;

export const B2B_SEAT_PLAN_CODE = 'b2b_seat';

export interface SeatSummary {
  seats: number;
  /** Hạn muộn nhất của các subscription ghế đang chạy (null = chưa có ghế) */
  valid_to: string | null;
}

/** v1.2 – R1: số ghế được dùng = max(ghế trả phí, ghế miễn phí năm ra mắt) – kiểm khi mời/nhận lời mời học viên */
export interface SeatAllowance extends SeatSummary {
  /** Ghế theo hợp đồng/báo giá đã trả (seatSummary) */
  paid_seats: number;
  /** `launch` khi ghế năm ra mắt lớn hơn ghế trả phí */
  source: 'paid' | 'launch';
}

/**
 * Đợt 3 – billing của tổ chức (public API cho module b2b/admin – ADR-0045). Mọi hàm nhận `tx` của transaction đã đặt RLS
 * (`app.org_id` = tổ chức, hoặc `app.role = admin|service`) – hàng billing có org_id chỉ đọc/ghi được trong ngữ cảnh đó (S124).
 * - Ghế: tổng `seats` các subscription gói `b2b_seat` đang chạy (`current_period_start ≤ now < current_period_end`).
 * - Quyền theo ghế: `billing.entitlements` source `org`, source_id = org_id, theo chương trình của lớp (null = mọi chương trình),
 *   hạn = hạn ghế; gỡ học viên → hết hạn ngay.
 * - Quỹ credit: `credit_balances` owner_type `org`; sổ cái (append-only) dòng có org_id; cấp cho thành viên = hai dòng b2b_pool.
 */
@Injectable()
export class OrgBillingService {
  constructor(
    private readonly credits: CreditService,
    private readonly entitlements: EntitlementService,
    private readonly launch: LaunchAccessService,
  ) {}

  /**
   * v1.2 – R1 (năm ra mắt): tổ chức dùng miễn phí tới `org_seats` ghế (mặc định 200) không cần báo giá/thanh toán, hạn = ends_at;
   * học viên có Pro nhờ năm ra mắt (không cấp entitlement `org` cho ghế miễn phí – syncLearner chỉ theo ghế trả phí). Ghế trả phí
   * lớn hơn → dùng ghế trả phí. Sau ends_at → chỉ ghế trả phí (học viên đã vào vẫn là thành viên, lời mời mới bị chặn khi vượt ghế).
   */
  async seatAllowance(tx: DbOrTx, orgId: string): Promise<SeatAllowance> {
    const paid = await this.seatSummary(tx, orgId);
    const launch = await this.launch.forOrg(orgId);
    if (!launch || launch.orgSeats <= paid.seats) return { ...paid, paid_seats: paid.seats, source: 'paid' };
    const end = launch.endsAt.toISOString();
    return { seats: launch.orgSeats, valid_to: paid.valid_to && paid.valid_to > end ? paid.valid_to : end, paid_seats: paid.seats, source: 'launch' };
  }

  async seatSummary(tx: DbOrTx, orgId: string): Promise<SeatSummary> {
    const [r] = await tx
      .select({ seats: sql<number>`coalesce(sum(${billingSubscriptions.seats}), 0)::int`, validTo: sql<Date | null>`max(${billingSubscriptions.currentPeriodEnd})` })
      .from(billingSubscriptions)
      .innerJoin(billingPlans, eq(billingPlans.id, billingSubscriptions.planId))
      .where(and(eq(billingSubscriptions.orgId, orgId), eq(billingPlans.code, B2B_SEAT_PLAN_CODE), eq(billingSubscriptions.status, 'active'), sql`${billingSubscriptions.currentPeriodStart} <= now()`, sql`${billingSubscriptions.currentPeriodEnd} > now()`));
    const validTo = r?.validTo ? new Date(r.validTo) : null;
    return { seats: r?.seats ?? 0, valid_to: validTo ? validTo.toISOString() : null };
  }

  /** Ghế theo hợp đồng (admin) / báo giá đã thanh toán (Đợt 6): một subscription mới của tổ chức (kỳ startAt|now → validTo) */
  async grantSeats(tx: DbOrTx, orgId: string, input: { seats: number; validTo: Date; startAt?: Date; sourceOrderId?: string }): Promise<string> {
    const [plan] = await tx.select({ id: billingPlans.id }).from(billingPlans).where(eq(billingPlans.code, B2B_SEAT_PLAN_CODE)).limit(1);
    if (!plan) throw new NotFound('plan', B2B_SEAT_PLAN_CODE);
    const [row] = await tx
      .insert(billingSubscriptions)
      .values({ orgId, userId: null, planId: plan.id, programCode: null, status: 'active', currentPeriodStart: input.startAt ?? sql`now()`, currentPeriodEnd: input.validTo, seats: input.seats, sourceOrderId: input.sourceOrderId ?? null })
      .returning({ id: billingSubscriptions.id });
    return row!.id;
  }

  /** Đặt quyền theo ghế cho học viên: mỗi chương trình (null = mọi chương trình) × tính năng của gói b2b_seat, hạn = hạn ghế */
  async syncLearner(tx: DbOrTx, orgId: string, userId: string, programs: ReadonlyArray<string | null>): Promise<void> {
    const seats = await this.seatSummary(tx, orgId);
    const validTo = seats.valid_to ? new Date(seats.valid_to) : new Date();
    const [plan] = await tx.select({ features: billingPlans.features }).from(billingPlans).where(eq(billingPlans.code, B2B_SEAT_PLAN_CODE)).limit(1);
    const features = Object.entries((plan?.features ?? {}) as Record<string, unknown>).filter(([, v]) => !!v).map(([k]) => k);
    const wanted = new Set(programs.map((p) => p ?? '*'));
    // Hết hạn các quyền của chương trình không còn (đổi lớp/chương trình)
    const existing = await tx.select({ id: billingEntitlements.id, program: billingEntitlements.programCode }).from(billingEntitlements).where(and(eq(billingEntitlements.userId, userId), eq(billingEntitlements.source, 'org'), eq(billingEntitlements.sourceId, orgId)));
    const stale = existing.filter((e) => !wanted.has(e.program ?? '*')).map((e) => e.id);
    if (stale.length) await tx.update(billingEntitlements).set({ validTo: new Date() }).where(inArray(billingEntitlements.id, stale));
    if (seats.seats > 0 && features.length && wanted.size) {
      const now = new Date();
      await tx
        .insert(billingEntitlements)
        .values([...wanted].flatMap((p) => features.map((featureCode) => ({ userId, programCode: p === '*' ? null : p, featureCode, source: 'org', sourceId: orgId, validFrom: now, validTo }))))
        .onConflictDoUpdate({ target: [billingEntitlements.userId, billingEntitlements.programCode, billingEntitlements.featureCode, billingEntitlements.source, billingEntitlements.sourceId], set: { validTo, validFrom: sql`least(${billingEntitlements.validFrom}, now())` } });
    }
    await this.entitlements.invalidate(userId);
  }

  /** Gỡ học viên khỏi tổ chức → quyền theo ghế hết hạn ngay */
  async revokeLearner(tx: DbOrTx, orgId: string, userId: string): Promise<void> {
    await tx.update(billingEntitlements).set({ validTo: new Date() }).where(and(eq(billingEntitlements.userId, userId), eq(billingEntitlements.source, 'org'), eq(billingEntitlements.sourceId, orgId), sql`(${billingEntitlements.validTo} is null or ${billingEntitlements.validTo} > now())`));
    await this.entitlements.invalidate(userId);
  }

  /** Gia hạn quyền theo ghế của mọi học viên khi cấp ghế mới (hạn = hạn ghế mới) */
  /**
   * Gia hạn quyền học viên đang có tới hạn ghế hiện hành – hoặc tới `until` (Đợt 6: báo giá đã trả, gồm kỳ gia hạn nối tiếp chưa
   * bắt đầu – học viên không bị gián đoạn ở mốc chuyển kỳ). Không rút ngắn quyền đang dài hơn.
   */
  async extendLearners(tx: DbOrTx, orgId: string, until?: Date): Promise<number> {
    const seats = await this.seatSummary(tx, orgId);
    const target = until ?? (seats.valid_to ? new Date(seats.valid_to) : null);
    if (!target) return 0;
    const rows = await tx
      .update(billingEntitlements)
      .set({ validTo: sql`greatest(${billingEntitlements.validTo}, ${target.toISOString()}::timestamptz)` })
      .where(and(eq(billingEntitlements.source, 'org'), eq(billingEntitlements.sourceId, orgId), isNotNull(billingEntitlements.validTo), sql`${billingEntitlements.validTo} > now()`))
      .returning({ userId: billingEntitlements.userId });
    for (const u of new Set(rows.map((r) => r.userId))) await this.entitlements.invalidate(u);
    return rows.length;
  }

  // ------------------------------------------------------------------ quỹ credit
  async orgBalance(tx: DbOrTx, orgId: string): Promise<number> {
    const [row] = await tx.select({ balance: billingCreditBalances.balance }).from(billingCreditBalances).where(and(eq(billingCreditBalances.ownerType, 'org'), eq(billingCreditBalances.ownerId, orgId))).limit(1);
    return row?.balance ?? 0;
  }

  private async applyOrg(tx: DbOrTx, orgId: string, delta: number, ref: { refType: string; refId: string | null; note: string | null }): Promise<number> {
    await tx.insert(billingCreditBalances).values({ ownerType: 'org', ownerId: orgId, balance: 0 }).onConflictDoNothing();
    const [cur] = await tx.select({ balance: billingCreditBalances.balance }).from(billingCreditBalances).where(and(eq(billingCreditBalances.ownerType, 'org'), eq(billingCreditBalances.ownerId, orgId))).for('update');
    const before = cur?.balance ?? 0;
    const after = before + delta;
    if (after < 0) throw new InsufficientCredits({ required: -delta, balance: before });
    await tx.insert(billingCreditLedger).values({ userId: null, orgId, delta, balanceAfter: after, reason: 'b2b_pool', refType: ref.refType, refId: ref.refId, note: ref.note });
    await tx.update(billingCreditBalances).set({ balance: after, updatedAt: new Date() }).where(and(eq(billingCreditBalances.ownerType, 'org'), eq(billingCreditBalances.ownerId, orgId)));
    return after;
  }

  /** Nạp quỹ tổ chức (admin theo hợp đồng) */
  grantOrgCredits(tx: DbOrTx, orgId: string, amount: number, ref: { actorId: string; note: string }): Promise<number> {
    return this.applyOrg(tx, orgId, amount, { refType: 'admin', refId: ref.actorId, note: ref.note });
  }

  /** Cấp credit cho thành viên: quỹ −amount và người nhận +amount (cùng transaction; quỹ không đủ → 402) */
  async allocate(tx: DbOrTx, orgId: string, userId: string, amount: number, ref: { actorId: string; note?: string | null }): Promise<number> {
    const after = await this.applyOrg(tx, orgId, -amount, { refType: 'org_allocation', refId: userId, note: ref.note ?? null });
    await this.credits.grant(tx, userId, amount, 'b2b_pool', { refType: 'org', refId: orgId, note: ref.note ?? undefined });
    return after;
  }

  /** Dòng sổ cái gần nhất của quỹ (admin/tổ chức xem) */
  async orgLedger(tx: DbOrTx, orgId: string, limit = 20) {
    return tx.select().from(billingCreditLedger).where(eq(billingCreditLedger.orgId, orgId)).orderBy(desc(billingCreditLedger.createdAt)).limit(limit);
  }
}
