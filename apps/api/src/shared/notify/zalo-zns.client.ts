import { defaultProviderFetch, ProviderDeliveryError, readJson, znsPhone, type ProviderFetch } from './provider-http.js';
import type { ZaloOaTokenSource } from './zalo-oa-token.store.js';

export interface ZaloZnsConfig {
  /** https://business.openapi.zalo.me */
  apiUrl: string;
  /** development: chỉ gửi tới quản trị viên OA (thử tích hợp, không tính phí) */
  mode: 'production' | 'development';
  timeoutMs: number;
}

/**
 * Mã lỗi Zalo cho access token không hợp lệ/hết hạn → làm mới token một lần rồi gửi lại (A381 – xác nhận khi có OA thật).
 */
const TOKEN_ERRORS = new Set([-124, -216]);

/**
 * Zalo Notification Service – gửi tin theo mẫu đã duyệt (Đợt 6, thay stub Sprint 1):
 * `POST {apiUrl}/message/template` header `access_token`, thân {phone: 84…, template_id, template_data, tracking_id[, mode]}
 * → `{error: 0, data: {msg_id}}`. Thông tin mẫu cho `ops:check`: `GET {apiUrl}/template/info/v2?template_id=`.
 */
export class ZaloZnsClient {
  constructor(
    private readonly cfg: ZaloZnsConfig,
    private readonly tokens: ZaloOaTokenSource,
    private readonly http: ProviderFetch = defaultProviderFetch,
  ) {}

  private base(): string {
    return this.cfg.apiUrl.replace(/\/+$/, '');
  }

  async sendTemplate(phoneE164: string, templateId: string, data: Record<string, string>, trackingId: string): Promise<{ msgId: string | null }> {
    for (let attempt = 0; ; attempt++) {
      const token = await this.tokens.get();
      const res = await this.http(`${this.base()}/message/template`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', access_token: token },
        body: JSON.stringify({ phone: znsPhone(phoneE164), template_id: templateId, template_data: data, tracking_id: trackingId, ...(this.cfg.mode === 'development' ? { mode: 'development' } : {}) }),
        timeoutMs: this.cfg.timeoutMs,
      });
      if (res.status >= 500) throw new ProviderDeliveryError('zalo_zns', `upstream_${res.status}`, 'Zalo ZNS upstream error');
      const r = await readJson(res);
      const err = Number(r.error);
      if (err === 0) {
        const d = r.data as Record<string, unknown> | undefined;
        return { msgId: typeof d?.msg_id === 'string' ? d.msg_id : null };
      }
      if (TOKEN_ERRORS.has(err) && attempt === 0 && this.tokens.kind === 'db') {
        await this.tokens.invalidate();
        continue;
      }
      throw new ProviderDeliveryError('zalo_zns', TOKEN_ERRORS.has(err) ? 'token_invalid' : `rejected:${Number.isFinite(err) ? err : res.status}`, 'Zalo ZNS rejected');
    }
  }

  /** Trạng thái mẫu ZNS (ENABLE/PENDING_REVIEW/REJECT/DISABLE) – chỉ đọc */
  async templateInfo(templateId: string): Promise<{ status: string; name: string | null }> {
    const token = await this.tokens.get();
    const res = await this.http(`${this.base()}/template/info/v2?template_id=${encodeURIComponent(templateId)}`, {
      method: 'GET',
      headers: { access_token: token },
      timeoutMs: this.cfg.timeoutMs,
    });
    if (res.status >= 500) throw new ProviderDeliveryError('zalo_zns', `upstream_${res.status}`, 'Zalo ZNS upstream error');
    const r = await readJson(res);
    const err = Number(r.error);
    if (err !== 0) throw new ProviderDeliveryError('zalo_zns', TOKEN_ERRORS.has(err) ? 'token_invalid' : `rejected:${Number.isFinite(err) ? err : res.status}`, 'Zalo ZNS template info failed');
    const d = (r.data ?? {}) as Record<string, unknown>;
    return { status: typeof d.status === 'string' ? d.status : 'UNKNOWN', name: typeof d.templateName === 'string' ? d.templateName : null };
  }
}
