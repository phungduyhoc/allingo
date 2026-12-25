import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { envSchema, type Env } from '../../src/config/env.js';
import { evaluateStaticRules, exitCode, PROVIDER_CHECKS, redact, renderReport, runProviderChecks, type CheckContext, type CheckFetch, type InfraClients, type ProviderCheck } from '../../src/ops/provider-check/index.js';

const STRONG = 'Zq8v1N7rY2xKp4LmB9sT6wQe3HjU5cRa0FgD';

function env(over: Record<string, string> = {}): Env {
  return envSchema.parse({ DATABASE_URL: 'postgres://u:pw-very-secret@db/allingo', AUTH_SECRET: 'unit-test-secret-at-least-32-characters!!', ...over });
}

/** Cấu hình staging "sạch" (mọi luật tĩnh đạt) để từng test chỉ đổi một biến */
function cleanStaging(over: Record<string, string> = {}): Env {
  return env({
    APP_ENV: 'staging',
    AUTH_SECRET: STRONG,
    INTERNAL_API_TOKEN: 'Internal-Token-0123456789abcdef',
    MFA_ENCRYPTION_KEY: 'k1',
    INTEGRATION_ENCRYPTION_KEY: 'k2',
    NOTIFY_UNSUBSCRIBE_SECRET: 'k3',
    ANALYTICS_HASH_SALT: 'k4',
    METRICS_TOKEN: 'm',
    COOKIE_SECURE: 'true',
    TRUST_PROXY: 'true',
    API_PUBLIC_URL: 'https://api-stg.allingo.example',
    WEB_PUBLIC_URL: 'https://app-stg.allingo.example',
    CMS_PUBLIC_URL: 'https://cms-stg.allingo.example',
    CORS_ORIGINS: 'https://app-stg.allingo.example,https://cms-stg.allingo.example',
    ESMS_API_KEY: 'a',
    ESMS_SECRET_KEY: 'b',
    ESMS_BRANDNAME: 'ALLINGO',
    STORAGE_DRIVER: 's3',
    EMAIL_PROVIDER: 'smtp',
    SMTP_HOST: 'smtp.example.net',
    AI_PROVIDER: 'live',
    GOOGLE_GENERATIVE_AI_API_KEY: 'g',
    SPEECH_PROVIDER: 'azure',
    PAYMENT_PROVIDERS: 'vnpay',
    EINVOICE_PROVIDER: 'misa',
    EINVOICE_SELLER_TAX_CODE: '0312345678',
    SENTRY_DSN: 'https://pub@o1.ingest.sentry.io/42',
    OTEL_ENABLED: 'true',
    VAPID_PUBLIC_KEY: 'p',
    VAPID_PRIVATE_KEY: 'q',
    ...over,
  });
}

type Route = (url: string, init: Parameters<CheckFetch>[1]) => { status: number; body: unknown } | null;
function router(routes: Route[]): { fetch: CheckFetch; calls: string[] } {
  const calls: string[] = [];
  const fetch: CheckFetch = async (url, init) => {
    calls.push(`${init.method} ${url}`);
    for (const r of routes) {
      const hit = r(url, init);
      if (hit) return { status: hit.status, text: async () => (typeof hit.body === 'string' ? hit.body : JSON.stringify(hit.body)) };
    }
    throw Object.assign(new Error('no route'), { code: 'ECONNREFUSED' });
  };
  return { fetch, calls };
}

const clients: InfraClients = {
  postgres: async () => ({ version: '16.4', role: 'allingo_app', bypassRls: false, superuser: false, extensions: ['vector', 'citext', 'pg_trgm'], migrations: 20 }),
  redis: async () => ({ pong: true, maxmemoryPolicy: 'noeviction', version: '8.0.1' }),
  s3HeadBucket: async () => undefined,
  smtpVerify: async () => undefined,
};

function ctx(e: Env, fetch: CheckFetch, c: Partial<InfraClients> = {}): CheckContext {
  return { env: e, fetch, clients: { ...clients, ...c }, timeoutMs: 500, now: () => new Date('2026-11-18T03:00:00Z') };
}
const only = (id: string) => PROVIDER_CHECKS.filter((c) => c.id === id);

