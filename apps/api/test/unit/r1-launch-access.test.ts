import { describe, expect, it } from 'vitest';
import { FEATURE_GATES, GATE_KEYS, LAUNCH_ACCESS_DEFAULT_ENDS_AT, LAUNCH_ACCESS_DEFAULTS, LAUNCH_ACCESS_FLAG, evaluateGate, launchAccessConfigInputSchema, parseLaunchAccessConfig } from '@allingo/schemas';
import { PLANS } from '@allingo/db/seed';
import { EntitlementService, entitlementCacheTtl, isUsableCachedContext, type CachedContext, type EntitlementContext } from '../../src/modules/billing/entitlement.service.js';
import { FLAG_FALLBACKS, PUBLIC_FLAG_KEYS, flagFallback, type FlagValue } from '../../src/modules/billing/feature-flags.service.js';
import { FeatureGateService } from '../../src/modules/billing/feature-gate.service.js';
import { freeMonthlyRefId, launchMonthlyRefId, monthlyGrantFor } from '../../src/modules/billing/free-credits.service.js';
import { launchSettings, maxPlanKind, mergeLaunchAccess, resolveLaunchAccess, type LaunchAccessSettings, type RealAccess } from '../../src/modules/billing/launch-access.service.js';

const ENV_END = '2027-11-30T23:59:59+07:00';
const END = Date.parse(ENV_END);
const featuresOf = (code: string) => new Set(Object.entries(PLANS.find((p) => p.code === code)!.features).filter(([, v]) => !!v).map(([k]) => k));
const FREE = featuresOf('free');
const REFERENCE = featuresOf(LAUNCH_ACCESS_DEFAULTS.reference_plan);
const flag = (enabled: boolean, rules: FlagValue['rules'] = {}): FlagValue => ({ enabled, rules });
const on = flag(true, { config: { ends_at: ENV_END, ...LAUNCH_ACCESS_DEFAULTS } });
const settings: LaunchAccessSettings = { endsAt: new Date(END), planKind: 'yearly', referencePlan: 'combo_all_yearly', monthlyCredits: 5000, orgSeats: 200 };
const freeReal: RealAccess = { isPro: false, planKind: 'free', features: FREE, source: null, endsAt: null };
const resolve = (f: FlagValue | null, x: { now?: number; isGuest?: boolean; subjectId?: string | null; appEnv?: string } = {}) =>
  resolveLaunchAccess(f, { now: x.now ?? Date.parse('2026-12-01T00:00:00Z'), envEndsAt: ENV_END, appEnv: x.appEnv ?? 'production', subjectId: x.subjectId ?? '00000000-0000-4000-8000-000000000001', isGuest: x.isGuest });

describe('R1 – cấu hình năm ra mắt (rules.config + env)', () => {
  it('đọc đủ cấu hình; thiếu ends_at → env LAUNCH_ACCESS_ENDS_AT; mặc định khớp quyết định chủ sản phẩm', () => {
    expect(LAUNCH_ACCESS_DEFAULT_ENDS_AT).toBe('2027-11-30T23:59:59+07:00');
    expect(LAUNCH_ACCESS_DEFAULTS).toEqual({ plan_kind: 'yearly', reference_plan: 'combo_all_yearly', monthly_credits: 5000, org_seats: 200 });
    expect(PLANS.some((p) => p.code === LAUNCH_ACCESS_DEFAULTS.reference_plan && p.kind === 'combo')).toBe(true);
    const full = launchSettings(flag(true, { config: { ends_at: '2027-06-30T23:59:59+07:00', plan_kind: 'combo', reference_plan: 'ielts_pro_yearly', monthly_credits: 8000, org_seats: 50 } }), ENV_END);
    expect(full).toEqual({ endsAt: new Date('2027-06-30T16:59:59Z'), planKind: 'combo', referencePlan: 'ielts_pro_yearly', monthlyCredits: 8000, orgSeats: 50 });
    expect(launchSettings(flag(true, { config: { monthly_credits: 100 } }), '2028-01-01T00:00:00+07:00')).toMatchObject({ endsAt: new Date('2027-12-31T17:00:00Z'), monthlyCredits: 100, planKind: 'yearly' });
    expect(launchSettings(null, ENV_END)).toEqual(settings);
  });

  it('cấu hình sai kiểu bị bỏ qua an toàn (mặc định / env), không ném lỗi; ghi qua admin thì kiểm chặt', () => {
    const broken = { ends_at: 'ngày mai', plan_kind: 'free', reference_plan: '', monthly_credits: -5, org_seats: 'nhiều' };
    expect(launchSettings(flag(true, { config: broken }), ENV_END)).toEqual(settings);
    for (const raw of [null, undefined, 'x', 42, ['a'], { ends_at: 123 }]) expect(() => parseLaunchAccessConfig(raw)).not.toThrow();
    expect(parseLaunchAccessConfig(['a'])).toMatchObject({ plan_kind: 'yearly', monthly_credits: 5000 });
    expect(parseLaunchAccessConfig({ ends_at: 123 }).ends_at).toBeUndefined();
    expect(launchAccessConfigInputSchema.safeParse(broken).success).toBe(false);
    expect(launchAccessConfigInputSchema.safeParse({ ends_at: '2027-11-30T23:59:59' }).success).toBe(false); // thiếu múi giờ
    expect(launchAccessConfigInputSchema.safeParse({ ends_at: ENV_END, plan_kind: 'yearly', monthly_credits: 5000, org_seats: 200, note: 'giữ' }).success).toBe(true);
  });
});

