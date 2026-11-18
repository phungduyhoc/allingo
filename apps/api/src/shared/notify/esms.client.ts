import { defaultProviderFetch, nationalVnPhone, ProviderDeliveryError, readJson, scalarText, type ProviderFetch } from './provider-http.js';

export interface EsmsConfig {
  /** Gốc REST JSON, mặc định https://rest.esms.vn/MainService.svc/json */
  apiUrl: string;
  apiKey?: string;
  secretKey?: string;
  /** Brandname đã đăng ký với nhà mạng (OTP/CSKH) */
  brandname?: string;
  /** SmsType eSMS: 2 = brandname CSKH (OTP) */
  smsType: string;
  /** Sandbox = 1: eSMS nhận và trả mã nhưng không gửi tới máy (thử tích hợp, không mất phí) */
  sandbox: boolean;
  timeoutMs: number;
}

/**
 * eSMS.vn – SMS brandname (Đợt 6, thay stub Sprint 1). API REST JSON:
 * - Gửi: `POST {apiUrl}/SendMultipleMessage_V4_post_json/` {ApiKey, SecretKey, Phone, Content, Brandname, SmsType, IsUnicode, Sandbox, RequestId}
 *   → `{CodeResult: '100', SMSID}`; mã khác là lỗi (101 sai khoá, 103 hết tiền, 104 brandname chưa đăng ký…).
 * - Số dư: `GET {apiUrl}/GetBalance/{ApiKey}/{SecretKey}` → `{Balance, CodeResponse: '100'}` (dùng cho `ops:check`).
 * Nội dung OTP không dấu (IsUnicode 0) và phải khớp mẫu brandname đã duyệt – mẫu lấy từ ESMS_OTP_TEMPLATE (A380).
 */
export class EsmsClient {
  constructor(
    private readonly cfg: EsmsConfig,
    private readonly http: ProviderFetch = defaultProviderFetch,
  ) {}

  get configured(): boolean {
    return !!(this.cfg.apiKey && this.cfg.secretKey && this.cfg.brandname);
  }

  private base(): string {
    return this.cfg.apiUrl.replace(/\/+$/, '');
  }

  async send(phoneE164: string, content: string, requestId: string): Promise<{ smsId: string | null }> {
    if (!this.configured) throw new ProviderDeliveryError('esms', 'not_configured', 'eSMS credentials missing');
    const body = {
      ApiKey: this.cfg.apiKey,
      SecretKey: this.cfg.secretKey,
      Phone: nationalVnPhone(phoneE164),
      Content: content,
      Brandname: this.cfg.brandname,
      SmsType: this.cfg.smsType,
      IsUnicode: '0',
      Sandbox: this.cfg.sandbox ? '1' : '0',
      RequestId: requestId,
    };
    const res = await this.http(`${this.base()}/SendMultipleMessage_V4_post_json/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      timeoutMs: this.cfg.timeoutMs,
    });
    if (res.status >= 500) throw new ProviderDeliveryError('esms', `upstream_${res.status}`, 'eSMS upstream error');
    const r = await readJson(res);
    const code = scalarText(r.CodeResult ?? r.CodeResponse);
    if (code !== '100') throw new ProviderDeliveryError('esms', esmsErrorCode(code), `eSMS rejected (${code || res.status})`);
    return { smsId: typeof r.SMSID === 'string' ? r.SMSID : null };
  }

  async balance(): Promise<{ balance: number }> {
    if (!this.cfg.apiKey || !this.cfg.secretKey) throw new ProviderDeliveryError('esms', 'not_configured', 'eSMS credentials missing');
    const res = await this.http(`${this.base()}/GetBalance/${encodeURIComponent(this.cfg.apiKey)}/${encodeURIComponent(this.cfg.secretKey)}`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      timeoutMs: this.cfg.timeoutMs,
    });
    if (res.status >= 500) throw new ProviderDeliveryError('esms', `upstream_${res.status}`, 'eSMS upstream error');
    const r = await readJson(res);
    const code = scalarText(r.CodeResponse ?? r.CodeResult);
    if (code !== '100') throw new ProviderDeliveryError('esms', esmsErrorCode(code), `eSMS balance failed (${code || res.status})`);
    return { balance: Number(r.Balance ?? 0) };
  }
}

/** Mã eSMS → mã phân loại ổn định (log/metrics không mang dữ liệu người dùng) */
export function esmsErrorCode(code: string): string {
  if (code === '101') return 'auth_failed';
  if (code === '103') return 'insufficient_balance';
  if (code === '104') return 'brandname_invalid';
  return `rejected:${code || 'unknown'}`;
}