describe('Đợt 6 – ops:check luật cấu hình tĩnh', () => {
  it('development/test: không áp luật; staging sạch: tất cả OK', () => {
    expect(evaluateStaticRules(env())).toEqual([]);
    const r = evaluateStaticRules(cleanStaging());
    expect(r.length).toBeGreaterThan(20);
    expect(r.filter((x) => x.status !== 'ok').map((x) => x.id)).toEqual([]);
  });

  it('cấu hình dev mang lên staging → lỗi chặn (secret yếu, cookie, URL http, OTP cố định, mock)', () => {
    const r = evaluateStaticRules(env({ APP_ENV: 'staging', OTP_DEV_FIXED_CODE: '123456', OAUTH_MOCK: 'true', STORAGE_DRIVER: 'fs' }));
    const failed = r.filter((x) => x.status === 'fail').map((x) => x.id);
    expect(failed).toEqual(expect.arrayContaining(['secret.auth', 'secret.internal_token', 'cookie.secure', 'urls.https', 'otp.fixed_code', 'oauth.mock', 'storage.s3', 'email.real']));
    expect(r.find((x) => x.id === 'ai.live')?.status).toBe('warn');
  });

  it('production chặt hơn staging: AI/Speech/thanh toán/hoá đơn giả là lỗi', () => {
    const p = evaluateStaticRules(cleanStaging({ APP_ENV: 'production', AI_PROVIDER: 'mock', SPEECH_PROVIDER: 'mock', PAYMENT_PROVIDERS: 'mock', EINVOICE_PROVIDER: 'mock' }));
    const failed = p.filter((x) => x.status === 'fail').map((x) => x.id);
    expect(failed).toEqual(expect.arrayContaining(['ai.live', 'speech.azure', 'payments.no_mock', 'payments.real', 'einvoice.real']));
    const s = evaluateStaticRules(cleanStaging({ AI_PROVIDER: 'mock', PAYMENT_PROVIDERS: 'mock' }));
    expect(s.find((x) => x.id === 'ai.live')?.status).toBe('warn');
    expect(s.find((x) => x.id === 'payments.no_mock')).toBeUndefined();
  });
});

describe('Đợt 6 – ops:check bộ chạy', () => {
  const probe = (over: Partial<ProviderCheck>): ProviderCheck => ({ id: 'x', group: 'ai', label: 'X', configured: () => true, run: async () => ({ status: 'ok', detail: 'ok' }), ...over });

  it('chưa cấu hình: tuỳ chọn → bỏ qua, bắt buộc ở staging → lỗi; probe ném lỗi/treo → lỗi có mô tả', async () => {
    const checks = [
      probe({ id: 'a', configured: () => false }),
      probe({ id: 'b', configured: () => false, required: () => true }),
      probe({ id: 'c', run: () => Promise.reject(Object.assign(new Error('x'), { code: 'ENOTFOUND' })) }),
      probe({ id: 'd', run: () => new Promise(() => undefined) }),
    ];
    const r = await runProviderChecks(checks, { ...ctx(cleanStaging(), router([]).fetch), timeoutMs: 10 }, {});
    const by = Object.fromEntries(r.filter((x) => x.group !== 'config').map((x) => [x.id, x]));
    expect(by.a).toMatchObject({ status: 'skip', required: false });
    expect(by.b).toMatchObject({ status: 'fail', required: true, detail: 'bắt buộc nhưng chưa cấu hình' });
    expect(by.c).toMatchObject({ status: 'fail', detail: 'không kết nối được (ENOTFOUND)' });
    expect(by.d).toMatchObject({ status: 'fail', detail: 'quá thời gian chờ' });
    expect(exitCode(r)).toBe(1);
  });

  it('--only theo id hoặc nhóm; --static không gọi mạng; strict tính cả cảnh báo', async () => {
    const r = await runProviderChecks(PROVIDER_CHECKS, ctx(cleanStaging(), router([]).fetch), { only: ['infra'] });
    expect(new Set(r.map((x) => x.group))).toEqual(new Set(['infra']));
    const { fetch, calls } = router([]);
    const st = await runProviderChecks(PROVIDER_CHECKS, ctx(cleanStaging({ METRICS_TOKEN: '' }), fetch), { staticOnly: true });
    expect(st.every((x) => x.group === 'config')).toBe(true);
    expect(calls).toEqual([]);
    expect(exitCode(st)).toBe(0);
    expect(exitCode(st, true)).toBe(1);
  });

  it('báo cáo che secret lọt vào chi tiết + dòng tổng', () => {
    const e = env();
    const r = redact([{ id: 'p', group: 'infra', label: 'PG', status: 'fail', detail: `kết nối postgres://u:pw-very-secret@db/allingo lỗi`, ms: 3, required: true }], e);
    expect(r[0]!.detail).not.toContain('pw-very-secret');
    expect(r[0]!.detail).toContain('***');
    const txt = renderReport(r, e, new Date('2026-11-18T03:00:00Z'));
    expect(txt).toContain('APP_ENV=development');
    expect(txt).toContain('Tổng: 0 OK · 0 cảnh báo · 1 lỗi · 0 bỏ qua');
  });
});

