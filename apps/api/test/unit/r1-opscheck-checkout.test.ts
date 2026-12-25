import { describe, expect, it } from 'vitest';
import { envSchema, type Env } from '../../src/config/env.js';
import {
  evaluateStaticRules,
  exitCode,
  PROVIDER_CHECKS,
  resolveStaticFacts,
  runProviderChecks,
  type CheckContext,
  type InfraClients,
} from '../../src/ops/provider-check/index.js';

/**
 * v1.0 năm ra mắt (ADR-0055, ADR-0056): checkout tắt → ops:check không chặn production vì thiếu cổng thanh toán/hoá đơn điện tử thật
 * (mock/không cổng/einvoice mock). Bật checkout (hoặc có tester trong rules.user_ids) → luật áp lại như cũ.
 */
const STRONG = 'Zq8v1N7rY2xKp4LmB9sT6wQe3HjU5cRa0FgD';
const CHECKOUT_RULES = ['payments.no_mock', 'payments.real', 'einvoice.real'];

/** Production VPS năm ra mắt: mọi luật khác đạt; PAYMENT_PROVIDERS=mock + EINVOICE_PROVIDER=mock (mặc định) */
function launchProd(over: Record<string, string> = {}): Env {
  return envSchema.parse({
    APP_ENV: 'production',
    DATABASE_URL: 'postgres://allingo_app:pw@postgres/allingo',
    AUTH_SECRET: STRONG,
    INTERNAL_API_TOKEN: 'Internal-Token-0123456789abcdef',
    MFA_ENCRYPTION_KEY: 'k1',
    INTEGRATION_ENCRYPTION_KEY: 'k2',
    NOTIFY_UNSUBSCRIBE_SECRET: 'k3',
    ANALYTICS_HASH_SALT: 'k4',
    METRICS_TOKEN: 'm',
    COOKIE_SECURE: 'true',
    TRUST_PROXY: 'true',
    API_PUBLIC_URL: 'https://api.allingo.example',
    WEB_PUBLIC_URL: 'https://app.allingo.example',
    CMS_PUBLIC_URL: 'https://cms.allingo.example',
    CORS_ORIGINS: 'https://app.allingo.example,https://cms.allingo.example',
    STORAGE_DRIVER: 's3',
    EMAIL_PROVIDER: 'smtp',
    SMTP_HOST: 'smtp.gmail.com',
    AI_PROVIDER: 'live',
    GOOGLE_GENERATIVE_AI_API_KEY: 'g',
    SPEECH_PROVIDER: 'azure',
    PAYMENT_PROVIDERS: 'mock',
    ...over,
  });
}

const status = (r: ReturnType<typeof evaluateStaticRules>, id: string) => r.find((x) => x.id === id)?.status;

function ctx(env: Env, clients: Partial<InfraClients> = {}): CheckContext {
  const base: InfraClients = {
    postgres: async () => ({
      version: '16',
      role: 'allingo_app',
      bypassRls: false,
      superuser: false,
      extensions: [],
      migrations: 1,
    }),
    redis: async () => ({ pong: true, maxmemoryPolicy: 'noeviction', version: null }),
    s3HeadBucket: async () => undefined,
    smtpVerify: async () => undefined,
  };
  return {
    env,
    fetch: () => Promise.reject(new Error('no network')),
    clients: { ...base, ...clients },
    timeoutMs: 200,
    now: () => new Date('2026-11-20T00:00:00Z'),
  };
}

