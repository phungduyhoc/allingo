import { randomUUID } from 'node:crypto';
import { decodeJwt, importPKCS8, SignJWT } from 'jose';
import webpush from 'web-push';
import type { Env } from '../../config/env.js';
import { EInvoiceError, encodeMerchantRef, MisaMeInvoiceProvider, MomoProvider, VnpayProvider, ZalopayProvider, type PaymentProvider } from '../../modules/billing/index.js';
import { esmsFromEnv, zaloZnsConfigured, zaloZnsFromEnv } from '../../shared/notify/messaging-clients.js';
import { ProviderDeliveryError } from '../../shared/notify/provider-http.js';
import { parseDsn } from '../../shared/telemetry/error-reporter.js';
import { fail, isDeployed, json, ok, str, warn, type CheckContext, type ProbeOutcome, type ProviderCheck } from './types.js';

/** Mã giả cho các probe "đổi code" – nhà cung cấp trả invalid_grant nếu client hợp lệ */
const PROBE_CODE = 'allingo-provider-check';

const hasAll = (...v: Array<string | undefined>) => v.every((x) => !!x);
const trimSlash = (u: string) => u.replace(/\/+$/, '');
const fmtVnd = (n: number) => `${Math.round(n).toLocaleString('vi-VN')}đ`;

function providerErr(err: unknown): string {
  if (err instanceof ProviderDeliveryError) return `${err.provider}: ${err.code}`;
  if (err instanceof EInvoiceError) return `mã ${err.providerCode}`;
  const e = err as { name?: string; providerCode?: string; code?: string };
  if (e?.providerCode) return `mã ${e.providerCode}`;
  return e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'quá thời gian chờ' : `không kết nối được (${e?.code ?? e?.name ?? 'lỗi'})`;
}

/** Danh sách model có/không có trong danh mục nhà cung cấp (khớp đúng id hoặc id có hậu tố ngày phát hành) */
function modelCoverage(available: string[], needed: string[]): { missing: string[] } {
  const missing = needed.filter((m) => !available.some((id) => id === m || id.startsWith(`${m}-`) || id.startsWith(`${m}@`)));
  return { missing };
}

// ------------------------------------------------------------------------------------------------ hạ tầng
const postgres: ProviderCheck = {
  id: 'postgres',
  group: 'infra',
  label: 'PostgreSQL',
  configured: (e) => !!e.DATABASE_URL,
  required: () => true,
  async run(ctx) {
    const r = await ctx.clients.postgres();
    const major = Number(/(\d+)/.exec(r.version)?.[1] ?? 0);
    const missing = ['vector', 'citext', 'pg_trgm'].filter((x) => !r.extensions.includes(x));
    if (major < 16) return fail(`PostgreSQL ${major} < 16`);
    if (missing.length) return fail(`thiếu extension ${missing.join(', ')}`);
    const parts = [`PostgreSQL ${major}`, `vai trò ${r.role}`, ...(r.migrations !== null ? [`${r.migrations} migration đã chạy`] : [])];
    if (r.bypassRls || r.superuser) {
      const msg = `vai trò ${r.role} bỏ qua RLS (superuser/BYPASSRLS) – API phải chạy bằng allingo_app (job dbtools)`;
      return isDeployed(ctx.env) ? fail(msg) : warn(`${parts.join(' · ')} · ${msg}`);
    }
    return ok(parts.join(' · '));
  },
};

const redis: ProviderCheck = {
  id: 'redis',
  group: 'infra',
  label: 'Redis/Valkey',
  configured: (e) => !!e.REDIS_URL,
  required: () => true,
  async run(ctx) {
    const r = await ctx.clients.redis();
    if (!r.pong) return fail('PING không trả PONG');
    const base = `${r.version?.startsWith('Valkey') ? r.version : `Redis ${r.version ?? '?'}`} · maxmemory-policy ${r.maxmemoryPolicy ?? 'không đọc được'}`;
    if (r.maxmemoryPolicy && r.maxmemoryPolicy !== 'noeviction') {
      const msg = `${base} – BullMQ cần noeviction (job có thể bị xoá khi đầy bộ nhớ)`;
      return isDeployed(ctx.env) ? fail(msg) : warn(msg);
    }
    return ok(base);
  },
};

const storage: ProviderCheck = {
  id: 'storage',
  group: 'infra',
  label: 'Lưu trữ S3/R2',
  configured: (e) => e.STORAGE_DRIVER !== 'fs' && !(e.APP_ENV === 'test' && !e.STORAGE_DRIVER),
  required: isDeployed,
  async run(ctx) {
    const buckets = [ctx.env.S3_BUCKET_MEDIA, ctx.env.S3_BUCKET_RECORDINGS, ctx.env.S3_BUCKET_INVOICES];
    const bad: string[] = [];
    for (const b of buckets) {
      try {
        await ctx.clients.s3HeadBucket(b);
      } catch (err) {
        const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
        bad.push(`${b} (${status ?? (err as Error).name})`);
      }
    }
    let host = ctx.env.S3_ENDPOINT;
    try {
      host = new URL(ctx.env.S3_ENDPOINT).host;
    } catch {
      /* giữ nguyên */
    }
    return bad.length ? fail(`không truy cập được bucket: ${bad.join(', ')}`) : ok(`${host} · ${buckets.length} bucket truy cập được`);
  },
};

