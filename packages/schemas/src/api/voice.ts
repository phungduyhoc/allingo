import { z } from 'zod';
import { programCodeSchema, uuidSchema } from '../common.js';

/**
 * DTO voice realtime v1.1 – Đợt 5 (ADR-0049): hội thoại giọng nói thời gian thực qua phòng WebRTC LiveKit, agent Allingo nói chuyện
 * bằng Gemini Live; hạn mức `voice_minutes` (phút/tháng). Hợp đồng: docs/spec/allingo-openapi.yaml (`/ai/realtime/*`,
 * `/me/voice-sessions`, `/webhooks/livekit`).
 */

export const VOICE_SCENARIOS = ['free_talk', 'ielts_part1', 'ielts_part2', 'ielts_part3', 'toeic_q11', 'mock_examiner'] as const;
export type VoiceScenario = (typeof VOICE_SCENARIOS)[number];

/** Kịch bản dùng được theo chương trình (server kiểm – 400 `scenario_unavailable`) */
export const VOICE_SCENARIOS_BY_PROGRAM: Readonly<Record<string, readonly VoiceScenario[]>> = {
  ielts: ['free_talk', 'ielts_part1', 'ielts_part2', 'ielts_part3', 'mock_examiner'],
  toeic: ['free_talk', 'toeic_q11'],
  jlpt: ['free_talk'],
  hsk: ['free_talk'],
};

/** Trần thời lượng một phiên theo kịch bản (giây) – max_seconds = min(trần, phút còn lại × 60) (A372) */
export const VOICE_SCENARIO_MAX_SECONDS: Readonly<Record<VoiceScenario, number>> = {
  free_talk: 600,
  ielts_part1: 330,
  ielts_part2: 300,
  ielts_part3: 330,
  toeic_q11: 180,
  mock_examiner: 900,
};

/** Hạn vào phòng sau khi cấp token (giây) – quá hạn chưa vào → phiên expired, không tính phút */
export const VOICE_JOIN_TTL_SECONDS = 120;
/** Agent nhắc sắp hết giờ trước khi chạm max_seconds (giây) */
export const VOICE_WRAP_UP_SECONDS = 30;
/** Tên agent LiveKit (dispatch theo tên trong token) */
export const VOICE_AGENT_NAME = 'allingo-voice';

export const VOICE_SESSION_STATUSES = ['created', 'active', 'ended', 'expired', 'failed'] as const;
export type VoiceSessionStatus = (typeof VOICE_SESSION_STATUSES)[number];
export const VOICE_END_REASONS = ['client', 'participant_left', 'room_finished', 'time_limit', 'agent_error', 'expired'] as const;
export type VoiceEndReason = (typeof VOICE_END_REASONS)[number];
export const VOICE_PROVIDERS = ['livekit', 'mock'] as const;
export type VoiceProvider = (typeof VOICE_PROVIDERS)[number];

export const realtimeTokenInputSchema = z.object({
  program: programCodeSchema,
  scenario: z.enum(VOICE_SCENARIOS),
  topic: z.string().trim().max(80).nullable().optional(),
});
export type RealtimeTokenInput = z.infer<typeof realtimeTokenInputSchema>;

export const realtimeTokenSchema = z.object({
  session_id: uuidSchema,
  room: z.string(),
  token: z.string(),
  url: z.string(),
  provider: z.enum(VOICE_PROVIDERS),
  max_seconds: z.number().int(),
  expires_at: z.iso.datetime({ offset: true }),
  scenario: z.string(),
  minutes_remaining: z.number().int().nullable(),
});
export type RealtimeToken = z.infer<typeof realtimeTokenSchema>;

export const voiceSessionSchema = z.object({
  id: uuidSchema,
  program: z.string(),
  scenario: z.string(),
  status: z.enum(VOICE_SESSION_STATUSES),
  provider: z.enum(VOICE_PROVIDERS),
  max_seconds: z.number().int(),
  started_at: z.iso.datetime({ offset: true }).nullable(),
  ended_at: z.iso.datetime({ offset: true }).nullable(),
  billed_seconds: z.number().int().nullable(),
  billed_minutes: z.number().int().nullable(),
  end_reason: z.enum(VOICE_END_REASONS).nullable(),
  created_at: z.iso.datetime({ offset: true }),
});
export type VoiceSession = z.infer<typeof voiceSessionSchema>;

/** Phút tính cho một phiên: làm tròn lên phút, không quá max_seconds; < 5 giây (vào rồi thoát ngay) → 0 (A373) */
export function billableMinutes(seconds: number, maxSeconds: number): { seconds: number; minutes: number } {
  const s = Math.max(0, Math.min(Math.round(seconds), maxSeconds));
  return { seconds: s, minutes: s < 5 ? 0 : Math.ceil(s / 60) };
}

/** max_seconds của phiên mới; phút còn lại null = không giới hạn; < 1 phút → 0 (không cấp phiên) */
export function sessionMaxSeconds(scenario: VoiceScenario, minutesRemaining: number | null): number {
  const cap = VOICE_SCENARIO_MAX_SECONDS[scenario];
  if (minutesRemaining === null) return cap;
  return minutesRemaining < 1 ? 0 : Math.min(cap, minutesRemaining * 60);
}
