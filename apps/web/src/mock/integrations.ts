import { CALENDAR_SYNC_WINDOW_DAYS, calendarConnectInputSchema, type CalendarIntegration } from '@allingo/schemas/api/growth';
import type { BillingDeps, MockRouteDef } from './billing';

/** Bản ghi tích hợp Google Calendar giả lập (không có token – như API thật không bao giờ trả token) */
export interface MockCalendarIntegration {
  status: 'active' | 'error' | 'revoked';
  connected_at: string;
  last_synced_at: string | null;
  synced_events: number;
  last_error: string | null;
}

/** Số ngày học giả lập trong cửa sổ đồng bộ (Free: tuần hiện tại) */
const MOCK_EVENTS = 7;
const stateFor = (userId: string) => `mockstate_${userId}`;

/**
 * Đợt 5 – route giả lập Google Calendar: `authorize` trả URL tương đối tới route callback web (`code=mock_web`, state gắn
 * người dùng) → trang Cài đặt → Tích hợp gửi code lên `POST /integrations/google-calendar`. `code=mock_no_scope` → 400
 * `scope_missing`; state của người khác → 400 `invalid_state`. Khách → 403.
 */
export function integrationRoutes(d: Omit<BillingDeps, 'onOrderPaid'>): MockRouteDef[] {
  const { state, persist, route, json, error, nowIso, requireUser } = d;
  const store = () => (state.calendar ??= {});
  const dto = (userId: string): CalendarIntegration => {
    const r = store()[userId];
    return {
      provider: 'google_calendar',
      available: true,
      connected: !!r,
      status: r?.status ?? null,
      calendar_name: r ? 'Allingo' : null,
      connected_at: r?.connected_at ?? null,
      last_synced_at: r?.last_synced_at ?? null,
      synced_events: r?.synced_events ?? 0,
      window_days: CALENDAR_SYNC_WINDOW_DAYS,
      last_error: r?.last_error ?? null,
      mock: true,
    };
  };
  const registered = () => {
    const u = requireUser();
    if (u instanceof Response) return u;
    if (u.is_guest) return error(403, 'forbidden', 'Guest accounts cannot connect Google Calendar', { reason: 'guest_not_allowed' });
    return u;
  };

  return [
    route('GET', '/integrations/google-calendar', () => {
      const u = requireUser();
      if (u instanceof Response) return u;
      return json(200, dto(u.id));
    }),
    route('POST', '/integrations/google-calendar/authorize', () => {
      const u = registered();
      if (u instanceof Response) return u;
      const st = stateFor(u.id);
      return json(200, { authorize_url: `/api/integrations/google-calendar/callback?code=mock_web&state=${st}`, state: st, expires_at: new Date(Date.now() + 600_000).toISOString() });
    }),
    route('POST', '/integrations/google-calendar', ({ body }) => {
      const u = registered();
      if (u instanceof Response) return u;
      const parsed = calendarConnectInputSchema.safeParse(body);
      if (!parsed.success) return error(400, 'validation_failed', 'Invalid body');
      if (parsed.data.state !== stateFor(u.id)) return error(400, 'validation_failed', 'Google Calendar connection failed', { reason: 'invalid_state' });
      if (parsed.data.code === 'mock_no_scope') return error(400, 'validation_failed', 'Google Calendar connection failed', { reason: 'scope_missing' });
      const now = nowIso();
      store()[u.id] = { status: 'active', connected_at: store()[u.id]?.connected_at ?? now, last_synced_at: now, synced_events: MOCK_EVENTS, last_error: null };
      persist();
      return json(200, dto(u.id));
    }),
    route('POST', '/integrations/google-calendar/sync', () => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const r = store()[u.id];
      if (!r) return error(404, 'not_found', 'integration not found', { entity: 'integration' });
      if (r.status === 'revoked') return error(409, 'conflict', 'Google Calendar access was revoked – reconnect', { reason: 'reconnect_required' });
      r.last_synced_at = nowIso();
      r.status = 'active';
      r.last_error = null;
      persist();
      return json(202, { job_id: `calendar.sync__${u.id}`, status: 'completed' });
    }),
    route('DELETE', '/integrations/google-calendar', () => {
      const u = requireUser();
      if (u instanceof Response) return u;
      delete store()[u.id];
      persist();
      return new Response(null, { status: 204 });
    }),
  ];
}
