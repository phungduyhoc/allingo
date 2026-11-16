import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import type { AdminPlan, AdminPlanPatch, AdminPlanPrice, AdminQuota } from '@allingo/schemas';
import { DbService, type DbOrTx } from '../../shared/db/db.module.js';
import { NotFound, ValidationFailed } from '../../shared/http/errors.js';

const { billingPlans, billingPrices, billingQuotas } = schema;
type PlanRow = typeof billingPlans.$inferSelect;
type PriceRow = typeof billingPrices.$inferSelect;

/** Gói không bán trực tiếp – không có giá (Free; B2B bán theo hợp đồng – Đợt 6) */
const UNPRICED_KINDS = new Set(['free', 'b2b_seat']);
/** Cho phép lệch đồng hồ client khi hẹn giờ đổi giá */
const PAST_TOLERANCE_MS = 60_000;

function priceDto(p: PriceRow): AdminPlanPrice {
  return { id: p.id, amount: Number(p.amount), currency: p.currency.trim(), compare_at: p.compareAt === null ? null : Number(p.compareAt), valid_from: p.validFrom.toISOString(), valid_to: p.validTo?.toISOString() ?? null };
}

export interface PlanChange {
  code: string;
  fields: Record<string, { before: unknown; after: unknown }>;
  price?: { before: AdminPlanPrice | null; after: { amount: number; compare_at: number | null; effective_from: string } };
}
export interface QuotaChange {
  plan_kind: string;
  feature_code: string;
  period: string;
  before: number | null;
  after: number | null;
}

/**
 * Đợt 1 – cấu hình gói/giá/quota cho admin (PUT /admin/plans do module admin điều phối – billing chỉ ghi bảng của mình).
 * Giá theo thời gian: không sửa dòng giá cũ (đơn đã tạo trỏ price_id) – đóng `valid_to` + tạo dòng mới; giá hẹn tương lai chưa
 * từng hiệu lực nên được thay thế (xoá) khi hẹn lại.
 */
@Injectable()
export class PlanAdminService {
  constructor(private readonly dbs: DbService) {}

  async plans(db: DbOrTx = this.dbs.db): Promise<AdminPlan[]> {
    const plans = await db.select().from(billingPlans).orderBy(asc(billingPlans.sortOrder), asc(billingPlans.code));
    const prices = await db
      .select()
      .from(billingPrices)
      .where(and(eq(billingPrices.region, 'VN'), or(isNull(billingPrices.validTo), sql`${billingPrices.validTo} > now()`)))
      .orderBy(asc(billingPrices.validFrom));
    const nowRows = (await db.execute(sql`select now() as now`)) as unknown as Array<{ now: Date | string }>;
    const now = new Date(nowRows[0]!.now).getTime();
    return plans.map((p) => {
      const mine = prices.filter((x) => x.planId === p.id);
      const current = [...mine].reverse().find((x) => x.validFrom.getTime() <= now) ?? null;
      const scheduled = mine.find((x) => x.validFrom.getTime() > now) ?? null;
      return {
        id: p.id,
        code: p.code,
        kind: p.kind,
        programs: p.programCodes.filter(Boolean),
        name: p.name,
        description: p.description ?? null,
        credits_included: p.creditsIncluded,
        credits_period: p.creditsPeriod ?? null,
        duration_days: p.durationDays ?? null,
        features: (p.features ?? {}) as Record<string, unknown>,
        is_active: p.isActive,
        sort_order: p.sortOrder,
        price: current ? priceDto(current) : null,
        scheduled_price: scheduled ? priceDto(scheduled) : null,
      };
    });
  }

  async quotas(db: DbOrTx = this.dbs.db): Promise<AdminQuota[]> {
    const rows = await db.select().from(billingQuotas).orderBy(asc(billingQuotas.planKind), asc(billingQuotas.featureCode), asc(billingQuotas.period));
    return rows.map((r) => ({ plan_kind: r.planKind, feature_code: r.featureCode, period: r.period, limit_value: r.limitValue }));
  }

