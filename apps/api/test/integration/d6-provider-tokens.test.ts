import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb, schema } from '@allingo/db';
import { envSchema } from '../../src/config/env.js';
import { createInfraClients, PROVIDER_CHECKS, realCheckFetch, runProviderChecks } from '../../src/ops/provider-check/index.js';
import { SecretBox } from '../../src/shared/crypto/secret-box.js';
import { ProviderDeliveryError, type ProviderFetch } from '../../src/shared/notify/provider-http.js';
import { DbZaloOaTokenStore } from '../../src/shared/notify/zalo-oa-token.store.js';
import { prepareTestDatabase } from './setup.js';

const { opsProviderTokens } = schema;
/** Bộ đếm toàn cục – mỗi lần Zalo giả cấp token là một token mới (at-N / rt-N) */
let seq = 0;

/**
 * Đợt 6 – token Zalo OA (refresh token dùng một lần) trên PostgreSQL thật: lần đầu dùng refresh token của env, các lần sau
 * dùng token đã xoay trong DB; nhiều replica làm mới cùng lúc chỉ gọi Zalo một lần (advisory lock); vận hành đổi token env
 * → dùng token mới; Zalo báo token sai → huỷ đúng token đã dùng. Kèm probe hạ tầng thật của `ops:check` (Postgres, Redis).
 */