const meilisearch: ProviderCheck = {
  id: 'meilisearch',
  group: 'infra',
  label: 'Meilisearch',
  configured: (e) => e.SEARCH_PROVIDER !== 'pg',
  required: (e) => e.SEARCH_PROVIDER === 'meili',
  async run(ctx) {
    const base = trimSlash(ctx.env.MEILISEARCH_HOST);
    const auth: Record<string, string> = ctx.env.MEILISEARCH_API_KEY ? { authorization: `Bearer ${ctx.env.MEILISEARCH_API_KEY}` } : {};
    // auto: Meilisearch lỗi thì API rơi về PostgreSQL → chỉ cảnh báo
    const soft = (d: string) => (ctx.env.SEARCH_PROVIDER === 'meili' ? fail(d) : warn(`${d} – tìm kiếm rơi về PostgreSQL`));
    const h = await ctx.fetch(`${base}/health`, { method: 'GET', timeoutMs: ctx.timeoutMs });
    if (h.status !== 200) return soft(`/health HTTP ${h.status}`);
    const v = await ctx.fetch(`${base}/version`, { method: 'GET', headers: auth, timeoutMs: ctx.timeoutMs });
    if (v.status === 401 || v.status === 403) return soft('khoá MEILISEARCH_API_KEY bị từ chối');
    if (v.status !== 200) return soft(`/version HTTP ${v.status}`);
    const ver = str((await json(v)).pkgVersion) || '?';
    const ix = await ctx.fetch(`${base}/indexes?limit=200`, { method: 'GET', headers: auth, timeoutMs: ctx.timeoutMs });
    const results = (await json(ix)).results;
    const ours = Array.isArray(results) ? results.filter((r) => String((r as { uid?: string }).uid ?? '').startsWith(ctx.env.SEARCH_INDEX_PREFIX)).length : 0;
    return ours ? ok(`Meilisearch ${ver} · ${ours} index ${ctx.env.SEARCH_INDEX_PREFIX}*`) : warn(`Meilisearch ${ver} · chưa có index ${ctx.env.SEARCH_INDEX_PREFIX}* – chạy pnpm --filter @allingo/api search:reindex`);
  },
};

// ------------------------------------------------------------------------------------------------ đăng nhập
const googleOauth: ProviderCheck = {
  id: 'google_oauth',
  group: 'auth',
  label: 'Google (đăng nhập, Calendar)',
  configured: (e) => !!e.GOOGLE_CLIENT_ID,
  async run(ctx) {
    const e = ctx.env;
    const certs = await ctx.fetch('https://www.googleapis.com/oauth2/v3/certs', { method: 'GET', timeoutMs: ctx.timeoutMs });
    if (certs.status !== 200) return fail(`JWKS Google HTTP ${certs.status} – không xác minh được id_token`);
    const notes: string[] = [];
    if (!e.GOOGLE_CLIENT_ID!.endsWith('.apps.googleusercontent.com')) notes.push('client id không có đuôi .apps.googleusercontent.com');
    if (!e.GOOGLE_CLIENT_SECRET) {
      const d = ['JWKS OK · chỉ đăng nhập id_token (không có client secret → Google Calendar tắt)', ...notes].join(' · ');
      return notes.length ? warn(d) : ok(d);
    }
    const redirect = e.GOOGLE_CALENDAR_REDIRECT_URI || `${trimSlash(e.WEB_PUBLIC_URL)}/api/integrations/google-calendar/callback`;
    if (isDeployed(e) && !redirect.startsWith('https://')) notes.push('URI chuyển hướng Calendar không phải HTTPS');
    const res = await ctx.fetch(e.GOOGLE_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code: PROBE_CODE, client_id: e.GOOGLE_CLIENT_ID!, client_secret: e.GOOGLE_CLIENT_SECRET, redirect_uri: redirect, grant_type: 'authorization_code' }).toString(),
      timeoutMs: ctx.timeoutMs,
    });
    const err = str((await json(res)).error);
    if (err === 'invalid_client' || err === 'unauthorized_client') return fail('Google từ chối client id/secret');
    if (err === 'redirect_uri_mismatch') return warn(`client hợp lệ · URI chuyển hướng Calendar chưa đăng ký: ${redirect}`);
    if (err !== 'invalid_grant') return warn(`phản hồi đổi code không như mong đợi (HTTP ${res.status}${err ? `, ${err}` : ''})`);
    const d = ['client id/secret hợp lệ · Calendar bật', ...notes].join(' · ');
    return notes.length ? warn(d) : ok(d);
  },
};

