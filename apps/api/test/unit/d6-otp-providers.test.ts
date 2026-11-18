import { describe, expect, it } from 'vitest';
import type { Env } from '../../src/config/env.js';
import { buildOtpSenders, OtpService } from '../../src/modules/iam/otp/otp.service.js';
import { ConsoleOtpSender, FallbackOtpSender, MemoryOtpSender, UnconfiguredOtpSender, type OtpSendInput, type OtpSender } from '../../src/modules/iam/otp/otp-sender.js';
import type { RedisService } from '../../src/shared/cache/redis.module.js';
import { OtpDeliveryFailed } from '../../src/shared/http/errors.js';
import { EsmsClient } from '../../src/shared/notify/esms.client.js';
import type { MailerService } from '../../src/shared/notify/mailer.service.js';
import { nationalVnPhone, ProviderDeliveryError, renderTemplate, znsPhone, type ProviderFetch } from '../../src/shared/notify/provider-http.js';
import { StaticZaloOaToken, type ZaloOaTokenSource } from '../../src/shared/notify/zalo-oa-token.store.js';
import { ZaloZnsClient } from '../../src/shared/notify/zalo-zns.client.js';

/** HTTP giả: ghi lại request, trả lần lượt các phản hồi */
function fakeHttp(responses: Array<{ status: number; body: unknown }>) {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
  const http: ProviderFetch = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body });
    const r = responses.shift() ?? { status: 500, body: {} };
    return { status: r.status, text: async () => JSON.stringify(r.body) };
  };
  return { http, calls };
}

const esmsCfg = { apiUrl: 'https://esms.test/MainService.svc/json/', apiKey: 'ak-123', secretKey: 'sk-456', brandname: 'ALLINGO', smsType: '2', sandbox: true, timeoutMs: 1000 };
const input = (over: Partial<OtpSendInput> = {}): OtpSendInput => ({ channel: 'zalo', target: '+84901234567', code: '123456', ttlSeconds: 300, locale: 'vi', ...over });

describe('Đợt 6 – định dạng số điện thoại & mẫu tin', () => {
  it('E.164 → số nội địa (eSMS) và 84… (ZNS); thay {code}/{minutes}, giữ placeholder lạ', () => {
    expect(nationalVnPhone('+84901234567')).toBe('0901234567');
    expect(nationalVnPhone('+6591234567')).toBe('6591234567');
    expect(znsPhone('+84901234567')).toBe('84901234567');
    expect(znsPhone('0901234567')).toBe('84901234567');
    expect(renderTemplate('{code} het han sau {minutes} phut {x}', { code: '042137', minutes: 5 })).toBe('042137 het han sau 5 phut {x}');
  });
});

describe('Đợt 6 – EsmsClient', () => {
  it('gửi: đúng endpoint, thân JSON (số nội địa, không dấu, sandbox, RequestId) → SMSID', async () => {
    const { http, calls } = fakeHttp([{ status: 200, body: { CodeResult: '100', SMSID: 'sms-1' } }]);
    const r = await new EsmsClient(esmsCfg, http).send('+84901234567', '123456 la ma', 'req-1');
    expect(r.smsId).toBe('sms-1');
    expect(calls[0]!.url).toBe('https://esms.test/MainService.svc/json/SendMultipleMessage_V4_post_json/');
    expect(JSON.parse(calls[0]!.body!)).toMatchObject({ ApiKey: 'ak-123', SecretKey: 'sk-456', Phone: '0901234567', Brandname: 'ALLINGO', SmsType: '2', IsUnicode: '0', Sandbox: '1', RequestId: 'req-1', Content: '123456 la ma' });
  });

  it('mã lỗi eSMS → ProviderDeliveryError có mã phân loại; 5xx → upstream; thiếu khoá → not_configured', async () => {
    const run = async (status: number, body: unknown) => new EsmsClient(esmsCfg, fakeHttp([{ status, body }]).http).send('+84901234567', 'x', 'r').catch((e: unknown) => e);
    expect(((await run(200, { CodeResult: '101' })) as ProviderDeliveryError).code).toBe('auth_failed');
    expect(((await run(200, { CodeResult: '103' })) as ProviderDeliveryError).code).toBe('insufficient_balance');
    expect(((await run(200, { CodeResult: '131' })) as ProviderDeliveryError).code).toBe('rejected:131');
    expect(((await run(503, {})) as ProviderDeliveryError).code).toBe('upstream_503');
    const missing = await new EsmsClient({ ...esmsCfg, brandname: undefined }, fakeHttp([]).http).send('+84901234567', 'x', 'r').catch((e: unknown) => e);
    expect((missing as ProviderDeliveryError).code).toBe('not_configured');
  });

  it('số dư: GetBalance/{key}/{secret} → Balance', async () => {
    const { http, calls } = fakeHttp([{ status: 200, body: { CodeResponse: '100', Balance: 450000 } }]);
    expect(await new EsmsClient(esmsCfg, http).balance()).toEqual({ balance: 450000 });
    expect(calls[0]!.url).toBe('https://esms.test/MainService.svc/json/GetBalance/ak-123/sk-456');
  });
});

