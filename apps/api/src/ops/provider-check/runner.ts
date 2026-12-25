import type { Env } from '../../config/env.js';
import { CHECKOUT_FLAG, flagFallback } from '../../modules/billing/index.js';
import { evaluateStaticRules, type StaticFacts } from './static-rules.js';
import { GROUP_LABEL, isDeployed, type CheckContext, type CheckGroup, type CheckResult, type ProviderCheck } from './types.js';

export interface RunOptions {
  /** Chỉ chạy các id/nhóm này (rỗng = tất cả) */
  only?: string[];
  /** Chỉ luật cấu hình tĩnh, không gọi mạng */
  staticOnly?: boolean;
  concurrency?: number;
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([p, new Promise<T>((_, rej) => (timer = setTimeout(() => rej(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), ms)))]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function describeError(err: unknown): string {
  const e = err as { name?: string; code?: string; message?: string };
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'quá thời gian chờ';
  if (e?.code) return `không kết nối được (${e.code})`;
  return `lỗi: ${(e?.message ?? String(err)).slice(0, 120)}`;
}

const matches = (only: string[] | undefined, c: { id: string; group: CheckGroup }) => !only?.length || only.includes(c.id) || only.includes(c.group);

/**
 * v1.0 năm ra mắt (ADR-0055): bán hàng có bật không – đọc dòng `ff.billing.checkout` như FeatureFlagService (tắt nhưng có tester trong
 * `rules.user_ids` = vẫn bán cho tester → coi là bật). Chưa có dòng hoặc `--static` (không gọi mạng) → mặc định của API theo
 * APP_ENV (production: tắt). Đọc lỗi → không biết (luật áp chặt như checkout bật).
 */
export async function resolveStaticFacts(ctx: CheckContext, staticOnly = false): Promise<StaticFacts> {
  if (!isDeployed(ctx.env)) return {};
  const fallback: StaticFacts = { checkoutEnabled: flagFallback(CHECKOUT_FLAG, ctx.env.APP_ENV), checkoutSource: 'default' };
  if (staticOnly || !ctx.clients.featureFlag) return fallback;
  try {
    const row = await withTimeout(ctx.clients.featureFlag(CHECKOUT_FLAG), ctx.timeoutMs);
    if (!row) return fallback;
    const testers = Array.isArray(row.rules.user_ids) && row.rules.user_ids.length > 0;
    return { checkoutEnabled: row.enabled || testers, checkoutSource: 'db' };
  } catch {
    return { checkoutSource: 'unknown' };
  }
}

/** Chạy luật tĩnh + probe theo nhóm, song song có giới hạn; mỗi probe có hạn giờ riêng */
export async function runProviderChecks(checks: ProviderCheck[], ctx: CheckContext, opts: RunOptions = {}): Promise<CheckResult[]> {
  const facts = await resolveStaticFacts(ctx, opts.staticOnly);
  const results: CheckResult[] = evaluateStaticRules(ctx.env, facts).filter((r) => matches(opts.only, r));
  if (opts.staticOnly) return results;
  const selected = checks.filter((c) => matches(opts.only, c));
  const out: CheckResult[] = new Array<CheckResult>(selected.length);
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < selected.length; i = next++) {
      const c = selected[i]!;
      // Cổng thanh toán/hoá đơn chỉ bắt buộc khi bán hàng bật (năm ra mắt: checkout tắt → chưa cấu hình = bỏ qua)
      const waived = !!c.checkoutOnly && facts.checkoutEnabled === false;
      const required = isDeployed(ctx.env) && !waived && (c.required?.(ctx.env) ?? false);
      const base = { id: c.id, group: c.group, label: c.label, required };
      if (!c.configured(ctx.env)) {
        const detail = required ? 'bắt buộc nhưng chưa cấu hình' : waived && c.required?.(ctx.env) ? 'chưa cấu hình – checkout tắt (ADR-0055)' : 'chưa cấu hình';
        out[i] = { ...base, status: required ? 'fail' : 'skip', detail, ms: 0 };
        continue;
      }
      const started = performance.now();
      try {
        const r = await withTimeout(c.run(ctx), ctx.timeoutMs + Math.min(2000, ctx.timeoutMs));
        out[i] = { ...base, status: r.status, detail: r.detail, ms: Math.round(performance.now() - started) };
      } catch (err) {
        out[i] = { ...base, status: 'fail', detail: describeError(err), ms: Math.round(performance.now() - started) };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.concurrency ?? 4, selected.length)) }, worker));
  return [...results, ...out];
}

export interface Summary {
  ok: number;
  warn: number;
  fail: number;
  skip: number;
}

export function summarize(results: CheckResult[]): Summary {
  const s: Summary = { ok: 0, warn: 0, fail: 0, skip: 0 };
  for (const r of results) s[r.status]++;
  return s;
}

/** 0 = đạt; 1 = có lỗi (hoặc có cảnh báo khi strict) */
export function exitCode(results: CheckResult[], strict = false): number {
  const s = summarize(results);
  return s.fail > 0 || (strict && s.warn > 0) ? 1 : 0;
}

/** Che mọi giá trị env dài (secret) nếu lỡ lọt vào chi tiết – lớp bảo vệ thứ hai */
export function redact(results: CheckResult[], env: Env): CheckResult[] {
  const secrets = Object.entries(env)
    .filter(([k, v]) => typeof v === 'string' && v.length >= 8 && /(KEY|SECRET|TOKEN|PASSWORD|PASS|DSN|URL)/.test(k) && !/(_PUBLIC_URL|_API_URL|_BASE_URL|_ENDPOINT|_HOST|ORIGINS)$/.test(k))
    .map(([, v]) => v as string)
    .sort((a, b) => b.length - a.length);
  return results.map((r) => ({ ...r, detail: secrets.reduce((d, s) => d.split(s).join('***'), r.detail) }));
}

const ICON: Record<CheckResult['status'], string> = { ok: 'OK', warn: 'CẢNH BÁO', fail: 'LỖI', skip: 'BỎ QUA' };

/** Bảng văn bản cho terminal / log job */
export function renderReport(results: CheckResult[], env: Env, now: Date): string {
  const rows = results.map((r) => [GROUP_LABEL[r.group], r.label + (r.required ? ' *' : ''), ICON[r.status], r.detail + (r.ms ? ` · ${r.ms} ms` : '')]);
  const head = ['Nhóm', 'Mục', 'Kết quả', 'Chi tiết'];
  const w = [0, 1, 2].map((i) => Math.max(head[i]!.length, ...rows.map((r) => r[i]!.length)));
  const line = (cols: string[]) => cols.map((c, i) => (i < 3 ? c.padEnd(w[i]!) : c)).join('  ');
  const s = summarize(results);
  return [
    `Kiểm tra nhà cung cấp – APP_ENV=${env.APP_ENV} – ${now.toISOString()}`,
    '',
    line(head),
    line(w.map((n) => '-'.repeat(n)).concat('-'.repeat(8))),
    ...rows.map(line),
    '',
    `Tổng: ${s.ok} OK · ${s.warn} cảnh báo · ${s.fail} lỗi · ${s.skip} bỏ qua (chưa cấu hình). * = bắt buộc ở môi trường này`,
  ].join('\n');
}