describe('Đợt 6 – ops:check probe hạ tầng', () => {
  it('Postgres: vai trò bỏ qua RLS ở staging → lỗi, dev → cảnh báo; thiếu extension → lỗi; Redis không noeviction → lỗi ở staging', async () => {
    const pgBypass = { postgres: async () => ({ version: '16.4', role: 'allingo', bypassRls: true, superuser: true, extensions: ['vector', 'citext', 'pg_trgm'], migrations: 20 }) };
    const stg = (await runProviderChecks(only('postgres'), ctx(cleanStaging(), router([]).fetch, pgBypass), { only: ['postgres'] }))[0]!;
    expect(stg.status).toBe('fail');
    const dev = (await runProviderChecks(only('postgres'), ctx(env(), router([]).fetch, pgBypass)))[0]!;
    expect(dev.status).toBe('warn');
    const noExt = (await runProviderChecks(only('postgres'), ctx(env(), router([]).fetch, { postgres: async () => ({ version: '16.4', role: 'a', bypassRls: false, superuser: false, extensions: ['citext'], migrations: null }) })))[0]!;
    expect(noExt).toMatchObject({ status: 'fail', detail: 'thiếu extension vector, pg_trgm' });
    const redisLru = (await runProviderChecks(only('redis'), ctx(cleanStaging(), router([]).fetch, { redis: async () => ({ pong: true, maxmemoryPolicy: 'allkeys-lru', version: '7' }) }), { only: ['redis'] }))[0]!;
    expect(redisLru.status).toBe('fail');
  });

  it('S3: liệt kê bucket không truy cập được', async () => {
    const r = (
      await runProviderChecks(only('storage'), ctx(cleanStaging(), router([]).fetch, { s3HeadBucket: async (b) => (b.includes('recordings') ? Promise.reject(Object.assign(new Error('nf'), { $metadata: { httpStatusCode: 404 } })) : undefined) }), { only: ['storage'] })
    )[0]!;
    expect(r.status).toBe('fail');
    expect(r.detail).toContain('allingo-recordings (404)');
  });
});