async function appleClientSecret(e: Env, now: Date): Promise<{ secret: string; note: string } | null> {
  if (e.APPLE_CLIENT_SECRET) {
    // nosemgrep: semgrep.allingo-jwt-decode-without-verify – JWT do chính ta cấu hình trong env, chỉ đọc `exp` để báo sắp hết hạn; không dùng phân quyền
    const exp = decodeJwt(e.APPLE_CLIENT_SECRET).exp;
    const days = exp ? Math.floor((exp * 1000 - now.getTime()) / 86_400_000) : null;
    if (days !== null && days < 0) throw new Error('APPLE_CLIENT_SECRET đã hết hạn');
    return { secret: e.APPLE_CLIENT_SECRET, note: days !== null && days < 30 ? `client secret còn ${days} ngày` : '' };
  }
  if (!hasAll(e.APPLE_TEAM_ID, e.APPLE_KEY_ID, e.APPLE_PRIVATE_KEY)) return null;
  const key = await importPKCS8(e.APPLE_PRIVATE_KEY!.replace(/\\n/g, '\n'), 'ES256');
  const iat = Math.floor(now.getTime() / 1000);
  const secret = await new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: e.APPLE_KEY_ID! })
    .setIssuer(e.APPLE_TEAM_ID!)
    .setSubject(e.APPLE_CLIENT_ID!)
    .setAudience('https://appleid.apple.com')
    .setIssuedAt(iat)
    .setExpirationTime(iat + 300)
    .sign(key);
  return { secret, note: '' };
}

const appleSignin: ProviderCheck = {
  id: 'apple_signin',
  group: 'auth',
  label: 'Sign in with Apple',
  configured: (e) => !!e.APPLE_CLIENT_ID,
  async run(ctx) {
    const keys = await ctx.fetch('https://appleid.apple.com/auth/keys', { method: 'GET', timeoutMs: ctx.timeoutMs });
    if (keys.status !== 200) return fail(`JWKS Apple HTTP ${keys.status}`);
    let cs: { secret: string; note: string } | null;
    try {
      cs = await appleClientSecret(ctx.env, ctx.now());
    } catch (err) {
      return fail(`không tạo được client secret: ${(err as Error).message.slice(0, 80)}`);
    }
    if (!cs) return ok('JWKS OK · chỉ xác minh id_token (chưa có khoá p8 → không đổi code)');
    const res = await ctx.fetch('https://appleid.apple.com/auth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: ctx.env.APPLE_CLIENT_ID!, client_secret: cs.secret, code: PROBE_CODE, grant_type: 'authorization_code' }).toString(),
      timeoutMs: ctx.timeoutMs,
    });
    const err = str((await json(res)).error);
    if (err === 'invalid_client') return fail('Apple từ chối client (Service ID / Team ID / Key ID / khoá p8)');
    if (err !== 'invalid_grant') return warn(`phản hồi đổi code không như mong đợi (HTTP ${res.status}${err ? `, ${err}` : ''})`);
    return cs.note ? warn(`client hợp lệ · ${cs.note}`) : ok('client hợp lệ (JWKS + đổi code thử)');
  },
};

const facebookLogin: ProviderCheck = {
  id: 'facebook_login',
  group: 'auth',
  label: 'Facebook Login',
  configured: (e) => hasAll(e.FACEBOOK_CLIENT_ID, e.FACEBOOK_CLIENT_SECRET),
  async run(ctx) {
    const res = await ctx.fetch('https://graph.facebook.com/oauth/access_token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: ctx.env.FACEBOOK_CLIENT_ID!, client_secret: ctx.env.FACEBOOK_CLIENT_SECRET!, grant_type: 'client_credentials' }).toString(),
      timeoutMs: ctx.timeoutMs,
    });
    const r = await json(res);
    if (res.status === 200 && typeof r.access_token === 'string') return ok('app id/secret hợp lệ (app access token)');
    const code = (r.error as { code?: number } | undefined)?.code;
    return fail(`Facebook từ chối app id/secret (HTTP ${res.status}${code ? `, mã ${code}` : ''})`);
  },
};

const turnstile: ProviderCheck = {
  id: 'turnstile',
  group: 'auth',
  label: 'Cloudflare Turnstile',
  configured: (e) => !!e.TURNSTILE_SECRET,
  async run(ctx) {
    const res = await ctx.fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: ctx.env.TURNSTILE_SECRET!, response: PROBE_CODE }).toString(),
      timeoutMs: ctx.timeoutMs,
    });
    const codes = ((await json(res))['error-codes'] as string[] | undefined) ?? [];
    if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) return fail('secret key bị từ chối');
    if (codes.includes('invalid-input-response')) return ok('secret key hợp lệ');
    return warn(`phản hồi không như mong đợi (HTTP ${res.status}${codes.length ? `, ${codes.join(',')}` : ''})`);
  },
};

