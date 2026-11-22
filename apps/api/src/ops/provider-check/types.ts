import type { Env } from '../../config/env.js';

/**
 * Đợt 6 (T2) – kiểm tra cấu hình & kết nối nhà cung cấp trước khi bật staging/production (`pnpm ops:check`).
 * Mọi lời gọi chỉ đọc/không tốn phí (liệt kê model, xin token, truy vấn giao dịch không tồn tại…); không gửi tin, không tạo đơn,
 * không gọi model sinh nội dung. Không bao giờ in giá trị secret (report tự che lần nữa).
 */
export type CheckStatus = 'ok' | 'warn' | 'fail' | 'skip';

export type CheckGroup = 'config' | 'infra' | 'auth' | 'messaging' | 'ai' | 'speech' | 'payments' | 'invoice' | 'observability' | 'integrations';

export const GROUP_LABEL: Record<CheckGroup, string> = {
  config: 'Cấu hình',
  infra: 'Hạ tầng',
  auth: 'Đăng nhập',
  messaging: 'Gửi tin',
  ai: 'AI',
  speech: 'Giọng nói',
  payments: 'Thanh toán',
  invoice: 'Hoá đơn',
  observability: 'Quan sát',
  integrations: 'Tích hợp',
};

export interface CheckResult {
  id: string;
  group: CheckGroup;
  label: string;
  status: CheckStatus;
  detail: string;
  ms: number;
  required: boolean;
}

/** HTTP cho probe – test thay bằng bảng định tuyến giả */
export type CheckFetch = (
  url: string,
  init: { method: 'GET' | 'POST' | 'HEAD'; headers?: Record<string, string>; body?: string; timeoutMs: number },
) => Promise<{ status: number; text(): Promise<string> }>;

/** Kết nối hạ tầng (Postgres/Redis/S3/SMTP) – tách ra để unit test không cần dịch vụ thật */
export interface InfraClients {
  postgres(): Promise<{ version: string; role: string; bypassRls: boolean; superuser: boolean; extensions: string[]; migrations: number | null }>;
  redis(): Promise<{ pong: boolean; maxmemoryPolicy: string | null; version: string | null }>;
  s3HeadBucket(bucket: string): Promise<void>;
  smtpVerify(): Promise<void>;
  zaloTokenStatus?(): Promise<{ stored: boolean; accessExpiresAt: Date | null; refreshExpiresAt: Date | null; reseeded: boolean }>;
  zaloAccessToken?(): Promise<string>;
  /** Dòng cờ `billing.feature_flags` (chỉ đọc); null = chưa có dòng (API dùng mặc định theo môi trường) */
  featureFlag?(key: string): Promise<{ enabled: boolean; rules: Record<string, unknown> } | null>;
}

export interface CheckContext {
  env: Env;
  fetch: CheckFetch;
  clients: InfraClients;
  timeoutMs: number;
  now: () => Date;
}

export interface ProbeOutcome {
  status: Exclude<CheckStatus, 'skip'>;
  detail: string;
}

export interface ProviderCheck {
  id: string;
  group: CheckGroup;
  label: string;
  /** Đã có đủ biến để thử kết nối */
  configured(env: Env): boolean;
  /** Bắt buộc ở staging/production (thiếu = lỗi, không phải bỏ qua) */
  required?(env: Env): boolean;
  /** Chỉ bắt buộc khi bán hàng bật (`ff.billing.checkout`) – cổng thanh toán, hoá đơn điện tử (năm ra mắt – ADR-0055/0056) */
  checkoutOnly?: true;
  run(ctx: CheckContext): Promise<ProbeOutcome>;
}

export const ok = (detail: string): ProbeOutcome => ({ status: 'ok', detail });
export const warn = (detail: string): ProbeOutcome => ({ status: 'warn', detail });
export const fail = (detail: string): ProbeOutcome => ({ status: 'fail', detail });

export function isDeployed(env: Env): boolean {
  return env.APP_ENV === 'staging' || env.APP_ENV === 'production';
}

/** Giá trị vô hướng → chuỗi (đối tượng/mảng → rỗng) */
export function str(v: unknown): string {
  return typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '';
}

export async function json(res: { text(): Promise<string> }): Promise<Record<string, unknown>> {
  try {
    const v = JSON.parse(await res.text()) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
