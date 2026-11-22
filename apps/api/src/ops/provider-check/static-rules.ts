import type { Env } from '../../config/env.js';
import type { CheckResult } from './types.js';

/**
 * Luật cấu hình tĩnh cho staging/production (không gọi mạng). `fail` chặn triển khai, `warn` cần xem lại.
 * Một số luật chỉ là lỗi ở production (staging được phép giả lập để thử – vd AI mock, cổng thanh toán sandbox).
 */
interface StaticRule {
  id: string;
  label: string;
  /** Mức khi vi phạm theo môi trường */
  level(env: Env): 'fail' | 'warn' | null;
  pass(env: Env): boolean;
  /** Gợi ý sửa – không chứa giá trị secret */
  hint: string;
  /** Chỉ áp khi bán hàng bật (`ff.billing.checkout`) – năm ra mắt tắt checkout nên cổng thanh toán/hoá đơn thật chưa cần (ADR-0055) */
  checkoutOnly?: true;
}

/**
 * Sự thật ngoài env mà luật tĩnh cần – runner đọc trước (DB/mặc định cờ), unit test truyền thẳng.
 * `checkoutEnabled` = checkout có hiệu lực với ít nhất một người (cờ bật, hoặc tắt nhưng có tester trong `rules.user_ids`);
 * `undefined` = không biết → luật áp như checkout bật (chặt).
 */
export interface StaticFacts {
  checkoutEnabled?: boolean;
  /** Nguồn của `checkoutEnabled` để báo cáo: db = dòng cờ trong billing.feature_flags; default = mặc định khi chưa có dòng / --static */
  checkoutSource?: 'db' | 'default' | 'unknown';
}

const prod = (env: Env) => env.APP_ENV === 'production';
const deployed = (env: Env) => env.APP_ENV === 'staging' || env.APP_ENV === 'production';
const always = (lvl: 'fail' | 'warn') => (env: Env) => (deployed(env) ? lvl : null);
const prodFailStagingWarn = (env: Env) => (prod(env) ? 'fail' : deployed(env) ? 'warn' : null);
const https = (u: string | undefined) => !!u && u.startsWith('https://');
const weakSecret = (s: string) => s.length < 32 || /(dev|test|change|example|secret|password)/i.test(s);
const realPayments = (env: Env) => env.PAYMENT_PROVIDERS.split(',').map((s) => s.trim().toLowerCase()).filter((s) => s && s !== 'mock');