describe('Đợt 6 – ops:check probe nhà cung cấp (HTTP giả)', () => {
  const run1 = async (id: string, e: Env, routes: Route[]) => (await runProviderChecks(only(id), ctx(e, router(routes).fetch), { only: [id] }))[0]!;

  it('Google OAuth: invalid_grant = client hợp lệ; invalid_client = sai; không secret = chỉ đăng nhập', async () => {
    const e = env({ GOOGLE_CLIENT_ID: 'abc.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 's' });
    const certs: Route = (u) => (u.includes('oauth2/v3/certs') ? { status: 200, body: { keys: [] } } : null);
    const token = (error: string): Route => (u, i) => (u.includes('oauth2.googleapis.com/token') && i.body?.includes('code=allingo-provider-check') ? { status: 400, body: { error } } : null);
    expect((await run1('google_oauth', e, [certs, token('invalid_grant')])).status).toBe('ok');
    expect((await run1('google_oauth', e, [certs, token('invalid_client')])).status).toBe('fail');
    expect((await run1('google_oauth', e, [certs, token('redirect_uri_mismatch')])).status).toBe('warn');
    const noSecret = await run1('google_oauth', env({ GOOGLE_CLIENT_ID: 'abc.apps.googleusercontent.com' }), [certs]);
    expect(noSecret).toMatchObject({ status: 'ok' });
    expect(noSecret.detail).toContain('Calendar tắt');
  });

  it('Gemini: thiếu model cấu hình → cảnh báo; khoá sai → lỗi', async () => {
    const e = env({ GOOGLE_GENERATIVE_AI_API_KEY: 'g-key' });
    const models = (names: string[]): Route => (u, i) => (u.startsWith('https://generativelanguage.googleapis.com/') && i.headers?.['x-goog-api-key'] === 'g-key' ? { status: 200, body: { models: names.map((n) => ({ name: `models/${n}` })) } } : null);
    expect((await run1('gemini', e, [models(['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-embedding-001', 'gemini-live-2.5-flash-native-audio'])])).status).toBe('ok');
    const partial = await run1('gemini', e, [models(['gemini-2.5-flash'])]);
    expect(partial.status).toBe('warn');
    expect(partial.detail).toContain('gemini-2.5-pro');
    expect((await run1('gemini', e, [() => ({ status: 400, body: {} })])).status).toBe('fail');
  });

  it('Anthropic: alias khớp id có hậu tố ngày', async () => {
    const r = await run1('anthropic', env({ ANTHROPIC_API_KEY: 'k', CLAUDE_SONNET_MODEL: 'claude-sonnet-4-5', CLAUDE_HAIKU_MODEL: 'claude-haiku-4-5' }), [(u) => (u.startsWith('https://api.anthropic.com/v1/models') ? { status: 200, body: { data: [{ id: 'claude-sonnet-4-5-20250929' }, { id: 'claude-haiku-4-5-20251001' }] } } : null)]);
    expect(r.status).toBe('ok');
  });

  it('Anthropic: model mặc định thế hệ 5.5 (D7) có trong /v1/models → ok', async () => {
    const r = await run1('anthropic', env({ ANTHROPIC_API_KEY: 'k' }), [(u) => (u.startsWith('https://api.anthropic.com/v1/models') ? { status: 200, body: { data: [{ id: 'claude-sonnet-5-5' }, { id: 'claude-haiku-5-5' }, { id: 'claude-opus-5-5' }] } } : null)]);
    expect(r.status).toBe('ok');
  });

  it('LiveKit: JWT roomList hợp lệ → ok; ws:// ở staging → lỗi', async () => {
    const e = env({ LIVEKIT_URL: 'wss://allingo.livekit.example', LIVEKIT_API_KEY: 'APIkey', LIVEKIT_API_SECRET: 'secret-0123456789abcdef0123456789' });
    const r = await run1('livekit', e, [
      (u, i) => {
        if (!u.endsWith('/twirp/livekit.RoomService/ListRooms')) return null;
        const [h, p, s] = (i.headers?.authorization ?? '').replace('Bearer ', '').split('.');
        const sig = createHmac('sha256', 'secret-0123456789abcdef0123456789').update(`${h}.${p}`).digest('base64url');
        const claims = JSON.parse(Buffer.from(p!, 'base64url').toString()) as { iss: string; video: { roomList: boolean } };
        return sig === s && claims.iss === 'APIkey' && claims.video.roomList ? { status: 200, body: { rooms: [{}, {}] } } : { status: 401, body: {} };
      },
    ]);
    expect(r.status).toBe('ok');
    expect(r.detail).toContain('2 phòng');
    expect(r.detail).toContain('https://allingo.livekit.example'.replace('https://', ''));
    expect((await run1('livekit', cleanStaging({ LIVEKIT_URL: 'ws://localhost:7880', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's' }), [])).status).toBe('fail');
  });

  it('VNPay: querydr giao dịch không tồn tại (91) = khoá hợp lệ; sai checksum (97) = lỗi; sandbox ở production = lỗi', async () => {
    const e = env({ VNPAY_TMN_CODE: 'TMN01', VNPAY_HASH_SECRET: 'HASHSECRET0123456789' });
    const querydr = (code: string): Route => (u) => (u.includes('merchant_webapi') ? { status: 200, body: { vnp_ResponseCode: code, vnp_Message: 'x' } } : null);
    expect(await run1('vnpay', e, [querydr('91')])).toMatchObject({ status: 'ok' });
    expect(await run1('vnpay', e, [querydr('97')])).toMatchObject({ status: 'fail', detail: 'sandbox · mã 97' });
    expect((await run1('vnpay', cleanStaging({ APP_ENV: 'production', VNPAY_TMN_CODE: 'T', VNPAY_HASH_SECRET: 'H' }), [])).detail).toContain('sandbox ở production');
  });

  it('eSMS: số dư thấp → cảnh báo; Turnstile: secret hợp lệ / bị từ chối', async () => {
    const e = env({ ESMS_API_KEY: 'ak', ESMS_SECRET_KEY: 'sk', ESMS_BRANDNAME: 'B' });
    expect((await run1('esms', e, [(u) => (u.includes('/GetBalance/ak/sk') ? { status: 200, body: { CodeResponse: '100', Balance: 1_500_000 } } : null)])).status).toBe('ok');
    expect((await run1('esms', e, [(u) => (u.includes('/GetBalance/') ? { status: 200, body: { CodeResponse: '100', Balance: 50_000 } } : null)])).status).toBe('warn');
    expect((await run1('esms', e, [(u) => (u.includes('/GetBalance/') ? { status: 200, body: { CodeResponse: '101' } } : null)])).detail).toBe('esms: auth_failed');
    const t = env({ TURNSTILE_SECRET: 'ts' });
    const verify = (codes: string[]): Route => (u) => (u.includes('turnstile/v0/siteverify') ? { status: 200, body: { success: false, 'error-codes': codes } } : null);
    expect((await run1('turnstile', t, [verify(['invalid-input-response'])])).status).toBe('ok');
    expect((await run1('turnstile', t, [verify(['invalid-input-secret'])])).status).toBe('fail');
  });

  it('Expo push: getReceipts rỗng – token bị từ chối → lỗi; staging thiếu access token → cảnh báo', async () => {
    const receipts = (status: number): Route => (u, i) => (u === 'https://exp.host/--/api/v2/push/getReceipts' && i.body === '{"ids":[]}' ? { status, body: { data: {} } } : null);
    expect((await run1('expo_push', env(), [receipts(200)])).status).toBe('ok');
    expect((await run1('expo_push', env({ EXPO_ACCESS_TOKEN: 'bad-token' }), [receipts(401)])).status).toBe('fail');
    expect((await run1('expo_push', cleanStaging(), [receipts(200)])).status).toBe('warn');
    expect((await runProviderChecks(only('expo_push'), ctx(env({ EXPO_PUSH_MODE: 'off' }), router([]).fetch)))[0]!.status).toBe('skip');
  });

  it('Zalo ZNS: mẫu chưa duyệt → lỗi; refresh token sắp hết hạn → cảnh báo', async () => {
    const e = env({ ZALO_ZNS_OTP_TEMPLATE_ID: '123', ZALO_APP_ID: 'app', ZALO_APP_SECRET: 'sec', ZALO_ZNS_REFRESH_TOKEN: 'rt' });
    const info = (status: string): Route => (u, i) => (u.includes('/template/info/v2?template_id=123') && i.headers?.access_token === 'at-1' ? { status: 200, body: { error: 0, data: { status } } } : null);
    const zc = (days: number): Partial<InfraClients> => ({
      zaloTokenStatus: async () => ({ stored: true, accessExpiresAt: new Date('2026-11-19T00:00:00Z'), refreshExpiresAt: new Date(Date.parse('2026-11-18T03:00:00Z') + days * 86_400_000), reseeded: false }),
      zaloAccessToken: async () => 'at-1',
    });
    const run = async (status: string, days: number) => (await runProviderChecks(only('zalo_zns'), ctx(e, router([info(status)]).fetch, zc(days))))[0]!;
    expect((await run('ENABLE', 60)).status).toBe('ok');
    expect((await run('ENABLE', 5)).status).toBe('warn');
    expect((await run('PENDING_REVIEW', 60)).status).toBe('fail');
  });
});
