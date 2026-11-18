/**
 * Đợt 6 (T2) – `pnpm ops:check` / `node dist/provider-check.js`: kiểm cấu hình + kết nối nhà cung cấp.
 *   --only=<id|nhóm>[,…]   chỉ chạy các mục/nhóm này (vd --only=payments,esms)
 *   --static               chỉ luật cấu hình, không gọi mạng
 *   --json                 in JSON (job CD đọc)
 *   --strict               cảnh báo cũng trả mã thoát 1
 *   --timeout=<ms>         hạn giờ mỗi lời gọi (mặc định 10000)
 * Không in giá trị secret. Xem docs/runbooks/credentials.md.
 */
import { loadEnv } from './config/env.js';
import { createInfraClients, exitCode, PROVIDER_CHECKS, realCheckFetch, redact, renderReport, runProviderChecks, summarize } from './ops/provider-check/index.js';

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  return hit.includes('=') ? hit.slice(hit.indexOf('=') + 1) : 'true';
}

async function main(): Promise<void> {
  const env = loadEnv();
  const timeoutMs = Number(arg('timeout') ?? 10_000);
  const clients = createInfraClients(env, timeoutMs);
  const now = new Date();
  try {
    const only = arg('only')
      ?.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const results = redact(await runProviderChecks(PROVIDER_CHECKS, { env, fetch: realCheckFetch, clients, timeoutMs, now: () => new Date() }, { only, staticOnly: arg('static') === 'true' }), env);
    if (arg('json') === 'true') process.stdout.write(`${JSON.stringify({ app_env: env.APP_ENV, checked_at: now.toISOString(), summary: summarize(results), results }, null, 2)}\n`);
    else process.stdout.write(`${renderReport(results, env, now)}\n`);
    process.exitCode = exitCode(results, arg('strict') === 'true');
  } finally {
    await clients.close();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`ops:check lỗi: ${(err as Error).message}\n`);
  process.exitCode = 2;
});
