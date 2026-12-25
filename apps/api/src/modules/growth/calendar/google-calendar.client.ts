import { randomBytes } from 'node:crypto';
import type { Env } from '../../../config/env.js';
import { getLogger } from '../../../shared/telemetry/logger.js';

/** Token DI của client Google Calendar (thật hoặc giả lập) */
export const GOOGLE_CALENDAR_CLIENT = Symbol('GOOGLE_CALENDAR_CLIENT');

export interface GoogleTokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string | null;
  /** Scope thực sự được cấp (Google cho người dùng bỏ tích từng quyền) */
  scope: string;
}

export interface CalendarEventTime {
  /** Giờ địa phương `YYYY-MM-DDTHH:MM:00` (không offset) – Google hiểu theo `timeZone` */
  dateTime: string;
  timeZone: string;
}

export interface CalendarEventInput {
  /** base32hex (0-9a-v), 5–1024 ký tự – định danh xác định theo (chương trình, ngày) để upsert idempotent */
  id: string;
  summary: string;
  description: string;
  start: CalendarEventTime;
  end: CalendarEventTime;
  source?: { title: string; url: string };
}

/** Lỗi gọi Google (mạng, 5xx, 4xx không mong đợi) – job thử lại */
export class GoogleApiError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
  ) {
    super(`google api ${status} ${reason}`);
  }
}
/** Refresh token hết hiệu lực (`invalid_grant`) – người dùng thu hồi quyền hoặc token hết hạn → cần kết nối lại */
export class TokenRevokedError extends Error {}
/** Lịch phụ "Allingo" đã bị người dùng xoá ở Google → tạo lại */
export class CalendarMissingError extends Error {}
/** Đổi code lỗi (code sai/hết hạn/đã dùng, redirect_uri lệch) */
export class OAuthExchangeError extends Error {}

export interface GoogleCalendarClient {
  readonly mocked: boolean;
  exchangeCode(code: string, redirectUri: string): Promise<GoogleTokens>;
  refresh(refreshToken: string): Promise<{ accessToken: string; expiresIn: number }>;
  revoke(token: string): Promise<void>;
  createCalendar(
    accessToken: string,
    input: { summary: string; description: string; timeZone: string },
  ): Promise<string>;
  /** 404/410 coi như đã xoá */
  deleteCalendar(accessToken: string, calendarId: string): Promise<void>;
  /** Cập nhật sự kiện theo id (khôi phục cả sự kiện đã huỷ); chưa có → tạo mới với id đó */
  upsertEvent(accessToken: string, calendarId: string, event: CalendarEventInput): Promise<void>;
  /** 404/410 coi như đã xoá */
  deleteEvent(accessToken: string, calendarId: string, eventId: string): Promise<void>;
}

const TIMEOUT_MS = 8_000;

/**
 * Client HTTP tối giản cho OAuth 2.0 + Calendar API v3 (không kéo googleapis SDK – chỉ 7 lời gọi). Chỉ gửi sang Google nội dung
 * lịch học (tiêu đề/thời lượng nhiệm vụ) mà người dùng chủ động đồng bộ; không gửi email/SĐT/user_id. Không log token/phản hồi.
 */
export class HttpGoogleCalendarClient implements GoogleCalendarClient {
  readonly mocked = false;
  private readonly logger = getLogger({ component: 'growth.gcal.http' });

  constructor(
    private readonly env: Pick<
      Env,
      | 'GOOGLE_CLIENT_ID'
      | 'GOOGLE_CLIENT_SECRET'
      | 'GOOGLE_OAUTH_TOKEN_URL'
      | 'GOOGLE_OAUTH_REVOKE_URL'
      | 'GOOGLE_CALENDAR_API_URL'
    >,
  ) {}

  private async tokenRequest(form: Record<string, string>): Promise<Record<string, unknown>> {
    const body = new URLSearchParams({
      client_id: this.env.GOOGLE_CLIENT_ID ?? '',
      client_secret: this.env.GOOGLE_CLIENT_SECRET ?? '',
      ...form,
    });
    let res: Response;
    try {
      res = await fetch(this.env.GOOGLE_OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      throw new GoogleApiError(0, (err as Error).name || 'network');
    }
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok) return json;
    const error = typeof json.error === 'string' ? json.error : 'unknown';
    if (error === 'invalid_grant')
      throw form.grant_type === 'refresh_token'
        ? new TokenRevokedError('invalid_grant')
        : new OAuthExchangeError('invalid_grant');
    if (res.status >= 400 && res.status < 500 && form.grant_type === 'authorization_code')
      throw new OAuthExchangeError(error);
    throw new GoogleApiError(res.status, error);
  }

