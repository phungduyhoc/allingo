import { describe, expect, it } from 'vitest';
import { mobilePushTokenInputSchema } from '@allingo/schemas';
import type { Env } from '../../src/config/env.js';
import { createExpoPushSender, ExpoHttpPushSender, MemoryExpoPushSender, type ExpoMessage } from '../../src/modules/growth/index.js';

const msg = (i: number): ExpoMessage => ({ to: `ExponentPushToken[device${String(i).padStart(6, '0')}]`, title: 't', body: 'b', data: { url: '/vi/toeic/plan' } });

describe('Đợt 6 – ExpoHttpPushSender', () => {
  it('chia lô ≤ 100 tin/request, gắn access token, ánh xạ ticket theo thứ tự (DeviceNotRegistered → gone)', async () => {
    const calls: Array<{ headers: Record<string, string>; n: number }> = [];
    const sender = new ExpoHttpPushSender({ url: 'https://exp.test/send', accessToken: 'tok-1', timeoutMs: 1000 }, async (_url, init) => {
      const batch = JSON.parse(init.body) as ExpoMessage[];
      calls.push({ headers: init.headers, n: batch.length });
      const data = batch.map((m) => (m.to.endsWith('000005]') ? { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } } : m.to.endsWith('000007]') ? { status: 'error', details: { error: 'MessageRateExceeded' } } : { status: 'ok', id: 'x' }));
      return { status: 200, text: async () => JSON.stringify({ data }) };
    });
    const r = await sender.send(Array.from({ length: 230 }, (_, i) => msg(i)));
    expect(calls.map((c) => c.n)).toEqual([100, 100, 30]);
    expect(calls[0]!.headers.authorization).toBe('Bearer tok-1');
    expect(r).toHaveLength(230);
    expect(r[5]).toEqual({ ok: false, gone: true, error: 'DeviceNotRegistered' });
    expect(r[7]).toEqual({ ok: false, gone: false, error: 'MessageRateExceeded' });
    expect(r.filter((x) => x.ok)).toHaveLength(228);
  });

  it('HTTP lỗi / phản hồi lạ / lỗi mạng → mọi tin thất bại tạm (không xoá token)', async () => {
    const http500 = new ExpoHttpPushSender({ url: 'u', timeoutMs: 1000 }, async () => ({ status: 500, text: async () => 'oops' }));
    expect(await http500.send([msg(1), msg(2)])).toEqual([
      { ok: false, gone: false, error: 'http_500' },
      { ok: false, gone: false, error: 'http_500' },
    ]);
    const net = new ExpoHttpPushSender({ url: 'u', timeoutMs: 1000 }, () => Promise.reject(Object.assign(new Error('x'), { name: 'TimeoutError' })));
    expect((await net.send([msg(1)]))[0]).toMatchObject({ ok: false, gone: false, error: 'TimeoutError' });
    const noAuth: Array<Record<string, string>> = [];
    await new ExpoHttpPushSender({ url: 'u', timeoutMs: 1000 }, async (_u, i) => (noAuth.push(i.headers), { status: 200, text: async () => '{"data":[{"status":"ok"}]}' })).send([msg(1)]);
    expect(noAuth[0]!.authorization).toBeUndefined();
  });

  it('chọn sender theo EXPO_PUSH_MODE: test → bộ nhớ, off → null, auto ngoài test → Expo thật', () => {
    const e = (over: Partial<Env>) => ({ EXPO_PUSH_MODE: 'auto', APP_ENV: 'test', EXPO_PUSH_URL: 'https://exp.host/--/api/v2/push/send', ...over }) as Env;
    expect(createExpoPushSender(e({}))).toBeInstanceOf(MemoryExpoPushSender);
    expect(createExpoPushSender(e({ EXPO_PUSH_MODE: 'off' }))).toBeNull();
    expect(createExpoPushSender(e({ APP_ENV: 'production' }))?.kind).toBe('expo');
  });

  it('schema token: chỉ nhận ExponentPushToken[...] / ExpoPushToken[...], nền tảng ios|android', () => {
    expect(mobilePushTokenInputSchema.safeParse({ token: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]', platform: 'ios' }).success).toBe(true);
    expect(mobilePushTokenInputSchema.safeParse({ token: 'ExpoPushToken[abcdefghijkl]', platform: 'android' }).success).toBe(true);
    expect(mobilePushTokenInputSchema.safeParse({ token: 'fcm:abc', platform: 'android' }).success).toBe(false);
    expect(mobilePushTokenInputSchema.safeParse({ token: 'ExponentPushToken[short]', platform: 'ios' }).success).toBe(false);
    expect(mobilePushTokenInputSchema.safeParse({ token: 'ExponentPushToken[xxxxxxxxxxxx]', platform: 'web' }).success).toBe(false);
  });
});
