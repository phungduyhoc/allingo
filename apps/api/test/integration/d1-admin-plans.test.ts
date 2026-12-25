import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, desc, eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { AiGatewayService } from '../../src/modules/ai-gateway/index.js';
import { QuotaService } from '../../src/modules/billing/index.js';
import { RedisService } from '../../src/shared/cache/redis.module.js';
import { DbService } from '../../src/shared/db/db.module.js';
import { bootTestApp, client } from './setup.js';

const uniq = () => Math.random().toString(36).slice(2, 8);
const PASSWORD = 'Allingo@2026';
/** Tác vụ AI dùng để thử bảng credit – khôi phục giá trị gốc sau test (DB test dùng chung giữa các tệp) */
const TASK = 'segment_translate';
/** Tổ hợp quota không ai dùng (không có người học gói b2b_seat) – tránh ảnh hưởng test khác */
const QUOTA = { plan_kind: 'b2b_seat', feature_code: 'shadowing', period: 'day' } as const;

/**
 * Đợt 1 – PUT /admin/plans: đổi giá = đóng dòng cũ + tạo dòng mới (hẹn giờ thay được), quota upsert/xoá, bảng credit,
 * quyền của gói; một transaction (lỗi giữa chừng → không ghi gì), audit có lý do, cache quota/registry/entitlement xoá ngay.
 */
