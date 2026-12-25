import { billableMinutes, realtimeTokenInputSchema, sessionMaxSeconds, VOICE_JOIN_TTL_SECONDS, VOICE_SCENARIOS_BY_PROGRAM, type VoiceSession } from '@allingo/schemas/api/voice';
import type { BillingDeps, MockRouteDef } from './billing';

/** Phiên voice giả lập (không có âm thanh/model – web dùng MockVoiceRoom) */
export interface MockVoiceSession extends VoiceSession {
  user_id: string;
}

/** Hạn mức phút giả lập: Free 5, Pro 60 / tháng (khớp DEFAULT_QUOTAS) */
const FREE_MINUTES = 5;
const PRO_MINUTES = 60;

/**
 * Đợt 5 – route giả lập voice realtime: token (`provider = mock`, phiên bắt đầu ngay – không có webhook), kết thúc → phút làm tròn lên
 * theo thời gian thật từ lúc cấp, lịch sử; đồng ý giọng nói theo `state.consents` như presign giả lập (403 consent_required).
 */
export function voiceRoutes(d: Omit<BillingDeps, 'onOrderPaid'> & { isPro: (userId: string) => boolean; hasVoiceConsent: (userId: string) => boolean; voiceConsentVersion: string; usedMinutes: (userId: string) => number; addMinutes: (userId: string, minutes: number) => void }): MockRouteDef[] {
  const { state, persist, route, json, error, uuid, nowIso, requireUser } = d;
  const store = () => (state.voice ??= {});
  const mine = (userId: string) => Object.values(store()).filter((s) => s.user_id === userId);
  const limitOf = (userId: string) => (d.isPro(userId) ? PRO_MINUTES : FREE_MINUTES);
  const dto = ({ user_id: _u, ...s }: MockVoiceSession): VoiceSession => s;

  return [
    route('POST', '/ai/realtime/token', ({ body }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      if (u.is_guest) return error(403, 'forbidden', 'Guest accounts cannot use voice conversations', { reason: 'guest_not_allowed' });
      const parsed = realtimeTokenInputSchema.safeParse(body);
      if (!parsed.success) return error(400, 'validation_failed', 'Invalid body');
      if (!d.hasVoiceConsent(u.id)) return error(403, 'consent_required', 'Consent is required for this operation', { consent: 'voice_processing', version: d.voiceConsentVersion, document: 'voice_consent' });
      const limit = limitOf(u.id);
      const remaining = Math.max(0, limit - d.usedMinutes(u.id));
      const max = sessionMaxSeconds(parsed.data.scenario, remaining);
      if (max <= 0) return error(429, 'quota_exceeded', 'Quota exceeded', { quota: { feature: 'voice_minutes', period: 'month', limit, used: limit, remaining: 0 }, feature: 'voice_minutes', upgrade: true });
      if (!(VOICE_SCENARIOS_BY_PROGRAM[parsed.data.program] ?? []).includes(parsed.data.scenario)) return error(400, 'validation_failed', 'Scenario unavailable', { reason: 'scenario_unavailable' });
      const open = mine(u.id).find((s) => s.status === 'active' || s.status === 'created');
      if (open) return error(409, 'conflict', 'Another voice session is still open', { reason: 'session_open', session_id: open.id });
      const id = uuid();
      const now = nowIso();
      store()[id] = { id, user_id: u.id, program: parsed.data.program, scenario: parsed.data.scenario, status: 'active', provider: 'mock', max_seconds: max, started_at: now, ended_at: null, billed_seconds: null, billed_minutes: null, end_reason: null, created_at: now };
      persist();
      return json(201, { session_id: id, room: `allingo-rt-${id}`, token: `mock.${id}`, url: '', provider: 'mock', max_seconds: max, expires_at: new Date(Date.now() + VOICE_JOIN_TTL_SECONDS * 1000).toISOString(), scenario: parsed.data.scenario, minutes_remaining: remaining });
    }),
    route('POST', '/ai/realtime/sessions/{sessionId}/end', ({ params }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const s = store()[params.sessionId!];
      if (!s || s.user_id !== u.id) return error(404, 'not_found', 'voice_session not found', { entity: 'voice_session' });
      if (s.status === 'active') {
        const bill = billableMinutes((Date.now() - Date.parse(s.started_at!)) / 1000, s.max_seconds);
        Object.assign(s, { status: 'ended', ended_at: nowIso(), billed_seconds: bill.seconds, billed_minutes: bill.minutes, end_reason: 'client' });
        if (bill.minutes > 0) d.addMinutes(u.id, bill.minutes);
        persist();
      }
      return json(200, dto(s));
    }),
    route('GET', '/me/voice-sessions', ({ url }) => {
      const u = requireUser();
      if (u instanceof Response) return u;
      const limit = Math.min(50, Number(url.searchParams.get('limit') ?? 20) || 20);
      const all = mine(u.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
      return json(200, { data: all.slice(0, limit).map(dto), next_cursor: all.length > limit ? all[limit - 1]!.created_at : null });
    }),
  ];
}