describe('R1 – ops:check bỏ luật thanh toán/hoá đơn khi checkout tắt', () => {
  it('checkout tắt: mock/thiếu cổng thật/hoá đơn giả → bỏ qua (không chặn), có dòng trạng thái bán hàng', () => {
    const r = evaluateStaticRules(launchProd(), { checkoutEnabled: false, checkoutSource: 'db' });
    for (const id of CHECKOUT_RULES) expect(status(r, id)).toBe('skip');
    expect(r.find((x) => x.id === 'billing.checkout')).toMatchObject({ status: 'ok', required: false });
    expect(r.find((x) => x.id === 'billing.checkout')?.detail).toContain('tắt (cờ trong DB)');
    expect(r.filter((x) => x.status === 'fail').map((x) => x.id)).toEqual([]);
    expect(exitCode(r)).toBe(0);
  });

  it('checkout bật hoặc không biết → luật áp như cũ (lỗi ở production)', () => {
    for (const facts of [
      { checkoutEnabled: true, checkoutSource: 'db' as const },
      {},
      { checkoutSource: 'unknown' as const },
    ]) {
      const r = evaluateStaticRules(launchProd(), facts);
      for (const id of CHECKOUT_RULES) expect(status(r, id)).toBe('fail');
      expect(exitCode(r)).toBe(1);
    }
  });

  it('luật khác không bị ảnh hưởng: AI mock vẫn lỗi khi checkout tắt; development không áp luật', () => {
    const r = evaluateStaticRules(launchProd({ AI_PROVIDER: 'mock' }), { checkoutEnabled: false });
    expect(status(r, 'ai.live')).toBe('fail');
    expect(
      evaluateStaticRules(envSchema.parse({ DATABASE_URL: 'postgres://x', AUTH_SECRET: STRONG }), {
        checkoutEnabled: false,
      }),
    ).toEqual([]);
  });

  it('runner đọc cờ trong DB: tắt → bỏ qua; tắt nhưng có tester → áp luật; chưa có dòng → mặc định production (tắt)', async () => {
    const off = await runProviderChecks(
      [],
      ctx(launchProd(), { featureFlag: async () => ({ enabled: false, rules: {} }) }),
    );
    expect(status(off, 'payments.real')).toBe('skip');
    expect(exitCode(off)).toBe(0);

    const testers = await runProviderChecks(
      [],
      ctx(launchProd(), {
        featureFlag: async () => ({ enabled: false, rules: { user_ids: ['00000000-0000-4000-8000-000000000001'] } }),
      }),
    );
    expect(status(testers, 'payments.real')).toBe('fail');

    const on = await runProviderChecks(
      [],
      ctx(launchProd(), { featureFlag: async () => ({ enabled: true, rules: {} }) }),
    );
    expect(status(on, 'einvoice.real')).toBe('fail');

    expect(await resolveStaticFacts(ctx(launchProd(), { featureFlag: async () => null }))).toEqual({
      checkoutEnabled: false,
      checkoutSource: 'default',
    });
  });

  it('runner: đọc cờ lỗi → không biết (chặt); --static không đọc DB mà dùng mặc định', async () => {
    const broken = await runProviderChecks(
      [],
      ctx(launchProd(), { featureFlag: () => Promise.reject(new Error('ECONNREFUSED')) }),
    );
    expect(status(broken, 'payments.no_mock')).toBe('fail');
    expect(broken.find((x) => x.id === 'billing.checkout')).toBeUndefined();

    let called = 0;
    const st = await runProviderChecks(
      [],
      ctx(launchProd(), { featureFlag: async () => (called++, { enabled: true, rules: {} }) }),
      { staticOnly: true },
    );
    expect(called).toBe(0);
    expect(status(st, 'payments.real')).toBe('skip');
    expect(st.find((x) => x.id === 'billing.checkout')?.detail).toContain('mặc định');
  });

  it('probe MISA/cổng thanh toán (checkoutOnly): EINVOICE_PROVIDER=misa chưa có tài khoản → bỏ qua khi checkout tắt, lỗi khi bật', async () => {
    // API chặn EINVOICE_PROVIDER=mock ở production → env VPS năm ra mắt đặt misa mà chưa có tài khoản MISA
    const e = launchProd({ EINVOICE_PROVIDER: 'misa', PAYMENT_PROVIDERS: 'vnpay' });
    const probes = PROVIDER_CHECKS.filter((c) => c.id === 'misa' || c.id === 'vnpay');
    const off = await runProviderChecks(probes, ctx(e, { featureFlag: async () => ({ enabled: false, rules: {} }) }));
    expect(off.find((x) => x.id === 'misa')).toMatchObject({ status: 'skip', required: false, detail: 'chưa cấu hình – checkout tắt (ADR-0055)' });
    expect(off.find((x) => x.id === 'vnpay')).toMatchObject({ status: 'skip', required: false });
    expect(exitCode(off)).toBe(0);
    const on = await runProviderChecks(probes, ctx(e, { featureFlag: async () => ({ enabled: true, rules: {} }) }));
    expect(on.find((x) => x.id === 'misa')).toMatchObject({ status: 'fail', required: true, detail: 'bắt buộc nhưng chưa cấu hình' });
    expect(on.find((x) => x.id === 'vnpay')).toMatchObject({ status: 'fail', required: true });
  });
});
