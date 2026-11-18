import { observeOutbound } from '../telemetry/outbound.js';

/**
 * HTTP tối giản cho nhà cung cấp gửi tin (eSMS, Zalo ZNS/OAuth) – interface để test thay bằng server giả.
 * Không log URL (eSMS GetBalance đặt khoá trong path) hay thân request (chứa số điện thoại, mã OTP).
 */
export type ProviderFetch = (
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string; timeoutMs: number },
) => Promise<{ status: number; text(): Promise<string> }>;

export const defaultProviderFetch: ProviderFetch = (url, init) =>
  observeOutbound('messaging', url, init.method, async () => {
    const res = await fetch(url, { method: init.method, headers: init.headers, body: init.body, signal: AbortSignal.timeout(init.timeoutMs) });
    return { status: res.status, text: () => res.text() };
  });

/** Lỗi gửi qua nhà cung cấp: `code` là mã phân loại ổn định (auth_failed, rejected:<mã>, upstream_<status>…), không chứa dữ liệu người dùng */
export class ProviderDeliveryError extends Error {
  constructor(
    readonly provider: 'esms' | 'zalo_zns' | 'zalo_oauth',
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ProviderDeliveryError';
  }
}

export async function readJson(res: { status: number; text(): Promise<string> }): Promise<Record<string, unknown>> {
  const raw = await res.text();
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Giá trị vô hướng trong JSON phản hồi → chuỗi (đối tượng/mảng → rỗng) */
export function scalarText(v: unknown): string {
  return typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '';
}

/** E.164 (+84901234567) → số nội địa VN 0901234567 (eSMS); số nước ngoài → chữ số không dấu + */
export function nationalVnPhone(e164: string): string {
  const digits = e164.replace(/[^0-9]/g, '');
  return digits.startsWith('84') ? `0${digits.slice(2)}` : digits;
}

/** E.164 → 84901234567 (Zalo ZNS yêu cầu mã quốc gia, không dấu +) */
export function znsPhone(e164: string): string {
  const digits = e164.replace(/[^0-9]/g, '');
  return digits.startsWith('0') ? `84${digits.slice(1)}` : digits;
}

/** Thay `{tên}` trong mẫu tin nhắn (mẫu brandname đã đăng ký với nhà mạng – không tự dịch) */
export function renderTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
