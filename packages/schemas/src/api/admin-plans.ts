import { z } from 'zod';
import { isoDateTimeSchema, localizedTextSchema, uuidSchema } from '../common.js';
import { FEATURE_CODES } from '../product/index.js';
import { PLAN_KINDS } from './billing.js';

/**
 * Đợt 1 – GET/PUT /admin/plans: sửa gói, giá, quota và bảng credit theo tác vụ AI không cần deploy.
 * Giá có phiên bản theo thời gian (`billing.prices.valid_from/valid_to`) – đổi giá = đóng dòng cũ + tạo dòng mới.
 */
export const QUOTA_PERIODS = ['day', 'month', 'lifetime'] as const;
export const KNOWN_FEATURE_CODES: readonly string[] = Object.values(FEATURE_CODES);

const featureCodeSchema = z.string().refine((c) => KNOWN_FEATURE_CODES.includes(c), { message: 'unknown feature code' });

export const adminPlanPriceSchema = z.object({
  id: uuidSchema,
  amount: z.number(),
  currency: z.string(),
  compare_at: z.number().nullable(),
  valid_from: isoDateTimeSchema,
  valid_to: isoDateTimeSchema.nullable(),
});
export type AdminPlanPrice = z.infer<typeof adminPlanPriceSchema>;

export const adminPlanSchema = z.object({
  id: uuidSchema,
  code: z.string(),
  kind: z.enum(PLAN_KINDS),
  programs: z.array(z.string()),
  name: localizedTextSchema,
  description: localizedTextSchema.nullable(),
  credits_included: z.number().int(),
  credits_period: z.string().nullable(),
  duration_days: z.number().int().nullable(),
  features: z.record(z.string(), z.unknown()),
  is_active: z.boolean(),
  sort_order: z.number().int(),
  price: adminPlanPriceSchema.nullable(),
  scheduled_price: adminPlanPriceSchema.nullable(),
});
export type AdminPlan = z.infer<typeof adminPlanSchema>;

export const adminQuotaSchema = z.object({
  plan_kind: z.enum(PLAN_KINDS),
  feature_code: featureCodeSchema,
  period: z.enum(QUOTA_PERIODS),
  /** PUT: null = bỏ giới hạn (xoá dòng `billing.quotas`) */
  limit_value: z.number().int().min(0).max(1_000_000).nullable(),
});
export type AdminQuota = z.infer<typeof adminQuotaSchema>;

export const adminCreditCostSchema = z.object({ task_code: z.string(), credits_cost: z.number().int(), is_active: z.boolean() });
export type AdminCreditCost = z.infer<typeof adminCreditCostSchema>;

export const adminPlanConfigSchema = z.object({
  plans: z.array(adminPlanSchema),
  quotas: z.array(adminQuotaSchema),
  credit_costs: z.array(adminCreditCostSchema),
  known: z.object({ feature_codes: z.array(z.string()) }),
});
export type AdminPlanConfig = z.infer<typeof adminPlanConfigSchema>;

export const adminPlanPatchSchema = z
  .object({
    code: z.string().min(1).max(64),
    name: localizedTextSchema.optional(),
    description: localizedTextSchema.nullable().optional(),
    credits_included: z.number().int().min(0).max(10_000_000).optional(),
    duration_days: z.number().int().min(1).max(36_500).nullable().optional(),
    features: z.record(featureCodeSchema, z.boolean()).optional(),
    is_active: z.boolean().optional(),
    sort_order: z.number().int().min(-1000).max(1000).optional(),
    price: z
      .object({
        amount: z.number().min(1000).max(1_000_000_000),
        compare_at: z.number().min(0).max(1_000_000_000).nullable().optional(),
        effective_from: isoDateTimeSchema.optional(),
      })
      .refine((p) => p.compare_at === null || p.compare_at === undefined || p.compare_at > p.amount, { message: 'compare_at must be greater than amount', path: ['compare_at'] })
      .optional(),
  })
  .strict();
export type AdminPlanPatch = z.infer<typeof adminPlanPatchSchema>;

const quotaKey = (q: Pick<AdminQuota, 'plan_kind' | 'feature_code' | 'period'>) => `${q.plan_kind}|${q.feature_code}|${q.period}`;

export const adminPlansUpdateSchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
    plans: z.array(adminPlanPatchSchema).max(50).default([]),
    quotas: z.array(adminQuotaSchema).max(200).default([]),
    credit_costs: z.array(z.object({ task_code: z.string().min(1).max(64), credits_cost: z.number().int().min(0).max(10_000) })).max(100).default([]),
  })
  .superRefine((v, ctx) => {
    const dup = <T>(items: T[], key: (x: T) => string, path: string) => {
      const seen = new Set<string>();
      items.forEach((x, i) => {
        const k = key(x);
        if (seen.has(k)) ctx.addIssue({ code: 'custom', path: [path, i], message: `duplicate ${path} entry` });
        seen.add(k);
      });
    };
    dup(v.plans, (p) => p.code, 'plans');
    dup(v.quotas, quotaKey, 'quotas');
    dup(v.credit_costs, (c) => c.task_code, 'credit_costs');
    if (!v.plans.length && !v.quotas.length && !v.credit_costs.length) ctx.addIssue({ code: 'custom', path: ['plans'], message: 'nothing to update' });
  });
export type AdminPlansUpdate = z.infer<typeof adminPlansUpdateSchema>;