describe('Đợt 6 – ops.provider_tokens + ops:check hạ tầng (integration)', () => {
  let url: string;
  let conn: ReturnType<typeof createDb>;
  const box = new SecretBox('d6-integration-key');
  let clock = Date.parse('2026-11-18T03:00:00Z');

  /** OAuth Zalo giả: mỗi refresh token chỉ dùng được một lần, trả token mới đánh số tăng dần */
  function fakeZalo(opts: { delayMs?: number } = {}) {
    const used = new Set<string>();
    const calls: string[] = [];
    const http: ProviderFetch = async (_url, init) => {
      const p = new URLSearchParams(init.body ?? '');
      const rt = p.get('refresh_token') ?? '';
      calls.push(rt);
      if (init.headers.secret_key !== 'app-secret' || p.get('app_id') !== 'app-1' || p.get('grant_type') !== 'refresh_token') return { status: 200, text: async () => JSON.stringify({ error: -14002, error_name: 'invalid app' }) };
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      if (used.has(rt) || rt.startsWith('revoked')) return { status: 200, text: async () => JSON.stringify({ error: -14014, error_name: 'Invalid refresh token' }) };
      used.add(rt);
      const n = ++seq;
      return { status: 200, text: async () => JSON.stringify({ access_token: `at-${n}`, refresh_token: `rt-${n}`, expires_in: '90000' }) };
    };
    return { http, calls };
  }

  const store = (http: ProviderFetch, bootstrap: string | undefined = 'rt-boot') =>
    new DbZaloOaTokenStore(conn.db, box, { appId: 'app-1', appSecret: 'app-secret', oauthUrl: 'https://oauth.test/v4/oa/access_token', bootstrapRefreshToken: bootstrap, timeoutMs: 2000 }, http, () => clock);
  const row = async () => (await conn.db.select().from(opsProviderTokens).where(eq(opsProviderTokens.provider, 'zalo_oa')))[0];

  beforeAll(async () => {
    url = await prepareTestDatabase();
    conn = createDb({ url, max: 4 });
    await conn.db.delete(opsProviderTokens);
  });
  afterAll(async () => {
    await conn.sql.end({ timeout: 2 });
  });

  it('lần đầu: dùng refresh token env, lưu mã hoá (không có bản rõ), các instance sau dùng lại không gọi Zalo', async () => {
    const z = fakeZalo();
    expect(await store(z.http).get()).toBe('at-1');
    expect(z.calls).toEqual(['rt-boot']);
    const r = (await row())!;
    expect(r.secretEnc).toMatch(/^v1\./);
    expect(r.secretEnc).not.toContain('at-1');
    expect(r.secretEnc).not.toContain('rt-1');
    expect(r.bootstrapHash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.accessExpiresAt.getTime()).toBe(clock + 90_000_000);
    expect(r.refreshExpiresAt!.getTime()).toBe(clock + 90 * 86_400_000);
    expect(await store(z.http).get()).toBe('at-1');
    expect(z.calls).toHaveLength(1);
  });

  it('access token sắp hết hạn → làm mới bằng refresh token đã xoay trong DB (không dùng lại token env)', async () => {
    const z = fakeZalo();
    clock += 89_800_000; // còn < 5 phút
    expect(await store(z.http).get()).toBe('at-2');
    expect(z.calls).toEqual(['rt-1']);
    expect(JSON.parse(box.decryptText((await row())!.secretEnc))).toEqual({ access_token: 'at-2', refresh_token: 'rt-2' });
  });

  it('3 replica làm mới cùng lúc → chỉ một lời gọi Zalo, cả ba nhận cùng token', async () => {
    const z = fakeZalo({ delayMs: 150 });
    clock += 89_800_000;
    const tokens = await Promise.all([store(z.http).refresh(), store(z.http).refresh(), store(z.http).refresh()]);
    expect(z.calls).toHaveLength(1);
    expect(new Set(tokens).size).toBe(1);
  });

  it('vận hành đặt refresh token mới vào env → dùng token đó thay token đã xoay', async () => {
    const z = fakeZalo();
    const s = store(z.http, 'rt-reseed');
    expect((await s.status()).reseeded).toBe(true);
    expect(await s.get()).toBe('at-4');
    expect(z.calls).toEqual(['rt-reseed']);
    expect((await store(z.http, 'rt-reseed').status()).reseeded).toBe(false);
  });

  it('Zalo báo token sai → invalidate() buộc làm mới; replica khác đã làm mới thì không huỷ token mới', async () => {
    const z = fakeZalo();
    const a = store(z.http, 'rt-reseed');
    const b = store(z.http, 'rt-reseed');
    const before = await a.get();
    await a.invalidate();
    expect((await row())!.accessExpiresAt.getTime()).toBe(0);
    const fresh = await b.get();
    expect(fresh).not.toBe(before);
    expect(z.calls).toHaveLength(1);
    // a đã bỏ cache sau lần huỷ → huỷ lần nữa không đụng token mới của b
    await a.invalidate();
    expect((await row())!.accessExpiresAt.getTime()).toBeGreaterThan(clock);
  });

  it('refresh token bị thu hồi → ProviderDeliveryError refresh_failed, DB giữ nguyên', async () => {
    const z = fakeZalo();
    const s = store(z.http, 'revoked-token');
    const prev = (await row())!.secretEnc;
    const err = await s.get().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderDeliveryError);
    expect((err as ProviderDeliveryError).code).toBe('refresh_failed:-14014');
    expect((await row())!.secretEnc).toBe(prev);
  });

  it('ops:check với Postgres/Redis thật: extension đủ, vai trò test bỏ qua RLS → cảnh báo ở môi trường test; Redis PONG', async () => {
    const env = envSchema.parse({ DATABASE_URL: url, AUTH_SECRET: 'test-secret-at-least-32-characters-long-ok', APP_ENV: 'test', REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379' });
    const clients = createInfraClients(env, 3000);
    try {
      const pg = await clients.postgres();
      expect(pg.extensions).toEqual(expect.arrayContaining(['vector', 'citext', 'pg_trgm']));
      expect(Number(/(\d+)/.exec(pg.version)![1])).toBeGreaterThanOrEqual(16);
      expect(pg.migrations).toBeGreaterThan(0);
      const results = await runProviderChecks(PROVIDER_CHECKS, { env, fetch: realCheckFetch, clients, timeoutMs: 3000, now: () => new Date() }, { only: ['postgres', 'redis'] });
      const by = Object.fromEntries(results.map((r) => [r.id, r]));
      expect(by.postgres!.status).toBe(pg.bypassRls || pg.superuser ? 'warn' : 'ok');
      expect(by.redis!.status).not.toBe('fail');
      expect(by.redis!.detail).toContain('maxmemory-policy');
    } finally {
      await clients.close();
    }
  });
});