  /** Áp thay đổi gói (trong transaction của người gọi). Trả danh sách thay đổi để audit; `featuresChanged` → xoá cache entitlement. */
  async applyPlans(tx: DbOrTx, patches: AdminPlanPatch[]): Promise<{ changes: PlanChange[]; featuresChanged: boolean }> {
    if (!patches.length) return { changes: [], featuresChanged: false };
    const rows = await tx.select().from(billingPlans).where(inArray(billingPlans.code, patches.map((p) => p.code))).for('update');
    const byCode = new Map(rows.map((r) => [r.code, r]));
    const changes: PlanChange[] = [];
    let featuresChanged = false;
    for (const patch of patches) {
      const plan = byCode.get(patch.code);
      if (!plan) throw new NotFound('plan', patch.code);
      const change: PlanChange = { code: plan.code, fields: {} };
      const set: Partial<typeof billingPlans.$inferInsert> = {};
      const field = <K extends keyof PlanRow>(key: K, apiName: string, next: PlanRow[K] | undefined) => {
        if (next === undefined) return;
        if (JSON.stringify(plan[key]) === JSON.stringify(next)) return;
        change.fields[apiName] = { before: plan[key], after: next };
        (set as Record<string, unknown>)[key] = next;
      };
      field('name', 'name', patch.name);
      field('description', 'description', patch.description);
      field('creditsIncluded', 'credits_included', patch.credits_included);
      field('durationDays', 'duration_days', patch.duration_days);
      field('isActive', 'is_active', patch.is_active);
      field('sortOrder', 'sort_order', patch.sort_order);
      if (patch.features) {
        // Chỉ lưu quyền bật (true) – bản đồ gọn, tránh khoá false gây hiểu nhầm khi đọc enabledFeatures()
        const next = Object.fromEntries(Object.entries(patch.features).filter(([, v]) => v));
        const before = (plan.features ?? {}) as Record<string, unknown>;
        const same = Object.keys(next).length === Object.keys(before).filter((k) => before[k]).length && Object.keys(next).every((k) => !!before[k]);
        if (!same) {
          change.fields.features = { before, after: next };
          set.features = next;
          featuresChanged = true;
        }
      }
      if (Object.keys(set).length) await tx.update(billingPlans).set(set).where(eq(billingPlans.id, plan.id));
      if (patch.price) {
        const p = await this.applyPrice(tx, plan, patch.price);
        if (p) change.price = p;
      }
      if (Object.keys(change.fields).length || change.price) changes.push(change);
    }
    return { changes, featuresChanged };
  }

  private async applyPrice(tx: DbOrTx, plan: PlanRow, input: NonNullable<AdminPlanPatch['price']>): Promise<PlanChange['price'] | null> {
    if (UNPRICED_KINDS.has(plan.kind)) throw new ValidationFailed({ issues: [{ path: 'plans.price', message: `plan kind ${plan.kind} has no price`, code: 'price_not_allowed', plan: plan.code }] });
    const effective = input.effective_from ? new Date(input.effective_from) : null;
    if (effective && effective.getTime() < Date.now() - PAST_TOLERANCE_MS) {
      throw new ValidationFailed({ issues: [{ path: 'plans.price.effective_from', message: 'effective_from cannot be in the past', code: 'effective_from_in_past', plan: plan.code }] });
    }
    const compareAt = input.compare_at ?? null;
    const valid = await tx
      .select()
      .from(billingPrices)
      .where(and(eq(billingPrices.planId, plan.id), eq(billingPrices.region, 'VN'), or(isNull(billingPrices.validTo), sql`${billingPrices.validTo} > now()`)))
      .orderBy(asc(billingPrices.validFrom))
      .for('update');
    const nowRows = (await tx.execute(sql`select now() as now`)) as unknown as Array<{ now: Date | string }>;
    const now = new Date(nowRows[0]!.now);
    const current = [...valid].reverse().find((x) => x.validFrom.getTime() <= now.getTime()) ?? null;
    const future = valid.filter((x) => x.validFrom.getTime() > now.getTime());
    const at = effective && effective.getTime() > now.getTime() ? effective : now;
    const immediate = at.getTime() === now.getTime();
    // Không đổi gì: cùng giá + gạch giá, áp ngay, không có giá hẹn cần huỷ
    if (immediate && current && Number(current.amount) === input.amount && (current.compareAt === null ? null : Number(current.compareAt)) === compareAt && !future.length) return null;
    // Giá hẹn (chưa từng hiệu lực) được thay thế
    if (future.length) await tx.delete(billingPrices).where(inArray(billingPrices.id, future.map((f) => f.id)));
    if (current) await tx.update(billingPrices).set({ validTo: at }).where(eq(billingPrices.id, current.id));
    await tx.insert(billingPrices).values({ planId: plan.id, currency: 'VND', amount: input.amount.toFixed(2), compareAt: compareAt === null ? null : compareAt.toFixed(2), region: 'VN', validFrom: at, validTo: null });
    return { before: current ? priceDto(current) : null, after: { amount: input.amount, compare_at: compareAt, effective_from: at.toISOString() } };
  }

  /** Upsert quota theo (plan_kind, feature_code, period); `limit_value = null` → xoá dòng (không giới hạn) */
  async applyQuotas(tx: DbOrTx, items: AdminQuota[]): Promise<QuotaChange[]> {
    const changes: QuotaChange[] = [];
    for (const q of items) {
      const where = and(eq(billingQuotas.planKind, q.plan_kind), eq(billingQuotas.featureCode, q.feature_code), eq(billingQuotas.period, q.period));
      const [before] = await tx.select().from(billingQuotas).where(where).for('update').limit(1);
      const prev = before?.limitValue ?? null;
      if (prev === q.limit_value) continue;
      if (q.limit_value === null) await tx.delete(billingQuotas).where(where);
      else if (before) await tx.update(billingQuotas).set({ limitValue: q.limit_value }).where(eq(billingQuotas.id, before.id));
      else await tx.insert(billingQuotas).values({ planKind: q.plan_kind, featureCode: q.feature_code, period: q.period, limitValue: q.limit_value });
      changes.push({ plan_kind: q.plan_kind, feature_code: q.feature_code, period: q.period, before: prev, after: q.limit_value });
    }
    return changes;
  }
}