describe('R1 – quyết định năm ra mắt (cờ, mốc kết thúc theo đồng hồ, khách)', () => {
  it('cờ bật → áp; tắt → không (trừ user_ids); chưa có dòng DB → mặc định bật mọi môi trường', () => {
    expect(resolve(on)).toEqual(settings);
    expect(resolve(flag(false, on.rules))).toBeNull();
    expect(resolve(flag(false, { ...on.rules, user_ids: ['00000000-0000-4000-8000-000000000001'] }))).toEqual(settings);
    for (const env of ['development', 'test', 'staging', 'production']) expect(resolve(null, { appEnv: env })).toEqual(settings);
    expect(resolve(flag(true, { percent: 0 }))).toBeNull();
    expect(resolve(flag(true, { percent: 0 }), { subjectId: null })).toBeNull();
    expect(resolve(flag(true, { percent: 100 }))).not.toBeNull();
  });

  it('mốc ends_at: còn 1 ms → áp; đúng mốc hoặc sau → không (quay về Free/Pro thường)', () => {
    expect(resolve(on, { now: END - 1 })).not.toBeNull();
    expect(resolve(on, { now: END })).toBeNull();
    expect(resolve(on, { now: END + 86_400_000 })).toBeNull();
    // ends_at do admin đặt sớm hơn env thắng env
    expect(resolve(flag(true, { config: { ends_at: '2026-12-31T23:59:59+07:00' } }), { now: Date.parse('2027-01-02T00:00:00Z') })).toBeNull();
  });

  it('tài khoản khách không được năm ra mắt', () => {
    expect(resolve(on, { isGuest: true })).toBeNull();
    expect(resolve(on, { isGuest: false })).not.toBeNull();
  });

  it('cờ công khai + mặc định production: mở 4 chương trình, CJK, năm ra mắt; checkout tắt', () => {
    expect(PUBLIC_FLAG_KEYS).toContain(LAUNCH_ACCESS_FLAG);
    expect(FLAG_FALLBACKS).toMatchObject({ 'ff.billing.launch_access': true, 'ff.billing.checkout': false, 'ff.catalog.program.ielts': true, 'ff.catalog.program.jlpt': true, 'ff.catalog.program.hsk': true, 'ff.grading.speaking_cjk': true });
    expect(flagFallback('ff.billing.checkout', 'production')).toBe(false);
    expect(flagFallback(LAUNCH_ACCESS_FLAG, 'production')).toBe(true);
  });
});