export const STATIC_RULES: StaticRule[] = [
  { id: 'secret.auth', label: 'AUTH_SECRET đủ mạnh', level: always('fail'), pass: (e) => !weakSecret(e.AUTH_SECRET), hint: '≥ 32 ký tự ngẫu nhiên (openssl rand -base64 48), khác dev' },
  { id: 'secret.internal_token', label: 'INTERNAL_API_TOKEN riêng', level: always('fail'), pass: (e) => e.INTERNAL_API_TOKEN !== 'dev-internal-token' && e.INTERNAL_API_TOKEN.length >= 24, hint: 'Đặt token ngẫu nhiên trong Key Vault (CMS gọi API nội bộ)' },
  {
    id: 'secret.derived_keys',
    label: 'Khoá mã hoá riêng (MFA, tích hợp, huỷ đăng ký, băm analytics)',
    level: always('warn'),
    pass: (e) => !!(e.MFA_ENCRYPTION_KEY && e.INTEGRATION_ENCRYPTION_KEY && e.NOTIFY_UNSUBSCRIBE_SECRET && e.ANALYTICS_HASH_SALT),
    hint: 'Đang dẫn xuất từ AUTH_SECRET – xoay AUTH_SECRET sẽ làm mất secret TOTP/token tích hợp; đặt khoá riêng',
  },
  { id: 'secret.metrics', label: 'METRICS_TOKEN riêng', level: always('warn'), pass: (e) => !!e.METRICS_TOKEN, hint: 'Prometheus đang dùng INTERNAL_API_TOKEN' },
  { id: 'cookie.secure', label: 'COOKIE_SECURE=true', level: always('fail'), pass: (e) => e.COOKIE_SECURE, hint: 'Cookie phiên phải Secure trên HTTPS' },
  { id: 'proxy.trust', label: 'TRUST_PROXY=true', level: always('warn'), pass: (e) => e.TRUST_PROXY, hint: 'Sau Cloudflare/Container Apps cần tin proxy để lấy IP thật (rate limit, chống lạm dụng)' },
  {
    id: 'urls.https',
    label: 'URL công khai & CORS dùng HTTPS',
    level: always('fail'),
    pass: (e) => https(e.API_PUBLIC_URL) && https(e.WEB_PUBLIC_URL) && https(e.CMS_PUBLIC_URL) && e.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean).every(https),
    hint: 'API_PUBLIC_URL, WEB_PUBLIC_URL, CMS_PUBLIC_URL, CORS_ORIGINS',
  },
  { id: 'csrf', label: 'CSRF_PROTECTION bật', level: always('fail'), pass: (e) => e.CSRF_PROTECTION, hint: 'Không tắt CSRF ngoài dev' },
  { id: 'admin.mfa', label: 'MFA bắt buộc cho admin', level: always('fail'), pass: (e) => e.ADMIN_MFA_REQUIRED !== 'false', hint: 'ADMIN_MFA_REQUIRED=auto|true' },
  { id: 'otp.fixed_code', label: 'Không có OTP cố định', level: always('fail'), pass: (e) => !e.OTP_DEV_FIXED_CODE, hint: 'Xoá OTP_DEV_FIXED_CODE (staging vẫn dùng mã cố định nếu đặt)' },
  { id: 'otp.sender', label: 'OTP_SENDER=auto', level: always('fail'), pass: (e) => e.OTP_SENDER === 'auto', hint: 'memory/console chỉ dùng cho dev/test' },
  { id: 'otp.phone_channel', label: 'Có kênh OTP qua số điện thoại', level: always('warn'), pass: (e) => !!(e.ESMS_API_KEY && e.ESMS_SECRET_KEY && e.ESMS_BRANDNAME) || !!e.ZALO_ZNS_OTP_TEMPLATE_ID, hint: 'Chưa có eSMS hoặc Zalo ZNS → đăng nhập bằng số điện thoại trả 503' },
  { id: 'oauth.mock', label: 'OAUTH_MOCK=false', level: always('fail'), pass: (e) => !e.OAUTH_MOCK, hint: 'Provider mock cho phép đăng nhập không cần Google/Apple' },
  { id: 'storage.s3', label: 'Lưu trữ S3/R2', level: always('fail'), pass: (e) => e.STORAGE_DRIVER !== 'fs', hint: 'STORAGE_DRIVER=fs chỉ dùng dev/test' },
  { id: 'email.real', label: 'Email gửi thật', level: always('fail'), pass: (e) => e.EMAIL_PROVIDER !== 'memory' && !(['auto', 'smtp'].includes(e.EMAIL_PROVIDER) && /^(localhost|127\.|mailpit)/.test(e.SMTP_HOST)), hint: 'Đặt SMTP thật hoặc EMAIL_PROVIDER=resend|ses' },
  { id: 'ai.live', label: 'AI_PROVIDER=live', level: prodFailStagingWarn, pass: (e) => e.AI_PROVIDER === 'live', hint: 'mock trả nội dung giả' },
  { id: 'ai.keys', label: 'Có khoá AI khi live', level: always('fail'), pass: (e) => e.AI_PROVIDER !== 'live' || !!(e.GOOGLE_GENERATIVE_AI_API_KEY || e.ANTHROPIC_API_KEY || e.OPENAI_API_KEY), hint: 'Cần ít nhất một khoá Gemini/Claude/OpenAI' },
  { id: 'ai.trace_content', label: 'Không ghi nội dung bài làm vào trace', level: (e) => (prod(e) ? 'fail' : deployed(e) ? 'warn' : null), pass: (e) => !e.AI_TRACE_CONTENT, hint: 'AI_TRACE_CONTENT=false (CLAUDE.md §9)' },
  { id: 'speech.azure', label: 'SPEECH_PROVIDER=azure', level: prodFailStagingWarn, pass: (e) => e.SPEECH_PROVIDER === 'azure', hint: 'mock chấm phát âm bằng transcript cố định' },
  { id: 'payments.no_mock', label: 'Không bật cổng thanh toán giả', level: (e) => (prod(e) ? 'fail' : null), pass: (e) => !e.PAYMENT_PROVIDERS.split(',').map((s) => s.trim()).includes('mock'), hint: 'Bỏ mock khỏi PAYMENT_PROVIDERS', checkoutOnly: true },
  { id: 'payments.real', label: 'Có cổng thanh toán thật', level: prodFailStagingWarn, pass: (e) => realPayments(e).length > 0, hint: 'PAYMENT_PROVIDERS=vnpay,momo,zalopay', checkoutOnly: true },
  {
    id: 'payments.callback_https',
    label: 'URL IPN/return HTTPS',
    level: (e) => (realPayments(e).length > 0 ? always('fail')(e) : null),
    pass: (e) => https(e.PAYMENT_CALLBACK_BASE_URL || e.API_PUBLIC_URL),
    hint: 'Cổng thanh toán chỉ gọi IPN qua HTTPS công khai',
  },
  { id: 'einvoice.real', label: 'Hoá đơn điện tử thật', level: prodFailStagingWarn, pass: (e) => e.EINVOICE_PROVIDER !== 'mock' && e.EINVOICE_SELLER_TAX_CODE !== '0000000000', hint: 'EINVOICE_PROVIDER=misa + MST người bán thật', checkoutOnly: true },
  { id: 'observability.sentry', label: 'Sentry bật', level: always('warn'), pass: (e) => !!e.SENTRY_DSN, hint: 'Lỗi chỉ nằm trong log' },
  { id: 'observability.otel', label: 'OpenTelemetry bật', level: always('warn'), pass: (e) => e.OTEL_ENABLED, hint: 'Không có trace/metrics tới collector' },
  { id: 'log.level', label: 'LOG_LEVEL không debug ở production', level: (e) => (prod(e) ? 'warn' : null), pass: (e) => !['trace', 'debug'].includes(e.LOG_LEVEL), hint: 'info hoặc warn' },
  { id: 'push.vapid', label: 'Web Push có khoá VAPID', level: always('warn'), pass: (e) => !!(e.VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY), hint: 'Không có → thông báo đẩy trên web tắt' },
  { id: 'jobs.worker', label: 'Job chạy ở worker (JOBS_INLINE=false)', level: always('warn'), pass: (e) => !e.JOBS_INLINE, hint: 'JOBS_INLINE chỉ dùng dev' },
  { id: 'ratelimit.redis', label: 'Rate limit dùng Redis', level: always('warn'), pass: (e) => e.RATE_LIMIT_REDIS, hint: 'Nhiều replica cần bộ đếm chung' },
];

