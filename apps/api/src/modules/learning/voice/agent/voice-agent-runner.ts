import { VOICE_WRAP_UP_SECONDS, type VoiceEndReason } from '@allingo/schemas';
import type { VoiceAgentContext } from '../voice-sessions.service.js';

/** Cổng tới dữ liệu phiên (VoiceSessionsService) – tách để chạy thử runner với bản giả */
export interface VoiceSessionsPort {
  agentContext(sessionId: string, topic: string | null): Promise<VoiceAgentContext | null>;
  markActive(sessionId: string): Promise<boolean>;
  recordUsage(sessionId: string, usage: Record<string, number>): Promise<void>;
  finalize(sessionId: string, reason: VoiceEndReason): Promise<unknown>;
}

export interface VoiceUsageDelta {
  inputTokens: number;
  outputTokens: number;
  inputAudioTokens?: number;
  outputAudioTokens?: number;
}

/** Runtime realtime (LiveKit + Gemini Live ở production; bản giả trong test) */
export interface VoiceRuntime {
  start(cfg: {
    instructions: string;
    modelId: string;
    voice: string;
    temperature: number | null;
    topP: number | null;
    language: string;
  }): Promise<void>;
  /** Yêu cầu model nói theo chỉ dẫn (câu mở đầu, nhắc sắp hết giờ) */
  reply(instructions: string): Promise<void>;
  onUsage(cb: (u: VoiceUsageDelta) => void): void;
  /** Phiên kết thúc từ phía runtime: người học rời phòng, lỗi model/mạng */
  onClosed(cb: (reason: 'participant_left' | 'error') => void): void;
  close(): Promise<void>;
}

export interface TimerApi {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** Chỉ dẫn hệ thống khi sắp hết giờ – prompt `realtime_tutor` (mục TIME) định nghĩa cách phản hồi tín hiệu này */
export const WRAP_UP_SIGNAL = 'SYSTEM: time is almost up – wrap up now as instructed.';

/** metadata dispatch `{session_id, topic?}` (token LiveKit) → giá trị đã kiểm */
export function parseDispatchMetadata(
  raw: string | undefined | null,
): { sessionId: string; topic: string | null } | null {
  try {
    const m = JSON.parse(raw ?? '') as { session_id?: unknown; topic?: unknown };
    if (typeof m.session_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(m.session_id)) return null;
    return {
      sessionId: m.session_id,
      topic: typeof m.topic === 'string' && m.topic.trim() ? m.topic.trim().slice(0, 80) : null,
    };
  } catch {
    return null;
  }
}

/**
 * Điều khiển một phiên voice của agent (thuần – không phụ thuộc LiveKit): đọc ngữ cảnh + prompt đã render, khởi động model, đánh dấu
 * active, nói câu mở đầu, nhắc sắp hết giờ trước VOICE_WRAP_UP_SECONDS, dừng cứng ở max_seconds; cộng dồn token và báo định kỳ;
 * kết thúc đúng một lần với lý do: time_limit | participant_left | agent_error. Phút tính ở VoiceSessionsService.finalize.
 */
export class VoiceAgentRunner {
  private finished = false;
  private readonly totals = { input_tokens: 0, output_tokens: 0, input_audio_tokens: 0, output_audio_tokens: 0 };
  private flushHandle: unknown = null;
  private readonly handles: unknown[] = [];

  constructor(
    private readonly port: VoiceSessionsPort,
    private readonly runtime: VoiceRuntime,
    private readonly timers: TimerApi = {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
    },
    private readonly usageFlushMs = 15_000,
  ) {}

  async run(metadata: string | undefined | null): Promise<{ ok: boolean; reason: string; sessionId?: string }> {
    const meta = parseDispatchMetadata(metadata);
    if (!meta) return { ok: false, reason: 'bad_metadata' };
    const ctx = await this.port.agentContext(meta.sessionId, meta.topic);
    if (!ctx) return { ok: false, reason: 'session_unavailable', sessionId: meta.sessionId };
    let resolveDone!: (r: { ok: boolean; reason: string; sessionId: string }) => void;
    const done = new Promise<{ ok: boolean; reason: string; sessionId: string }>((r) => (resolveDone = r));
    const finish = async (reason: VoiceEndReason) => {
      if (this.finished) return;
      this.finished = true;
      for (const h of this.handles) this.timers.clearTimeout(h);
      if (this.flushHandle) this.timers.clearTimeout(this.flushHandle);
      await this.flush(ctx).catch(() => undefined);
      await this.port.finalize(ctx.sessionId, reason).catch(() => undefined);
      await this.runtime.close().catch(() => undefined);
      resolveDone({ ok: reason !== 'agent_error', reason, sessionId: ctx.sessionId });
    };
    this.runtime.onUsage((u) => {
      this.totals.input_tokens += u.inputTokens || 0;
      this.totals.output_tokens += u.outputTokens || 0;
      this.totals.input_audio_tokens += u.inputAudioTokens || 0;
      this.totals.output_audio_tokens += u.outputAudioTokens || 0;
      if (!this.flushHandle) this.flushHandle = this.timers.setTimeout(() => void this.flush(ctx), this.usageFlushMs);
    });
    this.runtime.onClosed((why) => void finish(why === 'participant_left' ? 'participant_left' : 'agent_error'));
    try {
      await this.runtime.start({
        instructions: ctx.instructions,
        modelId: ctx.modelId,
        voice: ctx.voice,
        temperature: ctx.temperature,
        topP: ctx.topP,
        language: ctx.language,
      });
      await this.port.markActive(ctx.sessionId);
      await this.runtime.reply(ctx.opening);
    } catch {
      await finish('agent_error');
      return done;
    }
    const wrapAt = Math.max(0, ctx.maxSeconds - VOICE_WRAP_UP_SECONDS) * 1000;
    if (ctx.maxSeconds > VOICE_WRAP_UP_SECONDS)
      this.handles.push(
        this.timers.setTimeout(() => void this.runtime.reply(WRAP_UP_SIGNAL).catch(() => undefined), wrapAt),
      );
    this.handles.push(this.timers.setTimeout(() => void finish('time_limit'), ctx.maxSeconds * 1000));
    return done;
  }

  /** Báo usage cộng dồn (giá trị tổng – ghi đè khoá) để VoiceSessionsService ghi chi phí khi kết thúc */
  private async flush(ctx: VoiceAgentContext): Promise<void> {
    this.flushHandle = null;
    await this.port.recordUsage(ctx.sessionId, { ...this.totals });
  }
}