describe('R1 – ghép quyền thật với năm ra mắt', () => {
  it('Free trong năm ra mắt → Pro, nguồn launch, hạn mức yearly, tính năng ⊇ gói tham chiếu', () => {
    const m = mergeLaunchAccess(freeReal, settings, REFERENCE);
    expect(m).toMatchObject({ isPro: true, planKind: 'yearly', accessSource: 'launch', accessEndsAt: new Date(END), launchEndsAt: new Date(END) });
    for (const f of REFERENCE) expect(m.features.has(f)).toBe(true);
    for (const f of FREE) expect(m.features.has(f)).toBe(true);
  });

  it('không áp → giữ nguyên quyền thật (Free: nguồn free, không hạn)', () => {
    expect(mergeLaunchAccess(freeReal, null, REFERENCE)).toEqual({ isPro: false, planKind: 'free', features: FREE, accessSource: 'free', accessEndsAt: null, launchEndsAt: null });
  });

  it('người đã trả phí không bị hạ: hạn mức = hạng cao hơn, nguồn + hạn của gói thật, tính năng thật giữ nguyên', () => {
    const subEnd = new Date('2027-03-01T00:00:00Z');
    const combo: RealAccess = { isPro: true, planKind: 'combo', features: new Set(['full_test', 'custom_feature']), source: 'subscription', endsAt: subEnd };
    const m = mergeLaunchAccess(combo, settings, REFERENCE);
    expect(m).toMatchObject({ isPro: true, planKind: 'combo', accessSource: 'subscription', accessEndsAt: subEnd, launchEndsAt: new Date(END) });
    expect(m.features.has('custom_feature')).toBe(true);
    expect(mergeLaunchAccess(combo, null, REFERENCE)).toMatchObject({ planKind: 'combo', accessSource: 'subscription', accessEndsAt: subEnd, launchEndsAt: null });
    expect(mergeLaunchAccess({ ...combo, planKind: 'monthly' }, settings, REFERENCE).planKind).toBe('yearly');
    expect(mergeLaunchAccess({ ...combo, planKind: 'b2b_seat', source: 'org' }, settings, REFERENCE)).toMatchObject({ planKind: 'yearly', accessSource: 'org' });
    expect(mergeLaunchAccess({ ...combo, planKind: 'monthly', source: 'promo', endsAt: null }, settings, REFERENCE)).toMatchObject({ accessSource: 'promo', accessEndsAt: null });
  });

  it('thứ hạng gói: free < monthly < yearly < lifetime < combo', () => {
    expect(maxPlanKind('free', 'yearly')).toBe('yearly');
    expect(maxPlanKind('monthly', 'yearly')).toBe('yearly');
    expect(maxPlanKind('lifetime', 'yearly')).toBe('lifetime');
    expect(maxPlanKind('combo', 'lifetime')).toBe('combo');
    expect(maxPlanKind('credit_pack', 'monthly')).toBe('monthly');
  });

  it('MỌI mục FEATURE_GATES qua FeatureGateService.check cho người dùng Free trong năm ra mắt (không 403 nâng cấp)', async () => {
    const m = mergeLaunchAccess(freeReal, settings, REFERENCE);
    const ctx: EntitlementContext = { userId: 'u', program: 'ielts', isPro: m.isPro, planKind: m.planKind, features: m.features, accessSource: m.accessSource, accessEndsAt: m.accessEndsAt, launchEndsAt: m.launchEndsAt };
    const gate = new FeatureGateService({ getContext: async () => ctx } as never, {} as never);
    for (const key of GATE_KEYS) {
      await expect(gate.check('u', 'ielts', key)).resolves.toBe(ctx);
      expect(evaluateGate(FEATURE_GATES[key], { features: m.features }).allowed).toBe(true);
    }
    // Đối chứng: hết năm ra mắt, Free vẫn bị chặn tính năng chỉ Pro
    const free = new FeatureGateService({ getContext: async () => ({ ...ctx, ...mergeLaunchAccess(freeReal, null, REFERENCE) }) } as never, {} as never);
    await expect(free.check('u', 'ielts', 'grade_writing')).rejects.toMatchObject({ status: 403 });
    await expect(free.check('u', 'toeic', 'shadowing')).rejects.toMatchObject({ status: 403 });
  });
});