// ------------------------------------------------------------------------------------------------ gửi tin
function emailKind(e: Env): 'smtp' | 'resend' | 'ses' | 'memory' {
  if (e.EMAIL_PROVIDER === 'auto') return e.APP_ENV === 'test' || e.OTP_SENDER === 'memory' ? 'memory' : 'smtp';
  return e.EMAIL_PROVIDER;
}

const email: ProviderCheck = {
  id: 'email',
  group: 'messaging',
  label: 'Email',
  configured: (e) => emailKind(e) !== 'memory',
  required: isDeployed,
  async run(ctx) {
    const kind = emailKind(ctx.env);
    if (kind === 'resend') {
      if (!ctx.env.RESEND_API_KEY) return fail('thiếu RESEND_API_KEY');
      const res = await ctx.fetch(`${trimSlash(ctx.env.RESEND_API_URL)}/domains`, { method: 'GET', headers: { authorization: `Bearer ${ctx.env.RESEND_API_KEY}` }, timeoutMs: ctx.timeoutMs });
      if (res.status === 401 || res.status === 403) return fail('Resend từ chối API key');
      if (res.status !== 200) return fail(`Resend HTTP ${res.status}`);
      const domain = /@([^>\s]+)>?\s*$/.exec(ctx.env.SMTP_FROM)?.[1]?.toLowerCase();
      const list = ((await json(res)).data as Array<{ name?: string; status?: string }> | undefined) ?? [];
      const d = list.find((x) => x.name?.toLowerCase() === domain);
      if (!d) return warn(`API key hợp lệ · chưa thêm tên miền gửi ${domain ?? '?'}`);
      return d.status === 'verified' ? ok(`Resend · tên miền ${domain} đã xác minh`) : warn(`Resend · tên miền ${domain} trạng thái ${d.status ?? '?'}`);
    }
    await ctx.clients.smtpVerify();
    const host = kind === 'ses' ? `email-smtp.${ctx.env.SES_REGION}.amazonaws.com` : ctx.env.SMTP_HOST;
    return ok(`${kind.toUpperCase()} ${host} · kết nối + xác thực OK (không gửi thư)`);
  },
};

const esms: ProviderCheck = {
  id: 'esms',
  group: 'messaging',
  label: 'SMS eSMS (OTP)',
  configured: (e) => hasAll(e.ESMS_API_KEY, e.ESMS_SECRET_KEY, e.ESMS_BRANDNAME),
  async run(ctx) {
    try {
      const { balance } = await esmsFromEnv(ctx.env, ctx.fetch).balance();
      const d = `khoá hợp lệ · số dư ${fmtVnd(balance)}${ctx.env.ESMS_SANDBOX ? ' · SANDBOX (không gửi tới máy)' : ''} · brandname chỉ kiểm khi gửi thật`;
      if (ctx.env.ESMS_SANDBOX && ctx.env.APP_ENV === 'production') return fail(`${d} – tắt ESMS_SANDBOX ở production`);
      return balance < 200_000 ? warn(`${d} – số dư thấp`) : ok(d);
    } catch (err) {
      return fail(providerErr(err));
    }
  },
};

const zaloZns: ProviderCheck = {
  id: 'zalo_zns',
  group: 'messaging',
  label: 'Zalo ZNS (OTP)',
  configured: zaloZnsConfigured,
  async run(ctx) {
    const e = ctx.env;
    const notes: string[] = [];
    if (ctx.clients.zaloTokenStatus && e.ZALO_APP_ID) {
      const st = await ctx.clients.zaloTokenStatus();
      if (!st.stored && !e.ZALO_ZNS_REFRESH_TOKEN) return fail('chưa có refresh token (ZALO_ZNS_REFRESH_TOKEN) và DB chưa lưu token');
      if (st.refreshExpiresAt) {
        const days = Math.floor((st.refreshExpiresAt.getTime() - ctx.now().getTime()) / 86_400_000);
        if (days < 14) notes.push(`refresh token còn ${days} ngày – cấp lại trước khi hết`);
      }
      if (st.reseeded) notes.push('env có refresh token mới – sẽ dùng thay token đã xoay');
    } else if (e.ZALO_ZNS_ACCESS_TOKEN) {
      notes.push('token cố định (không tự làm mới – chỉ để thử)');
    }
    if (e.ZALO_ZNS_MODE === 'development') notes.push('ZALO_ZNS_MODE=development – chỉ gửi tới quản trị viên OA');
    try {
      const token = ctx.clients.zaloAccessToken ? await ctx.clients.zaloAccessToken() : (e.ZALO_ZNS_ACCESS_TOKEN ?? '');
      const client = zaloZnsFromEnv(e, { kind: 'static', get: async () => token, invalidate: async () => undefined }, ctx.fetch);
      const t = await client.templateInfo(e.ZALO_ZNS_OTP_TEMPLATE_ID!);
      const d = [`mẫu OTP ${t.status}`, ...notes].join(' · ');
      if (t.status !== 'ENABLE') return fail(`${d} – mẫu chưa được duyệt/đang khoá`);
      if (e.ZALO_ZNS_MODE === 'development' && e.APP_ENV === 'production') return fail(d);
      return notes.length ? warn(d) : ok(d);
    } catch (err) {
      return fail([providerErr(err), ...notes].join(' · '));
    }
  },
};