describe('Đợt 1 – admin sửa gói/giá/quota/credit (integration)', () => {
  let app: NestFastifyApplication;
  let dbs: DbService;
  let admin: ReturnType<typeof client>;
  let planCode: string;
  let planId: string;
  let originalCost: number;

  beforeAll(async () => {
    app = await bootTestApp();
    dbs = app.get(DbService);
    admin = client(app);
    expect((await admin.call('POST', '/auth/login', { email: 'admin@allingo.dev', password: PASSWORD })).status).toBe(200);
    planCode = `d1t_${uniq()}_monthly`;
    const [p] = await dbs.db
      .insert(schema.billingPlans)
      .values({ code: planCode, kind: 'monthly', programCodes: ['toeic'], name: { vi: 'Gói thử', en: 'Test plan' }, creditsIncluded: 100, creditsPeriod: 'monthly', durationDays: 30, features: { full_test: true }, isActive: false, sortOrder: 900 })
      .returning({ id: schema.billingPlans.id });
    planId = p!.id;
    await dbs.db.insert(schema.billingPrices).values({ planId, currency: 'VND', amount: '100000.00', region: 'VN', validFrom: new Date(Date.now() - 86_400_000) });
    const [route] = await dbs.db.select().from(schema.aiModelRoutes).where(eq(schema.aiModelRoutes.taskCode, TASK));
    originalCost = route!.creditsCost;
  }, 180_000);

  afterAll(async () => {
    if (dbs) {
      await dbs.db.delete(schema.billingPlans).where(eq(schema.billingPlans.code, planCode));
      await dbs.db.delete(schema.billingQuotas).where(and(eq(schema.billingQuotas.planKind, QUOTA.plan_kind), eq(schema.billingQuotas.featureCode, QUOTA.feature_code), eq(schema.billingQuotas.period, QUOTA.period)));
      await dbs.db.update(schema.aiModelRoutes).set({ creditsCost: originalCost }).where(eq(schema.aiModelRoutes.taskCode, TASK));
    }
    await app?.close();
  });

  const planOf = async (code = planCode) => ((await admin.call('GET', '/admin/plans')).body.plans as Array<{ code: string; price: { amount: number; valid_to: string | null } | null; scheduled_price: { amount: number; valid_from: string } | null; credits_included: number; features: Record<string, unknown> }>).find((p) => p.code === code)!;

  it('GET cấu hình: mọi gói (kể cả tắt) + giá + quota + bảng credit; người học → 403', async () => {
    const r = await admin.call('GET', '/admin/plans');
    expect(r.status).toBe(200);
    expect(r.body.plans.find((p: { code: string }) => p.code === planCode)).toMatchObject({ kind: 'monthly', is_active: false, price: { amount: 100000, currency: 'VND', valid_to: null }, scheduled_price: null });
    expect(r.body.plans.some((p: { code: string }) => p.code === 'free')).toBe(true);
    expect(r.body.quotas.some((q: { plan_kind: string; feature_code: string }) => q.plan_kind === 'free' && q.feature_code === 'full_test')).toBe(true);
    expect(r.body.credit_costs.find((c: { task_code: string }) => c.task_code === TASK)).toMatchObject({ credits_cost: originalCost });
    expect(r.body.known.feature_codes).toContain('grade_writing');

    const learner = client(app);
    await learner.call('POST', '/auth/register', { email: `d1p-${uniq()}@example.com`, password: 'Hoc-vien#D1-qT7n', display_name: 'Learner', accept_terms: true });
    expect((await learner.call('GET', '/admin/plans')).status).toBe(403);
    expect((await learner.call('PUT', '/admin/plans', { reason: 'hack', quotas: [{ ...QUOTA, limit_value: 1 }] })).status).toBe(403);
  });

  it('đổi giá ngay: đóng dòng cũ + dòng mới; hẹn giờ; hẹn lại thay giá hẹn; không lùi quá khứ', async () => {
    const r1 = await admin.call('PUT', '/admin/plans', { reason: 'Tăng giá tháng 12', plans: [{ code: planCode, price: { amount: 120000, compare_at: 150000 }, credits_included: 200 }] });
    expect(r1.status).toBe(200);
    let p = await planOf();
    expect(p).toMatchObject({ credits_included: 200, price: { amount: 120000, compare_at: 150000, valid_to: null }, scheduled_price: null });
    const rows = await dbs.db.select().from(schema.billingPrices).where(eq(schema.billingPrices.planId, planId)).orderBy(desc(schema.billingPrices.validFrom));
    expect(rows).toHaveLength(2);
    expect(rows[1]!.validTo).not.toBeNull();
    expect(Number(rows[1]!.amount)).toBe(100000);

    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    await admin.call('PUT', '/admin/plans', { reason: 'Hẹn giá mới', plans: [{ code: planCode, price: { amount: 150000, effective_from: tomorrow } }] });
    p = await planOf();
    expect(p.price).toMatchObject({ amount: 120000 });
    expect(p.price!.valid_to).toBe(new Date(tomorrow).toISOString());
    expect(p.scheduled_price).toMatchObject({ amount: 150000 });
    const later = new Date(Date.now() + 2 * 86_400_000).toISOString();
    await admin.call('PUT', '/admin/plans', { reason: 'Hẹn lại', plans: [{ code: planCode, price: { amount: 160000, effective_from: later } }] });
    p = await planOf();
    expect(p.scheduled_price).toMatchObject({ amount: 160000, valid_from: new Date(later).toISOString() });
    expect(await dbs.db.select().from(schema.billingPrices).where(eq(schema.billingPrices.planId, planId))).toHaveLength(3);

    const past = await admin.call('PUT', '/admin/plans', { reason: 'Lùi', plans: [{ code: planCode, price: { amount: 90000, effective_from: new Date(Date.now() - 3_600_000).toISOString() } }] });
    expect(past.status).toBe(400);
    expect(JSON.stringify(past.body.error.details)).toContain('effective_from_in_past');
    const free = await admin.call('PUT', '/admin/plans', { reason: 'Giá Free', plans: [{ code: 'free', price: { amount: 10000 } }] });
    expect(free.status).toBe(400);
    expect(JSON.stringify(free.body.error.details)).toContain('price_not_allowed');
    expect((await admin.call('PUT', '/admin/plans', { reason: 'Không có', plans: [{ code: 'khong_co_goi', is_active: true }] })).status).toBe(404);

    const audit = await dbs.db.select().from(schema.opsAuditLogs).where(eq(schema.opsAuditLogs.action, 'billing.plans.update')).orderBy(desc(schema.opsAuditLogs.createdAt)).limit(5);
    expect(audit.some((a) => (a.after as { reason?: string }).reason === 'Tăng giá tháng 12')).toBe(true);
  });

  it('quota + bảng credit: cache trong process xoá ngay (ConfigBus); lỗi giữa chừng → không ghi gì; quyền gói đổi → xoá cache entitlement', async () => {
    const quota = app.get(QuotaService);
    const ai = app.get(AiGatewayService);
    // làm nóng cache
    expect(await quota.limitFor(QUOTA.plan_kind, QUOTA.feature_code)).toBeNull();
    expect(await ai.estimateCredits(TASK as never)).toBe(originalCost);

    const r = await admin.call('PUT', '/admin/plans', { reason: 'Đặt hạn mức + giá credit', quotas: [{ ...QUOTA, limit_value: 7 }], credit_costs: [{ task_code: TASK, credits_cost: originalCost + 3 }] });
    expect(r.status).toBe(200);
    expect(r.body.quotas).toContainEqual({ ...QUOTA, limit_value: 7 });
    expect(await quota.limitFor(QUOTA.plan_kind, QUOTA.feature_code)).toMatchObject({ period: 'day', limit: 7 });
    expect(await ai.estimateCredits(TASK as never)).toBe(originalCost + 3);

    // task không tồn tại → 404, quota trong cùng yêu cầu KHÔNG được ghi (một transaction)
    const bad = await admin.call('PUT', '/admin/plans', { reason: 'Sai mã', quotas: [{ ...QUOTA, limit_value: 9 }], credit_costs: [{ task_code: 'khong_co_tac_vu', credits_cost: 1 }] });
    expect(bad.status).toBe(404);
    expect(await quota.limitFor(QUOTA.plan_kind, QUOTA.feature_code)).toMatchObject({ limit: 7 });

    // null = bỏ giới hạn
    await admin.call('PUT', '/admin/plans', { reason: 'Bỏ hạn mức', quotas: [{ ...QUOTA, limit_value: null }] });
    expect(await quota.limitFor(QUOTA.plan_kind, QUOTA.feature_code)).toBeNull();

    // Validate: thiếu lý do, rỗng, trùng, mã quyền lạ → 400
    expect((await admin.call('PUT', '/admin/plans', { quotas: [{ ...QUOTA, limit_value: 1 }] })).status).toBe(400);
    expect((await admin.call('PUT', '/admin/plans', { reason: 'Không có gì' })).status).toBe(400);
    expect((await admin.call('PUT', '/admin/plans', { reason: 'Trùng', quotas: [{ ...QUOTA, limit_value: 1 }, { ...QUOTA, limit_value: 2 }] })).status).toBe(400);
    expect((await admin.call('PUT', '/admin/plans', { reason: 'Quyền lạ', plans: [{ code: planCode, features: { bay_len: true } }] })).status).toBe(400);

    // Quyền của gói đổi → cache entitlement (Redis ent:*) bị xoá
    const learner = client(app);
    await learner.call('POST', '/auth/register', { email: `d1p-${uniq()}@example.com`, password: 'Hoc-vien#D1-qT7n', display_name: 'Learner', accept_terms: true });
    const me = (await learner.call('GET', '/me')).body.id as string;
    expect((await learner.call('GET', '/me/entitlements?program=toeic')).status).toBe(200);
    const redis = app.get(RedisService);
    expect(await redis.client.exists(`ent:${me}:toeic`)).toBe(1);
    await admin.call('PUT', '/admin/plans', { reason: 'Thêm quyền', plans: [{ code: planCode, features: { full_test: true, grade_writing: true } }] });
    expect(await redis.client.exists(`ent:${me}:toeic`)).toBe(0);
    expect((await planOf()).features).toEqual({ full_test: true, grade_writing: true });
  });
});
