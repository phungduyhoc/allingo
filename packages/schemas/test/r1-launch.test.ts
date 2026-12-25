import { describe, expect, it } from 'vitest';
import {
  ACCESS_SOURCES,
  DEFAULT_QUOTAS,
  LAUNCH_ACCESS_DEFAULTS,
  LAUNCH_ACCESS_DEFAULT_ENDS_AT,
  LAUNCH_ACCESS_FLAG,
  PROGRAM_LIST,
  PROGRAM_REGISTRY,
  entitlementsSchema,
  launchAccessConfigInputSchema,
  organizationSchema,
  parseLaunchAccessConfig,
  programSchema,
} from '../src/index.js';

/** v1.2 – R1 (năm ra mắt): hằng số + DTO dùng chung API/web/mobile */
describe('R1 – năm ra mắt (schemas)', () => {
  it('cờ + mặc định khớp quyết định chủ sản phẩm; plan_kind có hạn mức Pro trong DEFAULT_QUOTAS', () => {
    expect(LAUNCH_ACCESS_FLAG).toBe('ff.billing.launch_access');
    expect(Date.parse(LAUNCH_ACCESS_DEFAULT_ENDS_AT)).toBe(Date.parse('2027-11-30T16:59:59Z'));
    expect(LAUNCH_ACCESS_DEFAULTS).toMatchObject({ plan_kind: 'yearly', monthly_credits: 5000, org_seats: 200 });
    expect(DEFAULT_QUOTAS.some((q) => q.plan_kind === LAUNCH_ACCESS_DEFAULTS.plan_kind && q.feature === 'ai_explain')).toBe(true);
  });

  it('cấu hình đọc khoan dung (không ném), ghi kiểm chặt', () => {
    expect(parseLaunchAccessConfig({ ends_at: '2027-06-30T23:59:59+07:00', org_seats: 50 })).toEqual({ ends_at: '2027-06-30T23:59:59+07:00', plan_kind: 'yearly', reference_plan: 'combo_all_yearly', monthly_credits: 5000, org_seats: 50 });
    expect(parseLaunchAccessConfig({ plan_kind: 'free', monthly_credits: 1.5, org_seats: -1 })).toMatchObject({ plan_kind: 'yearly', monthly_credits: 5000, org_seats: 200 });
    expect(parseLaunchAccessConfig('garbage').plan_kind).toBe('yearly');
    expect(launchAccessConfigInputSchema.safeParse({ plan_kind: 'free' }).success).toBe(false);
    expect(launchAccessConfigInputSchema.safeParse({ ends_at: '2027-11-30' }).success).toBe(false);
    expect(launchAccessConfigInputSchema.safeParse({ ends_at: LAUNCH_ACCESS_DEFAULT_ENDS_AT, ...LAUNCH_ACCESS_DEFAULTS }).success).toBe(true);
  });

  it('registry: content_status stable (TOEIC, IELTS) | preview (JLPT, HSK) – hợp lệ với programSchema', () => {
    expect(Object.fromEntries(PROGRAM_LIST.map((p) => [p.code, p.content_status]))).toEqual({ toeic: 'stable', ielts: 'stable', jlpt: 'preview', hsk: 'preview' });
    expect(programSchema.shape.content_status.safeParse(PROGRAM_REGISTRY.jlpt.content_status).success).toBe(true);
    expect(programSchema.shape.content_status.safeParse('beta').success).toBe(false);
  });

  it('DTO: Entitlements nhận access_source/access_ends_at/launch_ends_at (tuỳ chọn cho client cũ); Organization.seats_source', () => {
    expect(ACCESS_SOURCES).toEqual(['subscription', 'org', 'promo', 'launch', 'free']);
    const base = { program: 'toeic', is_pro: true, features: ['grade_writing'], quotas: [], credits: 5000 };
    expect(entitlementsSchema.safeParse(base).success).toBe(true);
    expect(entitlementsSchema.safeParse({ ...base, access_source: 'launch', access_ends_at: '2027-11-30T16:59:59.000Z', launch_ends_at: '2027-11-30T16:59:59.000Z' }).success).toBe(true);
    expect(entitlementsSchema.safeParse({ ...base, access_source: 'beta' }).success).toBe(false);
    expect(organizationSchema.shape.seats_source.safeParse('launch').success).toBe(true);
    expect(organizationSchema.shape.seats_source.safeParse('trial').success).toBe(false);
  });
});
