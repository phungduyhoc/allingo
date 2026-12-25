/**
 * Đợt 6 (S216) – gửi push cho app mobile qua Expo Push Service (`POST https://exp.host/--/api/v2/push/send`, mảng ≤ 100 tin/lần).
 * Phản hồi theo thứ tự tin: `{status: 'ok', id}` | `{status: 'error', message, details: {error: 'DeviceNotRegistered' | …}}`.
 * DeviceNotRegistered → token hết hiệu lực (gỡ app/thu hồi quyền) → xoá. Không log token (định danh thiết bị).
 * Biên nhận giao hàng (`getReceipts`) chưa đọc – A395.
 */
export interface ExpoMessage {
  to: string;
  title?: string | null;
  body?: string | null;
  data?: Record<string, unknown>;
  sound?: 'default' | null;
  priority?: 'default' | 'normal' | 'high';
  ttl?: number;
  channelId?: string;
}

export interface ExpoTicketResult {
  ok: boolean;
  /** Token không còn hợp lệ → xoá đăng ký */
  gone: boolean;
  error?: string;
}

export interface ExpoPushSender {
  readonly kind: 'expo' | 'memory';
  send(messages: ExpoMessage[]): Promise<ExpoTicketResult[]>;
}

export const EXPO_PUSH_SENDER = Symbol('EXPO_PUSH_SENDER');

export type ExpoFetch = (url: string, init: { method: 'POST'; headers: Record<string, string>; body: string; timeoutMs: number }) => Promise<{ status: number; text(): Promise<string> }>;

const defaultExpoFetch: ExpoFetch = async (url, init) => {
  const res = await fetch(url, { method: init.method, headers: init.headers, body: init.body, signal: AbortSignal.timeout(init.timeoutMs) });
  return { status: res.status, text: () => res.text() };
};

const CHUNK = 100;

export class ExpoHttpPushSender implements ExpoPushSender {
  readonly kind = 'expo' as const;
  constructor(
    private readonly cfg: { url: string; accessToken?: string; timeoutMs: number },
    private readonly http: ExpoFetch = defaultExpoFetch,
  ) {}

  async send(messages: ExpoMessage[]): Promise<ExpoTicketResult[]> {
    const out: ExpoTicketResult[] = [];
    for (let i = 0; i < messages.length; i += CHUNK) out.push(...(await this.sendChunk(messages.slice(i, i + CHUNK))));
    return out;
  }

  private async sendChunk(chunk: ExpoMessage[]): Promise<ExpoTicketResult[]> {
    const headers: Record<string, string> = { accept: 'application/json', 'content-type': 'application/json' };
    if (this.cfg.accessToken) headers.authorization = `Bearer ${this.cfg.accessToken}`;
    let res: { status: number; text(): Promise<string> };
    try {
      res = await this.http(this.cfg.url, { method: 'POST', headers, body: JSON.stringify(chunk), timeoutMs: this.cfg.timeoutMs });
    } catch (err) {
      return chunk.map(() => ({ ok: false, gone: false, error: (err as Error).name || 'network' }));
    }
    let parsed: { data?: unknown; errors?: unknown } = {};
    try {
      parsed = JSON.parse(await res.text()) as typeof parsed;
    } catch {
      parsed = {};
    }
    const tickets = Array.isArray(parsed.data) ? (parsed.data as Array<{ status?: string; message?: string; details?: { error?: string } }>) : null;
    if (res.status >= 400 || !tickets) return chunk.map(() => ({ ok: false, gone: false, error: `http_${res.status}` }));
    return chunk.map((_, i) => {
      const t = tickets[i];
      if (t?.status === 'ok') return { ok: true, gone: false };
      const code = t?.details?.error ?? 'unknown';
      return { ok: false, gone: code === 'DeviceNotRegistered', error: code };
    });
  }
}

/** Sender giả (test/dev không có thiết bị): token chứa `Gone` → DeviceNotRegistered, `Fail` → lỗi tạm */
export class MemoryExpoPushSender implements ExpoPushSender {
  readonly kind = 'memory' as const;
  readonly sent: ExpoMessage[] = [];
  async send(messages: ExpoMessage[]): Promise<ExpoTicketResult[]> {
    return messages.map((m) => {
      if (m.to.includes('Gone')) return { ok: false, gone: true, error: 'DeviceNotRegistered' };
      if (m.to.includes('Fail')) return { ok: false, gone: false, error: 'MessageRateExceeded' };
      this.sent.push(m);
      return { ok: true, gone: false };
    });
  }
}