  async exchangeCode(code: string, redirectUri: string): Promise<GoogleTokens> {
    const j = await this.tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
    if (typeof j.access_token !== 'string') throw new OAuthExchangeError('no_access_token');
    return {
      accessToken: j.access_token,
      expiresIn: Number(j.expires_in ?? 3600),
      refreshToken: typeof j.refresh_token === 'string' ? j.refresh_token : null,
      scope: typeof j.scope === 'string' ? j.scope : '',
    };
  }

  async refresh(refreshToken: string): Promise<{ accessToken: string; expiresIn: number }> {
    const j = await this.tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
    if (typeof j.access_token !== 'string') throw new GoogleApiError(502, 'no_access_token');
    return { accessToken: j.access_token, expiresIn: Number(j.expires_in ?? 3600) };
  }

  async revoke(token: string): Promise<void> {
    try {
      const res = await fetch(this.env.GOOGLE_OAUTH_REVOKE_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      // 400 = token đã hết hiệu lực – coi như đã thu hồi
      if (!res.ok && res.status !== 400) this.logger.warn({ status: res.status }, 'google token revoke failed');
    } catch (err) {
      this.logger.warn({ err: (err as Error).name }, 'google token revoke failed');
    }
  }

  private async api(
    method: string,
    path: string,
    accessToken: string,
    body?: unknown,
  ): Promise<{ status: number; json: Record<string, unknown> }> {
    let res: Response;
    try {
      res = await fetch(`${this.env.GOOGLE_CALENDAR_API_URL.replace(/\/$/, '')}${path}`, {
        method,
        headers: { authorization: `Bearer ${accessToken}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      throw new GoogleApiError(0, (err as Error).name || 'network');
    }
    const json = res.status === 204 ? {} : ((await res.json().catch(() => ({}))) as Record<string, unknown>);
    return { status: res.status, json };
  }

  private fail(status: number, json: Record<string, unknown>): never {
    const err = json.error as { errors?: Array<{ reason?: string }>; status?: string } | undefined;
    if (status === 401) throw new TokenRevokedError('unauthorized');
    throw new GoogleApiError(status, err?.errors?.[0]?.reason ?? err?.status ?? 'error');
  }

  async createCalendar(
    accessToken: string,
    input: { summary: string; description: string; timeZone: string },
  ): Promise<string> {
    const r = await this.api('POST', '/calendars', accessToken, input);
    if (r.status >= 300 || typeof r.json.id !== 'string') this.fail(r.status, r.json);
    return r.json.id;
  }

  async deleteCalendar(accessToken: string, calendarId: string): Promise<void> {
    const r = await this.api('DELETE', `/calendars/${encodeURIComponent(calendarId)}`, accessToken);
    if (r.status >= 300 && r.status !== 404 && r.status !== 410) this.fail(r.status, r.json);
  }

  async upsertEvent(accessToken: string, calendarId: string, event: CalendarEventInput): Promise<void> {
    const cal = encodeURIComponent(calendarId);
    const body = {
      ...event,
      status: 'confirmed',
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }] },
      extendedProperties: { private: { allingo: '1' } },
    };
    const put = await this.api('PUT', `/calendars/${cal}/events/${encodeURIComponent(event.id)}`, accessToken, body);
    if (put.status < 300) return;
    if (put.status !== 404) this.fail(put.status, put.json);
    const post = await this.api('POST', `/calendars/${cal}/events`, accessToken, body);
    if (post.status < 300) return;
    // Lịch không còn → 404 khi tạo sự kiện
    if (post.status === 404) throw new CalendarMissingError(calendarId);
    // Trùng id (chạy song song) → cập nhật lại
    if (post.status === 409) {
      const again = await this.api(
        'PUT',
        `/calendars/${cal}/events/${encodeURIComponent(event.id)}`,
        accessToken,
        body,
      );
      if (again.status < 300) return;
      this.fail(again.status, again.json);
    }
    this.fail(post.status, post.json);
  }

  async deleteEvent(accessToken: string, calendarId: string, eventId: string): Promise<void> {
    const r = await this.api(
      'DELETE',
      `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
      accessToken,
    );
    if (r.status >= 300 && r.status !== 404 && r.status !== 410) this.fail(r.status, r.json);
  }
}

interface MemoryCalendar {
  summary: string;
  timeZone: string;
  events: Map<string, CalendarEventInput>;
}

/**
 * Giả lập Google trong process (dev/test, GOOGLE_CALENDAR_MODE=mock hoặc auto thiếu client id): code `mock_*` đổi được token,
 * `mock_no_scope` → thiếu scope, `mock_no_refresh` → không có refresh token, `mock_bad` → code sai. Test đọc trạng thái qua
 * `calendars` / `revokeAllTokens()` / `failNext()`.
 */
export class MemoryGoogleCalendarClient implements GoogleCalendarClient {
  readonly mocked = true;
  readonly calendars = new Map<string, MemoryCalendar>();
  private readonly refreshTokens = new Set<string>();
  private readonly accessTokens = new Set<string>();
  readonly revoked: string[] = [];
  private failures = 0;
  calls = 0;

  constructor(private readonly scope: string) {}

  /** Test: n lời gọi Calendar API kế tiếp trả lỗi 503 */
  failNext(n = 1): void {
    this.failures = n;
  }

  /** Test: người dùng thu hồi quyền ở Google → refresh `invalid_grant`, access token 401 */
  revokeAllTokens(): void {
    this.refreshTokens.clear();
    this.accessTokens.clear();
  }

  /** Test: hết hạn access token hiện có (buộc refresh) */
  expireAccessTokens(): void {
    this.accessTokens.clear();
  }

  private token(prefix: string): string {
    return `${prefix}_${randomBytes(12).toString('base64url')}`;
  }

  private check(accessToken: string): void {
    this.calls++;
    if (this.failures > 0) {
      this.failures--;
      throw new GoogleApiError(503, 'backendError');
    }
    if (!this.accessTokens.has(accessToken)) throw new TokenRevokedError('unauthorized');
  }

  async exchangeCode(code: string): Promise<GoogleTokens> {
    if (!code.startsWith('mock_') || code === 'mock_bad') throw new OAuthExchangeError('invalid_grant');
    const accessToken = this.token('mat');
    this.accessTokens.add(accessToken);
    const refreshToken = code === 'mock_no_refresh' ? null : this.token('mrt');
    if (refreshToken) this.refreshTokens.add(refreshToken);
    return {
      accessToken,
      expiresIn: 3600,
      refreshToken,
      scope: code === 'mock_no_scope' ? 'openid' : `openid ${this.scope}`,
    };
  }

  async refresh(refreshToken: string): Promise<{ accessToken: string; expiresIn: number }> {
    if (!this.refreshTokens.has(refreshToken)) throw new TokenRevokedError('invalid_grant');
    const accessToken = this.token('mat');
    this.accessTokens.add(accessToken);
    return { accessToken, expiresIn: 3600 };
  }

  async revoke(token: string): Promise<void> {
    this.revoked.push(token);
    this.refreshTokens.delete(token);
    this.accessTokens.delete(token);
  }

  async createCalendar(
    accessToken: string,
    input: { summary: string; description: string; timeZone: string },
  ): Promise<string> {
    this.check(accessToken);
    const id = `${randomBytes(8).toString('hex')}@group.calendar.google.com`;
    this.calendars.set(id, { summary: input.summary, timeZone: input.timeZone, events: new Map() });
    return id;
  }

  async deleteCalendar(accessToken: string, calendarId: string): Promise<void> {
    this.check(accessToken);
    this.calendars.delete(calendarId);
  }

  async upsertEvent(accessToken: string, calendarId: string, event: CalendarEventInput): Promise<void> {
    this.check(accessToken);
    const cal = this.calendars.get(calendarId);
    if (!cal) throw new CalendarMissingError(calendarId);
    cal.events.set(event.id, structuredClone(event));
  }

  async deleteEvent(accessToken: string, calendarId: string, eventId: string): Promise<void> {
    this.check(accessToken);
    this.calendars.get(calendarId)?.events.delete(eventId);
  }
}

export type CalendarMode = 'google' | 'mock' | 'off';

/** auto: đủ GOOGLE_CLIENT_ID + SECRET → Google; thiếu → giả lập (không phải production) hoặc tắt (production) */
export function calendarModeOf(
  env: Pick<Env, 'GOOGLE_CALENDAR_MODE' | 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET' | 'APP_ENV'>,
): CalendarMode {
  if (env.GOOGLE_CALENDAR_MODE === 'off') return 'off';
  if (env.GOOGLE_CALENDAR_MODE === 'mock') return env.APP_ENV === 'production' ? 'off' : 'mock';
  const configured = !!env.GOOGLE_CLIENT_ID && !!env.GOOGLE_CLIENT_SECRET;
  if (env.GOOGLE_CALENDAR_MODE === 'google') return configured ? 'google' : 'off';
  if (configured) return 'google';
  return env.APP_ENV === 'production' ? 'off' : 'mock';
}

export function createGoogleCalendarClient(env: Env): GoogleCalendarClient | null {
  const mode = calendarModeOf(env);
  if (mode === 'off') return null;
  return mode === 'google'
    ? new HttpGoogleCalendarClient(env)
    : new MemoryGoogleCalendarClient(env.GOOGLE_CALENDAR_SCOPE);
}