describe('R1 – cache quyền không sống quá ends_at', () => {
  it('TTL ≤ 60 s và ≤ thời gian còn lại; bản cache năm ra mắt hết hiệu lực khi đồng hồ qua mốc', () => {
    expect(entitlementCacheTtl(null, 0)).toBe(60);
    expect(entitlementCacheTtl(new Date(END), END - 3_600_000)).toBe(60);
    expect(entitlementCacheTtl(new Date(END), END - 5_500)).toBe(6);
    expect(entitlementCacheTtl(new Date(END), END + 10)).toBe(1);
    const c: CachedContext = { isPro: true, planKind: 'yearly', features: ['grade_writing'], accessSource: 'launch', accessEndsAt: ENV_END, launchEndsAt: new Date(END).toISOString() };
    expect(isUsableCachedContext(c, END - 1)).toBe(true);
    expect(isUsableCachedContext(c, END)).toBe(false);
    expect(isUsableCachedContext({ ...c, launchEndsAt: null }, END + 1)).toBe(true);
    // Định dạng cũ (thiếu accessSource / planKind) → tính lại
    expect(isUsableCachedContext({ isPro: false, planKind: 'free', features: [] }, 0)).toBe(false);
    expect(isUsableCachedContext({ isPro: false, features: ['ai_tutor'] }, 0)).toBe(false);
  });

  it('EntitlementService: năm ra mắt → Pro + TTL giới hạn; qua ends_at → Free (bỏ bản cache cũ); đổi cờ → xoá cache', async () => {
    let now = END - 5_000;
    const store = new Map<string, { v: string; ttl: number }>();
    const client = {
      get: async (k: string) => store.get(k)?.v ?? null,
      set: async (k: string, v: string, _ex: string, ttl: number) => void store.set(k, { v, ttl }),
      scan: async () => ['0', [...store.keys()]] as [string, string[]],
      del: async (...ks: string[]) => ks.reduce((n, k) => n + (store.delete(k) ? 1 : 0), 0),
    };
    const listeners: Array<() => unknown> = [];
    const launch = { now: () => now, forUser: async (_u: string, _c: unknown, at: number) => (at < END ? settings : null), onChange: (fn: () => unknown) => void listeners.push(fn) };
    const svc = new EntitlementService({} as never, { safe: async (fn: (r: typeof client) => unknown) => fn(client) } as never, launch as never);
    let realCalls = 0;
    Object.assign(svc, {
      realAccess: async () => (realCalls++, freeReal),
      planFeatures: async (code: string) => [...(code === 'free' ? FREE : REFERENCE)],
    });
    const a = await svc.getContext('u1', 'ielts');
    expect(a).toMatchObject({ isPro: true, planKind: 'yearly', accessSource: 'launch', accessEndsAt: new Date(END), launchEndsAt: new Date(END) });
    expect(a.features.has('grade_writing')).toBe(true);
    expect(store.get('ent:u1:ielts')!.ttl).toBe(5);
    await svc.getContext('u1', 'ielts');
    expect(realCalls).toBe(1); // dùng cache
    now = END; // đồng hồ qua mốc trong lúc cache còn TTL
    const b = await svc.getContext('u1', 'ielts');
    expect(b).toMatchObject({ isPro: false, planKind: 'free', accessSource: 'free', launchEndsAt: null });
    expect(b.features.has('grade_writing')).toBe(false);
    expect(realCalls).toBe(2);
    expect(store.get('ent:u1:ielts')!.ttl).toBe(60);
    // PUT /admin/flags ff.billing.launch_access → người nghe xoá mọi cache quyền
    expect(listeners).toHaveLength(1);
    await listeners[0]!();
    expect(store.size).toBe(0);
  });
});

describe('R1 – credit năm ra mắt', () => {
  it('lượt tháng: năm ra mắt + đã xác minh → 5 000 (launch_monthly); chưa xác minh / không áp → Free 300', () => {
    expect(monthlyGrantFor('2026-12', { freeAmount: 300, launch: settings, verified: true })).toEqual({ amount: 5000, refType: 'launch_monthly', refId: launchMonthlyRefId('2026-12'), note: 'launch_monthly:2026-12' });
    expect(monthlyGrantFor('2026-12', { freeAmount: 300, launch: settings, verified: false })).toEqual({ amount: 300, refType: 'free_monthly', refId: freeMonthlyRefId('2026-12'), note: 'free_monthly:2026-12' });
    expect(monthlyGrantFor('2026-12', { freeAmount: 300, launch: null, verified: true })).toMatchObject({ amount: 300, refType: 'free_monthly' });
    expect(monthlyGrantFor('2026-12', { freeAmount: 300, launch: { ...settings, monthlyCredits: 0 }, verified: true })).toMatchObject({ amount: 300, refType: 'free_monthly' });
    expect(monthlyGrantFor('2026-12', { freeAmount: 0, launch: null, verified: true })).toBeNull();
  });

  it('ref_id theo kỳ ổn định, dạng UUID, khác giữa Free và năm ra mắt, khác giữa các tháng', () => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(launchMonthlyRefId('2026-12')).toMatch(uuid);
    expect(launchMonthlyRefId('2026-12')).toBe(launchMonthlyRefId('2026-12'));
    expect(launchMonthlyRefId('2026-12')).not.toBe(launchMonthlyRefId('2027-01'));
    expect(launchMonthlyRefId('2026-12')).not.toBe(freeMonthlyRefId('2026-12'));
  });
});