const webPush: ProviderCheck = {
  id: 'web_push',
  group: 'messaging',
  label: 'Web Push (VAPID)',
  configured: (e) => hasAll(e.VAPID_PUBLIC_KEY, e.VAPID_PRIVATE_KEY),
  async run(ctx) {
    try {
      webpush.setVapidDetails(ctx.env.VAPID_SUBJECT, ctx.env.VAPID_PUBLIC_KEY!, ctx.env.VAPID_PRIVATE_KEY!);
    } catch (err) {
      return fail(`khoá VAPID không hợp lệ: ${(err as Error).message.slice(0, 80)}`);
    }
    return ok('cặp khoá VAPID hợp lệ (kiểm cục bộ)');
  },
};

const expoPush: ProviderCheck = {
  id: 'expo_push',
  group: 'messaging',
  label: 'Expo push (app mobile)',
  configured: (e) => e.EXPO_PUSH_MODE === 'expo' || (e.EXPO_PUSH_MODE === 'auto' && e.APP_ENV !== 'test'),
  async run(ctx) {
    // getReceipts với danh sách rỗng: kiểm kết nối + access token, không gửi tin
    const headers: Record<string, string> = { accept: 'application/json', 'content-type': 'application/json' };
    if (ctx.env.EXPO_ACCESS_TOKEN) headers.authorization = `Bearer ${ctx.env.EXPO_ACCESS_TOKEN}`;
    const res = await ctx.fetch(ctx.env.EXPO_PUSH_URL.replace(/\/send$/, '/getReceipts'), { method: 'POST', headers, body: JSON.stringify({ ids: [] }), timeoutMs: ctx.timeoutMs });
    if (res.status === 401 || res.status === 403) return fail('EXPO_ACCESS_TOKEN bị từ chối');
    if (res.status !== 200) return fail(`HTTP ${res.status}`);
    if (!ctx.env.EXPO_ACCESS_TOKEN) return isDeployed(ctx.env) ? warn('kết nối OK · chưa có EXPO_ACCESS_TOKEN – nên bật Enhanced push security') : ok('kết nối OK (không access token)');
    return ok('kết nối OK · access token hợp lệ');
  },
};

// ------------------------------------------------------------------------------------------------ AI
async function listModels(ctx: CheckContext, url: string, headers: Record<string, string>, pick: (r: Record<string, unknown>) => string[]): Promise<{ status: number; ids: string[] }> {
  const res = await ctx.fetch(url, { method: 'GET', headers, timeoutMs: ctx.timeoutMs });
  if (res.status !== 200) return { status: res.status, ids: [] };
  return { status: 200, ids: pick(await json(res)) };
}

function modelsOutcome(provider: string, r: { status: number; ids: string[] }, needed: string[]): ProbeOutcome {
  if (r.status === 400 || r.status === 401 || r.status === 403) return fail(`${provider} từ chối khoá (HTTP ${r.status})`);
  if (r.status !== 200) return fail(`${provider} HTTP ${r.status}`);
  const { missing } = modelCoverage(r.ids, needed);
  return missing.length ? warn(`khoá hợp lệ · ${r.ids.length} model · chưa thấy: ${missing.join(', ')}`) : ok(`khoá hợp lệ · có ${needed.join(', ')}`);
}