describe('Đợt 6 – ZaloZnsClient', () => {
  /** Nguồn token giả kiểu `db` (làm mới được): đếm số lần huỷ */
  function rotatingTokens(): ZaloOaTokenSource & { invalidations: number } {
    let n = 1;
    return {
      kind: 'db',
      invalidations: 0,
      get: async () => `tok-${n}`,
      async invalidate() {
        this.invalidations++;
        n++;
      },
    };
  }

  it('gửi mẫu: header access_token, phone 84…, template_data, tracking_id; development thêm mode', async () => {
    const { http, calls } = fakeHttp([{ status: 200, body: { error: 0, data: { msg_id: 'm-1' } } }]);
    const r = await new ZaloZnsClient({ apiUrl: 'https://zns.test/', mode: 'development', timeoutMs: 1000 }, new StaticZaloOaToken('tok-x'), http).sendTemplate('+84901234567', 'tpl-9', { otp: '123456' }, 'tr-1');
    expect(r.msgId).toBe('m-1');
    expect(calls[0]!.url).toBe('https://zns.test/message/template');
    expect(calls[0]!.headers.access_token).toBe('tok-x');
    expect(JSON.parse(calls[0]!.body!)).toEqual({ phone: '84901234567', template_id: 'tpl-9', template_data: { otp: '123456' }, tracking_id: 'tr-1', mode: 'development' });
  });

  it('token hết hạn (-124) → huỷ + làm mới một lần rồi gửi lại; token cố định thì báo token_invalid', async () => {
    const tokens = rotatingTokens();
    const { http, calls } = fakeHttp([
      { status: 200, body: { error: -124, message: 'Access token is invalid' } },
      { status: 200, body: { error: 0, data: { msg_id: 'm-2' } } },
    ]);
    const z = new ZaloZnsClient({ apiUrl: 'https://zns.test', mode: 'production', timeoutMs: 1000 }, tokens, http);
    expect((await z.sendTemplate('+84901234567', 't', { otp: '1' }, 'a')).msgId).toBe('m-2');
    expect(tokens.invalidations).toBe(1);
    expect(calls.map((c) => c.headers.access_token)).toEqual(['tok-1', 'tok-2']);
    expect(JSON.parse(calls[0]!.body!).mode).toBeUndefined();

    const fixed = new ZaloZnsClient({ apiUrl: 'https://zns.test', mode: 'production', timeoutMs: 1000 }, new StaticZaloOaToken('t'), fakeHttp([{ status: 200, body: { error: -124 } }]).http);
    expect(((await fixed.sendTemplate('+84901234567', 't', {}, 'a').catch((e: unknown) => e)) as ProviderDeliveryError).code).toBe('token_invalid');
    const rejected = new ZaloZnsClient({ apiUrl: 'https://zns.test', mode: 'production', timeoutMs: 1000 }, new StaticZaloOaToken('t'), fakeHttp([{ status: 200, body: { error: -118 } }]).http);
    expect(((await rejected.sendTemplate('+84901234567', 't', {}, 'a').catch((e: unknown) => e)) as ProviderDeliveryError).code).toBe('rejected:-118');
  });

  it('thông tin mẫu: GET template/info/v2 → trạng thái', async () => {
    const { http, calls } = fakeHttp([{ status: 200, body: { error: 0, data: { status: 'ENABLE', templateName: 'OTP Allingo' } } }]);
    expect(await new ZaloZnsClient({ apiUrl: 'https://zns.test', mode: 'production', timeoutMs: 1000 }, new StaticZaloOaToken('t'), http).templateInfo('tpl 1')).toEqual({ status: 'ENABLE', name: 'OTP Allingo' });
    expect(calls[0]!.url).toBe('https://zns.test/template/info/v2?template_id=tpl%201');
  });
});

