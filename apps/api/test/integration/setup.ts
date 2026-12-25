import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, ensureMonthPartitions } from '@allingo/db';
import { seedBilling, seedCatalog, seedDemo, seedDictionary, seedPrompts, seedToeic600 } from '@allingo/db/seed';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { loadEnv, resetEnvCache } from '../../src/config/env.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(here, '../../../../db/drizzle/migrations');

/** DB test riêng (allingo_test) – tạo nếu chưa có, migrate + seed core/demo (idempotent) */
export async function prepareTestDatabase(): Promise<string> {
  const base = process.env.TEST_DATABASE_URL ?? 'postgres://allingo:allingo@localhost:5432/allingo_test';
  const u = new URL(base);
  const dbName = u.pathname.slice(1);
  const adminUrl = new URL(base);
  adminUrl.pathname = '/postgres';
  const admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => undefined });
  const [exists] = await admin`select 1 from pg_database where datname = ${dbName}`;
  if (!exists) await admin.unsafe(`CREATE DATABASE "${dbName}"`);
  await admin.end();
  const sql = postgres(base, { max: 1, onnotice: () => undefined });
  await migrate(drizzle(sql), { migrationsFolder, migrationsSchema: 'drizzle', migrationsTable: '__drizzle_migrations' });
  await sql.end();
  const { db, sql: s2 } = createDb({ url: base, max: 2 });
  await ensureMonthPartitions(db, 1);
  await seedCatalog(db);
  await seedBilling(db);
  await seedPrompts(db);
  await seedDemo(db);
  // Từ điển mở (S6) – bỏ qua khi tệp dữ liệu chưa có; test S6 nhập thêm fixture riêng
  await seedDictionary(db);
  // S10: bộ TOEIC 600 theo chủ đề (dựng từ từ điển)
  await seedToeic600(db);
  await s2.end();
  return base;
}

/**
 * Đợt 3: cấp quyền cho vai trò runtime `allingo_app` (NOSUPERUSER NOBYPASSRLS – như production, CLAUDE.md §5.10) trên mọi schema
 * nghiệp vụ và trả URL kết nối bằng vai trò đó – policy RLS có hiệu lực thật (chủ bảng `allingo` bỏ qua RLS).
 */
export async function appRoleUrl(base: string): Promise<string> {
  const sql = postgres(base, { max: 1, onnotice: () => undefined });
  await sql.unsafe(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'allingo_app') THEN CREATE ROLE allingo_app LOGIN PASSWORD 'allingo_app' NOSUPERUSER NOBYPASSRLS; END IF; END $$;`);
  const schemas = 'iam, learn, billing, catalog, ai, ops';
  await sql.unsafe(`GRANT USAGE ON SCHEMA ${schemas} TO allingo_app; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${schemas} TO allingo_app; GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${schemas} TO allingo_app;`);
  await sql.end();
  const u = new URL(base);
  u.username = 'allingo_app';
  u.password = 'allingo_app';
  return u.toString();
}

/**
 * v1.2 – R1: đặt trạng thái bật/tắt một cờ trong DB test dùng chung (giữ `rules` đã có) + xoá cache cờ (process/Redis) và –
 * qua người nghe của FeatureFlagService – cache quyền khi là cờ năm ra mắt. Dùng thay PUT /admin/flags khi test không cần admin.
 */
export async function setFlag(app: NestFastifyApplication, key: string, enabled: boolean, rules?: Record<string, unknown>): Promise<void> {
  const { schema } = await import('@allingo/db');
  const { DbService } = await import('../../src/shared/db/db.module.js');
  const { FeatureFlagService } = await import('../../src/modules/billing/index.js');
  await app
    .get(DbService)
    .db.insert(schema.billingFeatureFlags)
    .values({ key, enabled, rules: rules ?? {}, updatedAt: new Date() })
    .onConflictDoUpdate({ target: schema.billingFeatureFlags.key, set: { enabled, ...(rules ? { rules } : {}), updatedAt: new Date() } });
  await app.get(FeatureFlagService).invalidate(key);
}

/**
 * Đợt 3: `appRole` – chạy API bằng vai trò `allingo_app` (RLS thật).
 * v1.2 – R1: seed core (bản 1.0) bật năm ra mắt `ff.billing.launch_access` và tắt `ff.billing.checkout`; DB test dùng chung giữa các
 * tệp → mỗi lần khởi động ĐẶT LẠI hai cờ này theo giả định của test cũ (Free bị chặn tính năng Pro, bán hàng bật) trừ khi test chỉ
 * định khác (`launchAccess: true` – test năm ra mắt r1-launch-access; `checkout: false`).
 */
export async function bootTestApp(opts: { appRole?: boolean; launchAccess?: boolean; checkout?: boolean } = {}): Promise<NestFastifyApplication> {
  const url = await prepareTestDatabase();
  process.env.DATABASE_URL = opts.appRole ? await appRoleUrl(url) : url;
  process.env.DATABASE_URL_MIGRATE = url;
  process.env.APP_ENV = 'test';
  process.env.LOG_LEVEL = 'error';
  process.env.AI_PROVIDER = 'mock';
  process.env.AUTH_SECRET = process.env.AUTH_SECRET ?? 'test-secret-at-least-32-characters-long-ok';
  process.env.REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
  // S11: đệm thời gian chống enumerate tắt trong test chung (test riêng bật lại) – tránh +400 ms mỗi lần đăng nhập
  process.env.AUTH_MIN_RESPONSE_MS = process.env.AUTH_MIN_RESPONSE_MS ?? '0';
  // S11: token bucket theo người dùng nới rộng trong test chung (test S11 đặt lại = 1) – test cũ tạo nhiều đơn/nộp bài liên tiếp
  process.env.RATE_LIMIT_BUCKET_MULTIPLIER = process.env.RATE_LIMIT_BUCKET_MULTIPLIER ?? '1000';
  // S12: MFA admin tắt trong test chung (test cũ đổi APP_ENV=staging tạm thời) – s12-admin-ops bật lại = 'true'
  process.env.ADMIN_MFA_REQUIRED = process.env.ADMIN_MFA_REQUIRED ?? 'false';
  resetEnvCache();
  const env = loadEnv();
  const { createApp } = await import('../../src/bootstrap.js');
  const app = await createApp(env);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  await setFlag(app, 'ff.billing.launch_access', opts.launchAccess ?? false);
  await setFlag(app, 'ff.billing.checkout', opts.checkout ?? true);
  return app;
}

/** Tiện ích gọi API bằng inject + cookie jar đơn giản */
export function client(app: NestFastifyApplication) {
  const fastify = app.getHttpAdapter().getInstance();
  let cookies: Record<string, string> = {};
  const call = async (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fastify.inject({ method, url: `/v1${url}`, payload: body === undefined ? undefined : (body as Record<string, unknown>), headers: { 'content-type': 'application/json', ...headers }, cookies });
    for (const c of res.cookies as Array<{ name: string; value: string }>) cookies[c.name] = c.value;
    let json: unknown = null;
    try {
      json = res.json();
    } catch {
      json = res.body;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- body kiểm tra động trong test
    return { status: res.statusCode, body: json as any, headers: res.headers, raw: res.body };
  };
  return { call, reset: () => (cookies = {}), cookies: () => cookies };
}