const SOURCE_LABEL: Record<NonNullable<StaticFacts['checkoutSource']>, string> = { db: 'cờ trong DB', default: 'mặc định khi chưa có dòng cờ', unknown: 'không đọc được cờ' };

/**
 * Đánh giá luật tĩnh → kết quả nhóm `config` (development/test: không áp dụng). Checkout tắt (`facts.checkoutEnabled === false`)
 * → luật `checkoutOnly` (mock/thiếu cổng thanh toán thật, hoá đơn điện tử giả) thành `skip`, kèm một dòng nêu trạng thái bán hàng.
 */
export function evaluateStaticRules(env: Env, facts: StaticFacts = {}): CheckResult[] {
  const out: CheckResult[] = [];
  const checkoutOff = facts.checkoutEnabled === false;
  if (deployed(env) && facts.checkoutEnabled !== undefined) {
    const source = SOURCE_LABEL[facts.checkoutSource ?? 'default'];
    out.push({
      id: 'billing.checkout',
      group: 'config',
      label: 'Bán hàng (ff.billing.checkout)',
      status: 'ok',
      detail: checkoutOff ? `tắt (${source}) – bỏ qua luật thanh toán/hoá đơn; bật checkout phải chạy lại ops:check` : `bật (${source})`,
      ms: 0,
      required: false,
    });
  }
  for (const r of STATIC_RULES) {
    const level = r.level(env);
    if (!level) continue;
    if (r.checkoutOnly && checkoutOff) {
      out.push({ id: r.id, group: 'config', label: r.label, status: 'skip', detail: 'checkout tắt – năm ra mắt (ADR-0055)', ms: 0, required: false });
      continue;
    }
    const passed = r.pass(env);
    out.push({ id: r.id, group: 'config', label: r.label, status: passed ? 'ok' : level, detail: passed ? '' : r.hint, ms: 0, required: level === 'fail' });
  }
  return out;
}
