import { ApiError, unwrap } from '@allingo/api-client';
import { getApi } from './api';

/**
 * Đợt 1 (S180) – đồng ý xử lý giọng nói trước khi ghi âm. Server là nguồn sự thật: POST /uploads/presign (recording) trả 403
 * `consent_required` khi thiếu/đã thu hồi/khác phiên bản văn bản hiện hành. Web hỏi TRƯỚC khi ghi (RecorderPanel, đề S&W) qua
 * hộp thoại toàn cục (VoiceConsentDialog đăng ký `handler`), và khi presign vẫn báo thiếu → hỏi rồi thử lại một lần.
 */
export interface VoiceConsentRequest {
  /** Phiên bản văn bản cần đồng ý (details.version của lỗi; null = chưa biết – hộp thoại gửi không kèm phiên bản) */
  version: string | null;
}

type Handler = (req: VoiceConsentRequest) => Promise<boolean>;
let handler: Handler | null = null;
let granted = false;
let pending: Promise<boolean> | null = null;

/** Hộp thoại đăng ký (một lần ở layout); trả hàm huỷ đăng ký */
export function registerVoiceConsentHandler(h: Handler): () => void {
  handler = h;
  return () => {
    if (handler === h) handler = null;
  };
}

/** Đặt lại trạng thái đã biết (đăng xuất / đổi tài khoản / test) */
export function resetVoiceConsentCache(): void {
  granted = false;
  pending = null;
}

export function consentRequiredOf(err: unknown): VoiceConsentRequest | null {
  if (!(err instanceof ApiError) || err.code !== 'consent_required') return null;
  const d = (err.details ?? {}) as { consent?: string; version?: string };
  return d.consent && d.consent !== 'voice_processing' ? null : { version: d.version ?? null };
}

async function ask(req: VoiceConsentRequest): Promise<boolean> {
  if (!handler) return false;
  pending ??= handler(req).finally(() => {
    pending = null;
  });
  const ok = await pending;
  if (ok) granted = true;
  return ok;
}

/** Có đồng ý (đúng phiên bản) chưa – đọc GET /me/consents đối chiếu GET /legal/policies; lỗi mạng → coi như chưa (server vẫn kiểm) */
async function hasConsent(): Promise<{ ok: boolean; version: string | null }> {
  try {
    const [cr, pr] = await Promise.all([getApi().GET('/me/consents'), getApi().GET('/legal/policies')]);
    const consents = unwrap(cr) as unknown as Array<{ type: string; version: string; revoked_at: string | null }>;
    const policies = unwrap(pr) as unknown as { data?: Array<{ type: string; version: string }> };
    const version = (policies.data ?? []).find((p) => p.type === 'voice_consent')?.version ?? null;
    const ok = (consents ?? []).some((c) => c.type === 'voice_processing' && !c.revoked_at && (!version || c.version === version));
    return { ok, version };
  } catch {
    return { ok: false, version: null };
  }
}

/** Gọi TRƯỚC khi bắt đầu ghi âm: true = được ghi; false = người học từ chối (không ghi) */
export async function ensureVoiceConsent(): Promise<boolean> {
  if (granted) return true;
  const cur = await hasConsent();
  if (cur.ok) {
    granted = true;
    return true;
  }
  return ask({ version: cur.version });
}

/** Bọc thao tác cần đồng ý (presign ghi âm): 403 consent_required → hỏi → thử lại một lần */
export async function withVoiceConsent<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const req = consentRequiredOf(err);
    if (!req) throw err;
    granted = false;
    if (!(await ask(req))) throw err;
    return fn();
  }
}

/** POST /me/consents – đồng ý xử lý giọng nói (phiên bản văn bản hiện hành) */
export async function grantVoiceConsent(version: string | null): Promise<void> {
  unwrap(await getApi().POST('/me/consents', { body: { type: 'voice_processing', granted: true, ...(version ? { version } : {}) } as never }));
  granted = true;
}
