/**
 * Đợt 5 – kiểm khói tiến trình agent giọng nói (không cần LiveKit/Gemini): nạp @livekit/agents + plugin Google, dựng Nest context
 * VoiceAgentModule (DI đủ), nạp module agent (defineAgent). `pnpm --filter @allingo/api voice:smoke`
 */
import 'reflect-metadata';

const agents = await import('@livekit/agents');
const google = await import('@livekit/agents-plugin-google');
console.log(
  'livekit agents ok:',
  typeof agents.defineAgent,
  typeof agents.voice.AgentSession,
  'google realtime:',
  typeof google.realtime.RealtimeModel,
);

const { NestFactory } = await import('@nestjs/core');
const { VoiceAgentModule } = await import('../src/voice-agent/voice-agent.module.js');
const { VoiceSessionsService } = await import('../src/modules/learning/index.js');
const app = await NestFactory.createApplicationContext(VoiceAgentModule, { logger: false });
const svc = app.get(VoiceSessionsService);
console.log(
  'nest context ok:',
  typeof svc.agentContext,
  'provider:',
  (() => {
    try {
      return svc.provider.kind;
    } catch {
      return 'off';
    }
  })(),
);
const mod = await import('../src/voice-agent.js');
console.log('agent definition ok:', typeof mod.default.entry, typeof mod.default.prewarm);
await app.close();
process.exit(0);
