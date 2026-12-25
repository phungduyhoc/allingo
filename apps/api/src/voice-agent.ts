import 'reflect-metadata';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { INestApplicationContext } from '@nestjs/common';
import { cli, defineAgent, ServerOptions, type JobContext, type JobProcess } from '@livekit/agents';
import { VOICE_AGENT_NAME } from '@allingo/schemas';
import { loadEnv } from './config/env.js';

/**
 * Đợt 5 (ADR-0049) – tiến trình agent giọng nói "allingo-voice" (LiveKit Agents, worker tách khỏi API/worker BullMQ):
 *   node dist/voice-agent.js start      (production)    ·    pnpm --filter @allingo/api dev:voice-agent  (dev, cần LiveKit)
 * Mỗi phòng `allingo-rt-<session_id>` được LiveKit dispatch theo tên agent (token người học mang roomConfig.agents). Tiến trình con
 * prewarm một Nest context (DB, prompt registry, quota) rồi chạy VoiceAgentRunner với runtime LiveKit + Gemini Live.
 */
const env = loadEnv();

type ProcData = { app?: INestApplicationContext };

async function boot(): Promise<INestApplicationContext> {
  const { NestFactory } = await import('@nestjs/core');
  const { VoiceAgentModule } = await import('./voice-agent/voice-agent.module.js');
  const { createRootLogger, PinoNestLogger } = await import('./shared/telemetry/logger.js');
  return NestFactory.createApplicationContext(VoiceAgentModule, {
    logger: new PinoNestLogger(createRootLogger(env, 'allingo-voice-agent')),
  });
}

export default defineAgent<ProcData>({
  prewarm: async (proc: JobProcess<ProcData>) => {
    proc.userData.app = await boot();
  },
  entry: async (ctx: JobContext<ProcData>) => {
    const app = ctx.proc.userData.app ?? (ctx.proc.userData.app = await boot());
    const { VoiceSessionsService } = await import('./modules/learning/index.js');
    const { VoiceAgentRunner } = await import('./modules/learning/voice/agent/voice-agent-runner.js');
    const { LivekitGeminiRuntime } = await import('./modules/learning/voice/agent/livekit-gemini.runtime.js');
    const { getLogger } = await import('./shared/telemetry/logger.js');
    const runner = new VoiceAgentRunner(
      app.get(VoiceSessionsService),
      new LivekitGeminiRuntime(ctx, env.GOOGLE_GENERATIVE_AI_API_KEY),
    );
    const result = await runner.run(ctx.job.metadata);
    getLogger({ component: 'voice-agent' }).info(
      { ok: result.ok, reason: result.reason, session: result.sessionId },
      'voice job finished',
    );
    if (!result.ok && result.reason !== 'agent_error') ctx.shutdown(result.reason);
  },
});

// Chạy trực tiếp → đăng ký worker với LiveKit; tiến trình con chỉ import tệp này (không chạy lại cli)
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli.runApp(
    new ServerOptions({
      agent: fileURLToPath(import.meta.url),
      agentName: VOICE_AGENT_NAME,
      wsURL: env.LIVEKIT_URL,
      apiKey: env.LIVEKIT_API_KEY,
      apiSecret: env.LIVEKIT_API_SECRET,
    }),
  );
}
