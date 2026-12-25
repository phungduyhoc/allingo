import { ApiError, unwrap } from '@allingo/api-client';
import { realtimeTokenSchema, voiceSessionSchema, type RealtimeToken, type RealtimeTokenInput, type VoiceSession } from '@allingo/schemas/api/voice';
import { getApi } from './api';
import { pageOf, parseOr } from './zod-parse';
import type { Page } from './types';

/** Đợt 5 (ADR-0049) – voice realtime: cấp token phòng, kết thúc phiên, lịch sử phiên */
export type { RealtimeToken, VoiceSession };

export const voiceKeys = { sessions: ['me', 'voice-sessions'] as const };

export async function issueVoiceToken(input: RealtimeTokenInput): Promise<RealtimeToken> {
  return parseOr(realtimeTokenSchema, unwrap(await getApi().POST('/ai/realtime/token', { body: input })));
}

export async function endVoiceSession(sessionId: string): Promise<VoiceSession> {
  return parseOr(voiceSessionSchema, unwrap(await getApi().POST('/ai/realtime/sessions/{sessionId}/end', { params: { path: { sessionId } } })));
}

export async function getVoiceSessions(limit = 5): Promise<Page<VoiceSession>> {
  return pageOf(voiceSessionSchema, unwrap(await getApi().GET('/me/voice-sessions', { params: { query: { limit } } })));
}

/** Khoá lỗi: `details.reason` (scenario_unavailable, session_open…) hoặc mã lỗi (consent_required, quota_exceeded…) */
export function voiceErrorKey(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const reason = (err.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' ? reason : err.code;
}

/** Phiên đang mở (409 session_open) – id để người học kết thúc phiên cũ */
export function openSessionIdOf(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as { reason?: string; session_id?: string };
  return d.reason === 'session_open' && typeof d.session_id === 'string' ? d.session_id : null;
}