describe('Đợt 6 – chọn sender OTP & dự phòng', () => {
  const baseEnv = {
    AUTH_SECRET: 'unit-test-secret-at-least-32-characters!!',
    OTP_SENDER: 'auto',
    OTP_TTL_SECONDS: 300,
    OTP_MAX_ATTEMPTS: 5,
    OTP_LOCK_MINUTES: 30,
    OTP_REQUEST_LIMIT: 3,
    OTP_REQUEST_WINDOW_MINUTES: 15,
    ESMS_API_URL: 'https://esms.test',
    ESMS_SMS_TYPE: '2',
    ESMS_SANDBOX: false,
    ESMS_OTP_TEMPLATE: '{code}',
    ZALO_ZNS_API_URL: 'https://zns.test',
    ZALO_OAUTH_URL: 'https://oauth.test',
    ZALO_ZNS_OTP_PARAM: 'otp',
    ZALO_ZNS_MODE: 'production',
    OTP_ZALO_FALLBACK_SMS: true,
    OTP_PROVIDER_TIMEOUT_MS: 1000,
  };
  const env = (over: Record<string, unknown>) => ({ ...baseEnv, ...over }) as unknown as Env;

  it('development thiếu cấu hình → in ra log; staging thiếu → UnconfiguredOtpSender (503); đủ eSMS → Zalo có dự phòng SMS', () => {
    const dev = buildOtpSenders(env({ APP_ENV: 'development' }), {} as MailerService, undefined);
    expect(dev.sms).toBeInstanceOf(ConsoleOtpSender);
    expect(dev.zalo).toBeInstanceOf(ConsoleOtpSender);
    const stg = buildOtpSenders(env({ APP_ENV: 'staging' }), {} as MailerService, undefined);
    expect(stg.sms).toBeInstanceOf(UnconfiguredOtpSender);
    expect(stg.zalo).toBeInstanceOf(UnconfiguredOtpSender);
    const withSms = buildOtpSenders(env({ APP_ENV: 'staging', ESMS_API_KEY: 'a', ESMS_SECRET_KEY: 'b', ESMS_BRANDNAME: 'C' }), {} as MailerService, undefined);
    expect(withSms.zalo).toBeInstanceOf(FallbackOtpSender);
    const noFallback = buildOtpSenders(env({ APP_ENV: 'staging', ESMS_API_KEY: 'a', ESMS_SECRET_KEY: 'b', ESMS_BRANDNAME: 'C', OTP_ZALO_FALLBACK_SMS: false }), {} as MailerService, undefined);
    expect(noFallback.zalo).toBeInstanceOf(UnconfiguredOtpSender);
  });

  it('Zalo lỗi → gửi qua SMS, trả kênh thực gửi; Zalo thành công thì không gọi SMS', async () => {
    const sms = new MemoryOtpSender();
    const failing: OtpSender = { send: async () => Promise.reject(new ProviderDeliveryError('zalo_zns', 'rejected:-118', 'x')) };
    expect(await new FallbackOtpSender(failing, { send: async (i) => (await sms.send(i), { channel: 'sms' as const }) }).send(input())).toEqual({ channel: 'sms' });
    expect(sms.last('+84901234567')).toMatchObject({ channel: 'sms', code: '123456' });
    const okZalo: OtpSender = { send: async () => ({ channel: 'zalo' as const }) };
    const sms2 = new MemoryOtpSender();
    expect(await new FallbackOtpSender(okZalo, sms2).send(input())).toEqual({ channel: 'zalo' });
    expect(sms2.sent).toHaveLength(0);
  });

  it('OtpService: kênh chưa cấu hình ở staging → 503 otp_delivery_failed, mã không còn hiệu lực', async () => {
    const downRedis = { isHealthy: false, safe: async () => null } as unknown as RedisService;
    const svc = new OtpService(env({ APP_ENV: 'staging' }), downRedis, {} as MailerService);
    const err = await svc.request({ phone: '0901234567', channel: 'sms' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OtpDeliveryFailed);
    expect((err as OtpDeliveryFailed).getStatus()).toBe(503);
    expect((err as OtpDeliveryFailed).getResponse()).toMatchObject({ error: { code: 'otp_delivery_failed', details: { channel: 'sms', reason: 'not_configured' } } });
    await expect(svc.verify({ phone: '0901234567', otp: '000000' })).rejects.toMatchObject({ code: 'unauthorized' });
  });
});
