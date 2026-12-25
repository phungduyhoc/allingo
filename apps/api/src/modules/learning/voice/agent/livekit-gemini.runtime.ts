import { voice, type JobContext } from '@livekit/agents';
import * as google from '@livekit/agents-plugin-google';
import type { VoiceRuntime, VoiceUsageDelta } from './voice-agent-runner.js';

/**
 * Runtime thật (ADR-0049): agent vào phòng LiveKit, chờ người học, mở phiên Gemini Live (`google.realtime.RealtimeModel`) qua
 * `voice.AgentSession` của LiveKit Agents – âm thanh hai chiều, ngắt lời tự nhiên. Không ghi âm, không lưu transcript; chỉ chuyển
 * số token (metrics `realtime_model_metrics`) cho runner. Phiên đóng khi người học rời phòng (RoomIO đóng session) hoặc lỗi.
 */
export class LivekitGeminiRuntime implements VoiceRuntime {
  private session: voice.AgentSession | null = null;
  private usageCb: ((u: VoiceUsageDelta) => void) | null = null;
  private closedCb: ((reason: 'participant_left' | 'error') => void) | null = null;
  private closing = false;

  constructor(
    private readonly ctx: JobContext,
    private readonly apiKey: string | undefined,
  ) {}

  onUsage(cb: (u: VoiceUsageDelta) => void): void {
    this.usageCb = cb;
  }

  onClosed(cb: (reason: 'participant_left' | 'error') => void): void {
    this.closedCb = cb;
  }

  async start(cfg: {
    instructions: string;
    modelId: string;
    voice: string;
    temperature: number | null;
    topP: number | null;
    language: string;
  }): Promise<void> {
    await this.ctx.connect();
    await this.ctx.waitForParticipant();
    const model = new google.realtime.RealtimeModel({
      instructions: cfg.instructions,
      model: cfg.modelId,
      voice: cfg.voice,
      apiKey: this.apiKey,
      language: cfg.language,
      ...(cfg.temperature !== null ? { temperature: cfg.temperature } : {}),
      ...(cfg.topP !== null ? { topP: cfg.topP } : {}),
    });
    const session = new voice.AgentSession({ llm: model });
    session.on(voice.AgentSessionEventTypes.MetricsCollected, (ev) => {
      const m = ev.metrics as {
        type?: string;
        inputTokens?: number;
        outputTokens?: number;
        inputTokenDetails?: { audioTokens?: number };
        outputTokenDetails?: { audioTokens?: number };
      };
      if (m.type !== 'realtime_model_metrics') return;
      this.usageCb?.({
        inputTokens: m.inputTokens ?? 0,
        outputTokens: m.outputTokens ?? 0,
        inputAudioTokens: m.inputTokenDetails?.audioTokens ?? 0,
        outputAudioTokens: m.outputTokenDetails?.audioTokens ?? 0,
      });
    });
    session.on(voice.AgentSessionEventTypes.Close, (ev) => {
      if (this.closing) return;
      this.closedCb?.((ev as { error?: unknown }).error ? 'error' : 'participant_left');
    });
    this.session = session;
    await session.start({ agent: new voice.Agent({ instructions: cfg.instructions }), room: this.ctx.room });
  }

  async reply(instructions: string): Promise<void> {
    this.session?.generateReply({ instructions });
  }

  async close(): Promise<void> {
    this.closing = true;
    await this.session?.close().catch(() => undefined);
    this.ctx.shutdown('voice_session_end');
  }
}