const gemini: ProviderCheck = {
  id: 'gemini',
  group: 'ai',
  label: 'Google Gemini',
  configured: (e) => !!e.GOOGLE_GENERATIVE_AI_API_KEY,
  async run(ctx) {
    const e = ctx.env;
    const r = await listModels(ctx, 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { 'x-goog-api-key': e.GOOGLE_GENERATIVE_AI_API_KEY! }, (j) =>
      ((j.models as Array<{ name?: string }> | undefined) ?? []).map((m) => String(m.name ?? '').replace(/^models\//, '')),
    );
    const needed = [e.GEMINI_FLASH_MODEL, e.GEMINI_PRO_MODEL, e.GEMINI_EMBEDDING_MODEL, ...(e.VOICE_REALTIME_MODE !== 'off' ? [e.GEMINI_LIVE_MODEL] : [])];
    return modelsOutcome('Gemini', r, needed);
  },
};

const anthropic: ProviderCheck = {
  id: 'anthropic',
  group: 'ai',
  label: 'Anthropic Claude',
  configured: (e) => !!e.ANTHROPIC_API_KEY,
  async run(ctx) {
    const r = await listModels(ctx, 'https://api.anthropic.com/v1/models?limit=1000', { 'x-api-key': ctx.env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01' }, (j) =>
      ((j.data as Array<{ id?: string }> | undefined) ?? []).map((m) => String(m.id ?? '')),
    );
    return modelsOutcome('Anthropic', r, [ctx.env.CLAUDE_SONNET_MODEL, ctx.env.CLAUDE_HAIKU_MODEL]);
  },
};

const openai: ProviderCheck = {
  id: 'openai',
  group: 'ai',
  label: 'OpenAI',
  configured: (e) => !!e.OPENAI_API_KEY,
  async run(ctx) {
    const r = await listModels(ctx, 'https://api.openai.com/v1/models', { authorization: `Bearer ${ctx.env.OPENAI_API_KEY}` }, (j) => ((j.data as Array<{ id?: string }> | undefined) ?? []).map((m) => String(m.id ?? '')));
    return modelsOutcome('OpenAI', r, [ctx.env.OPENAI_GPT_MODEL, ctx.env.OPENAI_GPT_MINI_MODEL, ctx.env.OPENAI_EMBEDDING_MODEL]);
  },
};

const langfuse: ProviderCheck = {
  id: 'langfuse',
  group: 'ai',
  label: 'Langfuse (trace AI)',
  configured: (e) => hasAll(e.LANGFUSE_PUBLIC_KEY, e.LANGFUSE_SECRET_KEY),
  async run(ctx) {
    const base = trimSlash(ctx.env.LANGFUSE_BASE_URL || 'https://cloud.langfuse.com');
    const basic = Buffer.from(`${ctx.env.LANGFUSE_PUBLIC_KEY}:${ctx.env.LANGFUSE_SECRET_KEY}`).toString('base64');
    const res = await ctx.fetch(`${base}/api/public/projects`, { method: 'GET', headers: { authorization: `Basic ${basic}` }, timeoutMs: ctx.timeoutMs });
    if (res.status === 401 || res.status === 403) return fail('Langfuse từ chối khoá');
    return res.status === 200 ? ok(`${new URL(base).host} · khoá hợp lệ`) : fail(`Langfuse HTTP ${res.status}`);
  },
};

// ------------------------------------------------------------------------------------------------ giọng nói
const azureSpeech: ProviderCheck = {
  id: 'azure_speech',
  group: 'speech',
  label: 'Azure AI Speech',
  configured: (e) => hasAll(e.AZURE_SPEECH_KEY, e.AZURE_SPEECH_REGION),
  required: (e) => e.SPEECH_PROVIDER === 'azure',
  async run(ctx) {
    const { AZURE_SPEECH_KEY: key, AZURE_SPEECH_REGION: region } = ctx.env;
    const tok = await ctx.fetch(`https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`, { method: 'POST', headers: { 'Ocp-Apim-Subscription-Key': key!, 'content-length': '0' }, body: '', timeoutMs: ctx.timeoutMs });
    if (tok.status === 401 || tok.status === 403) return fail(`sai khoá hoặc sai region ${region}`);
    if (tok.status !== 200) return fail(`issueToken HTTP ${tok.status}`);
    const voicesRes = await ctx.fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/voices/list`, { method: 'GET', headers: { 'Ocp-Apim-Subscription-Key': key! }, timeoutMs: ctx.timeoutMs });
    let names: string[] = [];
    try {
      names = (JSON.parse(await voicesRes.text()) as Array<{ ShortName?: string }>).map((v) => String(v.ShortName ?? ''));
    } catch {
      names = [];
    }
    const needed = [ctx.env.TTS_DEFAULT_VOICE, 'ja-JP-NanamiNeural', 'zh-CN-XiaoxiaoNeural'];
    const missing = needed.filter((n) => !names.includes(n));
    return missing.length ? warn(`khoá hợp lệ (${region}) · thiếu giọng: ${missing.join(', ')}`) : ok(`khoá hợp lệ (${region}) · có giọng ${needed.join(', ')}`);
  },
};

const livekit: ProviderCheck = {
  id: 'livekit',
  group: 'speech',
  label: 'LiveKit (voice realtime)',
  configured: (e) => hasAll(e.LIVEKIT_URL, e.LIVEKIT_API_KEY, e.LIVEKIT_API_SECRET),
  required: (e) => e.VOICE_REALTIME_MODE === 'livekit',
  async run(ctx) {
    const url = ctx.env.LIVEKIT_URL!;
    if (isDeployed(ctx.env) && !url.startsWith('wss://')) return fail('LIVEKIT_URL phải là wss:// trên staging/production');
    const jwt = await new SignJWT({ video: { roomList: true } })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(ctx.env.LIVEKIT_API_KEY!)
      .setSubject('allingo-provider-check')
      .setIssuedAt()
      .setExpirationTime('60s')
      .sign(new TextEncoder().encode(ctx.env.LIVEKIT_API_SECRET));
    const httpBase = trimSlash(url.replace(/^ws/, 'http'));
    const res = await ctx.fetch(`${httpBase}/twirp/livekit.RoomService/ListRooms`, { method: 'POST', headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json' }, body: '{}', timeoutMs: ctx.timeoutMs });
    if (res.status === 401 || res.status === 403) return fail('LiveKit từ chối API key/secret');
    if (res.status !== 200) return fail(`ListRooms HTTP ${res.status}`);
    const rooms = ((await json(res)).rooms as unknown[] | undefined)?.length ?? 0;
    return ok(`${new URL(httpBase).host} · khoá hợp lệ · ${rooms} phòng đang mở · webhook kiểm ở dashboard LiveKit`);
  },
};

// ------------------------------------------------------------------------------------------------ thanh toán
function paymentCheck(code: 'vnpay' | 'momo' | 'zalopay', label: string, build: (e: Env, ctx: CheckContext) => PaymentProvider & { available(): boolean; readonly sandbox: boolean }): ProviderCheck {
  return {
    id: code,
    group: 'payments',
    label,
    configured: (e) => build(e, { env: e } as CheckContext).available(),
    required: (e) => e.PAYMENT_PROVIDERS.split(',').map((s) => s.trim().toLowerCase()).includes(code),
    checkoutOnly: true,
    async run(ctx) {
      const p = build(ctx.env, ctx);
      const mode = p.sandbox ? 'sandbox' : 'production';
      if (ctx.env.APP_ENV === 'production' && p.sandbox) return fail('đang trỏ endpoint sandbox ở production');
      try {
        const r = await p.queryStatus({ merchantRef: encodeMerchantRef(randomUUID()), createdAt: ctx.now(), amount: 10_000, ipAddress: '127.0.0.1' });
        if (r === null) return ok(`${mode} · chữ ký & khoá hợp lệ (truy vấn giao dịch thử không tồn tại)`);
        return warn(`${mode} · phản hồi ${r.providerCode ?? '?'} cho giao dịch không tồn tại – kiểm tra thủ công`);
      } catch (err) {
        return fail(`${mode} · ${providerErr(err)}`);
      }
    },
  };
}

const vnpay = paymentCheck(
  'vnpay',
  'VNPay',
  (e, ctx) => new VnpayProvider({ tmnCode: e.VNPAY_TMN_CODE || undefined, hashSecret: e.VNPAY_HASH_SECRET || undefined, payUrl: e.VNPAY_PAY_URL, apiUrl: e.VNPAY_API_URL, timeoutMs: e.PAYMENT_HTTP_TIMEOUT_MS }, () => ctx.fetch),
);
const momo = paymentCheck(
  'momo',
  'MoMo',
  (e, ctx) =>
    new MomoProvider({ partnerCode: e.MOMO_PARTNER_CODE || undefined, accessKey: e.MOMO_ACCESS_KEY || undefined, secretKey: e.MOMO_SECRET_KEY || undefined, endpoint: e.MOMO_ENDPOINT, requestType: e.MOMO_REQUEST_TYPE, timeoutMs: e.PAYMENT_HTTP_TIMEOUT_MS }, () => ctx.fetch),
);
const zalopay = paymentCheck(
  'zalopay',
  'ZaloPay',
  (e, ctx) => new ZalopayProvider({ appId: e.ZALOPAY_APP_ID || undefined, key1: e.ZALOPAY_KEY1 || undefined, key2: e.ZALOPAY_KEY2 || undefined, endpoint: e.ZALOPAY_ENDPOINT, timeoutMs: e.PAYMENT_HTTP_TIMEOUT_MS }, () => ctx.fetch),
);

// ------------------------------------------------------------------------------------------------ hoá đơn
const misa: ProviderCheck = {
  id: 'misa',
  group: 'invoice',
  label: 'MISA meInvoice',
  configured: (e) => hasAll(e.MISA_MEINVOICE_APP_ID, e.MISA_MEINVOICE_TAX_CODE, e.MISA_MEINVOICE_USERNAME, e.MISA_MEINVOICE_PASSWORD),
  required: (e) => e.EINVOICE_PROVIDER === 'misa',
  // Năm ra mắt: production đặt EINVOICE_PROVIDER=misa (API chặn mock ở production) khi chưa có tài khoản MISA
  checkoutOnly: true,
  async run(ctx) {
    const e = ctx.env;
    const test = e.MISA_MEINVOICE_BASE_URL.includes('testapi');
    if (e.APP_ENV === 'production' && test) return fail('đang trỏ môi trường test của MISA ở production');
    const p = new MisaMeInvoiceProvider(
      { baseUrl: e.MISA_MEINVOICE_BASE_URL, appId: e.MISA_MEINVOICE_APP_ID, taxCode: e.MISA_MEINVOICE_TAX_CODE, username: e.MISA_MEINVOICE_USERNAME, password: e.MISA_MEINVOICE_PASSWORD, series: e.MISA_MEINVOICE_INV_SERIES, signType: e.MISA_MEINVOICE_SIGN_TYPE, timeoutMs: e.EINVOICE_HTTP_TIMEOUT_MS },
      (url, init) => ctx.fetch(url, init),
    );
    try {
      await p.ping();
      return ok(`${test ? 'test' : 'production'} · đăng nhập API tích hợp OK · ký hiệu ${e.MISA_MEINVOICE_INV_SERIES}`);
    } catch (err) {
      return fail(providerErr(err));
    }
  },
};

// ------------------------------------------------------------------------------------------------ quan sát
const posthog: ProviderCheck = {
  id: 'posthog',
  group: 'observability',
  label: 'PostHog (sự kiện)',
  configured: (e) => !!e.POSTHOG_KEY,
  async run(ctx) {
    const res = await ctx.fetch(`${trimSlash(ctx.env.POSTHOG_HOST)}/decide/?v=3`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: ctx.env.POSTHOG_KEY, distinct_id: PROBE_CODE }), timeoutMs: ctx.timeoutMs });
    if (res.status === 401 || res.status === 403) return fail('project key bị từ chối');
    return res.status === 200 ? ok(`${new URL(ctx.env.POSTHOG_HOST).host} · project key hợp lệ`) : fail(`HTTP ${res.status}`);
  },
};

const posthogApi: ProviderCheck = {
  id: 'posthog_api',
  group: 'observability',
  label: 'PostHog API (báo cáo beta)',
  configured: (e) => hasAll(e.POSTHOG_PERSONAL_API_KEY, e.POSTHOG_PROJECT_ID),
  async run(ctx) {
    const res = await ctx.fetch(`${trimSlash(ctx.env.POSTHOG_API_HOST)}/api/projects/${encodeURIComponent(ctx.env.POSTHOG_PROJECT_ID!)}/`, { method: 'GET', headers: { authorization: `Bearer ${ctx.env.POSTHOG_PERSONAL_API_KEY}` }, timeoutMs: ctx.timeoutMs });
    if (res.status === 401 || res.status === 403) return fail('personal API key bị từ chối hoặc thiếu quyền đọc project');
    if (res.status === 404) return fail('không thấy project id');
    return res.status === 200 ? ok('personal API key đọc được project') : fail(`HTTP ${res.status}`);
  },
};

const sentry: ProviderCheck = {
  id: 'sentry',
  group: 'observability',
  label: 'Sentry',
  configured: (e) => !!e.SENTRY_DSN,
  async run(ctx) {
    const dsn = parseDsn(ctx.env.SENTRY_DSN!);
    if (!dsn) return fail('SENTRY_DSN sai định dạng');
    const res = await ctx.fetch(`${dsn.protocol}://${dsn.host}${dsn.pathPrefix}/api/${dsn.projectId}/envelope/`, { method: 'GET', timeoutMs: ctx.timeoutMs });
    return ok(`DSN hợp lệ · ${dsn.host} phản hồi HTTP ${res.status} (không gửi sự kiện)`);
  },
};

const otel: ProviderCheck = {
  id: 'otel',
  group: 'observability',
  label: 'OpenTelemetry collector',
  configured: (e) => e.OTEL_ENABLED,
  async run(ctx) {
    const res = await ctx.fetch(`${trimSlash(ctx.env.OTEL_EXPORTER_OTLP_ENDPOINT)}/v1/traces`, { method: 'GET', timeoutMs: ctx.timeoutMs });
    return ok(`collector phản hồi HTTP ${res.status}`);
  },
};

// ------------------------------------------------------------------------------------------------ tích hợp
const youtube: ProviderCheck = {
  id: 'youtube',
  group: 'integrations',
  label: 'YouTube Data API',
  configured: (e) => !!e.YOUTUBE_API_KEY,
  async run(ctx) {
    const res = await ctx.fetch(`${trimSlash(ctx.env.YOUTUBE_API_URL)}/i18nRegions?part=snippet&hl=vi`, { method: 'GET', headers: { 'x-goog-api-key': ctx.env.YOUTUBE_API_KEY! }, timeoutMs: ctx.timeoutMs });
    if (res.status === 200) return ok('khoá hợp lệ (i18nRegions, 1 đơn vị quota)');
    const reason = ((await json(res)).error as { errors?: Array<{ reason?: string }> } | undefined)?.errors?.[0]?.reason;
    return fail(`HTTP ${res.status}${reason ? ` (${reason})` : ''}`);
  },
};

export const PROVIDER_CHECKS: ProviderCheck[] = [
  postgres,
  redis,
  storage,
  meilisearch,
  googleOauth,
  appleSignin,
  facebookLogin,
  turnstile,
  email,
  esms,
  zaloZns,
  webPush,
  expoPush,
  gemini,
  anthropic,
  openai,
  langfuse,
  azureSpeech,
  livekit,
  vnpay,
  momo,
  zalopay,
  misa,
  posthog,
  posthogApi,
  sentry,
  otel,
  youtube,
];
