import { HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { Redis } from 'ioredis';
import nodemailer from 'nodemailer';
import { createDb, type Db } from '@allingo/db';
import type { Env } from '../../config/env.js';
import { zaloTokenSourceFromEnv } from '../../shared/notify/messaging-clients.js';
import type { DbZaloOaTokenStore } from '../../shared/notify/zalo-oa-token.store.js';
import type { CheckFetch, InfraClients } from './types.js';

/** fetch thật cho probe (hạn giờ theo từng lời gọi) */
export const realCheckFetch: CheckFetch = async (url, init) => {
  const res = await fetch(url, { method: init.method, headers: init.headers, body: init.body, signal: AbortSignal.timeout(init.timeoutMs) });
  return { status: res.status, text: () => res.text() };
};

/**
 * Kết nối hạ tầng thật cho CLI `ops:check`. Mỗi kết nối mở khi cần và đóng ở `close()`; không ghi dữ liệu
 * (riêng Zalo: lấy access token có thể làm mới + xoay refresh token – ghi vào ops.provider_tokens như khi gửi OTP).
 */
export function createInfraClients(env: Env, timeoutMs: number): InfraClients & { close(): Promise<void> } {
  let pg: ReturnType<typeof createDb> | null = null;
  const db = (): Db => {
    pg ??= createDb({ url: env.DATABASE_URL, max: 1, applicationName: 'allingo-ops-check', idleTimeout: 5 });
    return pg.db;
  };
  let zalo: ReturnType<typeof zaloTokenSourceFromEnv> | undefined;
  const zaloSource = () => (zalo === undefined ? (zalo = zaloTokenSourceFromEnv(env, db())) : zalo);

  return {
    async postgres() {
      const sql = (pg ??= createDb({ url: env.DATABASE_URL, max: 1, applicationName: 'allingo-ops-check', idleTimeout: 5 })).sql;
      const [info] = await sql<Array<{ version: string; role: string; bypass: boolean; superuser: boolean }>>`
        SELECT current_setting('server_version') AS version, current_user AS role, r.rolbypassrls AS bypass, r.rolsuper AS superuser
        FROM pg_roles r WHERE r.rolname = current_user`;
      const ext = await sql<Array<{ extname: string }>>`SELECT extname FROM pg_extension`;
      let migrations: number | null = null;
      try {
        const [m] = await sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`;
        migrations = m?.n ?? null;
      } catch {
        migrations = null;
      }
      return { version: info?.version ?? '', role: info?.role ?? '?', bypassRls: !!info?.bypass, superuser: !!info?.superuser, extensions: ext.map((e) => e.extname), migrations };
    },
    async redis() {
      const c = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1, connectTimeout: timeoutMs, enableOfflineQueue: false });
      try {
        await c.connect();
        const pong = (await c.ping()) === 'PONG';
        const mem = await c.info('memory');
        const srv = await c.info('server');
        const policy = /maxmemory_policy:(\S+)/.exec(mem)?.[1] ?? null;
        const valkey = /valkey_version:(\S+)/.exec(srv)?.[1];
        const version = valkey ? `Valkey ${valkey}` : (/redis_version:(\S+)/.exec(srv)?.[1] ?? null);
        return { pong, maxmemoryPolicy: policy, version };
      } finally {
        c.disconnect();
      }
    },
    async s3HeadBucket(bucket) {
      const s3 = new S3Client({
        endpoint: env.S3_ENDPOINT,
        region: env.S3_REGION,
        forcePathStyle: env.S3_FORCE_PATH_STYLE,
        credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
        maxAttempts: 1,
      });
      try {
        await s3.send(new HeadBucketCommand({ Bucket: bucket }), { abortSignal: AbortSignal.timeout(timeoutMs) });
      } finally {
        s3.destroy();
      }
    },
    async smtpVerify() {
      const ses = env.EMAIL_PROVIDER === 'ses';
      const t = nodemailer.createTransport({
        host: ses ? `email-smtp.${env.SES_REGION}.amazonaws.com` : env.SMTP_HOST,
        port: ses ? 587 : env.SMTP_PORT,
        secure: !ses && env.SMTP_PORT === 465,
        auth: ses ? { user: env.SES_SMTP_USER ?? '', pass: env.SES_SMTP_PASS ?? '' } : env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS ?? '' } : undefined,
        connectionTimeout: timeoutMs,
      });
      try {
        await t.verify();
      } finally {
        t.close();
      }
    },
    async featureFlag(key) {
      const sql = (pg ??= createDb({ url: env.DATABASE_URL, max: 1, applicationName: 'allingo-ops-check', idleTimeout: 5 })).sql;
      const [row] = await sql<Array<{ enabled: boolean; rules: Record<string, unknown> | null }>>`SELECT enabled, rules FROM billing.feature_flags WHERE key = ${key} LIMIT 1`;
      return row ? { enabled: row.enabled, rules: row.rules ?? {} } : null;
    },
    async zaloTokenStatus() {
      const s = zaloSource();
      if (!s || s.kind !== 'db') return { stored: false, accessExpiresAt: null, refreshExpiresAt: null, reseeded: false };
      return (s as DbZaloOaTokenStore).status();
    },
    async zaloAccessToken() {
      const s = zaloSource();
      if (!s) throw new Error('Zalo OA chưa cấu hình token');
      return s.get();
    },
    async close() {
      await pg?.sql.end({ timeout: 2 });
    },
  };
}
