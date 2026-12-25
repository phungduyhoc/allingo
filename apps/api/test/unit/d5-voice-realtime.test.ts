import { createHash } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import {
  billableMinutes,
  sessionMaxSeconds,
  VOICE_SCENARIO_MAX_SECONDS,
  VOICE_WRAP_UP_SECONDS,
} from '@allingo/schemas';
import {
  parseDispatchMetadata,
  VoiceAgentRunner,
  WRAP_UP_SIGNAL,
  type TimerApi,
  type VoiceRuntime,
  type VoiceSessionsPort,
  type VoiceUsageDelta,
} from '../../src/modules/learning/voice/agent/voice-agent-runner.js';
import {
  learnerIdentity,
  LivekitRoomProvider,
  MockRoomProvider,
  voiceModeOf,
} from '../../src/modules/learning/voice/livekit.js';
import type { VoiceAgentContext } from '../../src/modules/learning/voice/voice-sessions.service.js';

const SECRET = 'lk-secret-for-tests-0123456789abcdef';
const enc = (s: string) => new TextEncoder().encode(s);

describe('Đợt 5 – tính phút & trần phiên voice', () => {
  it('làm tròn lên phút, không quá max_seconds, < 5 giây → 0 phút', () => {
    expect(billableMinutes(0, 300)).toEqual({ seconds: 0, minutes: 0 });
    expect(billableMinutes(4, 300)).toEqual({ seconds: 4, minutes: 0 });
    expect(billableMinutes(61, 300)).toEqual({ seconds: 61, minutes: 2 });
    expect(billableMinutes(120, 300)).toEqual({ seconds: 120, minutes: 2 });
    expect(billableMinutes(999, 300)).toEqual({ seconds: 300, minutes: 5 });
    expect(billableMinutes(-3, 300)).toEqual({ seconds: 0, minutes: 0 });
  });

  it('max_seconds = min(trần kịch bản, phút còn lại × 60); < 1 phút → 0; không giới hạn → trần', () => {
    expect(sessionMaxSeconds('free_talk', null)).toBe(VOICE_SCENARIO_MAX_SECONDS.free_talk);
    expect(sessionMaxSeconds('free_talk', 3)).toBe(180);
    expect(sessionMaxSeconds('toeic_q11', 60)).toBe(180);
    expect(sessionMaxSeconds('mock_examiner', 0)).toBe(0);
  });
});

describe('Đợt 5 – token & webhook LiveKit', () => {
  const lk = new LivekitRoomProvider({ url: 'wss://allingo.livekit.test', apiKey: 'APIkey1', apiSecret: SECRET });

  it('token HS256: iss = API key, sub = danh tính băm, chỉ vào đúng phòng + chỉ micro, dispatch agent theo tên, hết hạn đúng TTL', async () => {
    const identity = learnerIdentity('3b9a0d4e-1111-4222-8333-444455556666', 'auth-secret');
    expect(identity).toMatch(/^learner-[0-9a-f]{16}$/);
    expect(identity).not.toContain('3b9a0d4e');
    const t = await lk.issueToken({
      room: 'allingo-rt-x',
      identity,
      ttlSeconds: 600,
      agentName: 'allingo-voice',
      agentMetadata: '{"session_id":"s"}',
      maxParticipants: 2,
    });
    const { payload, protectedHeader } = await jwtVerify(t, enc(SECRET), { issuer: 'APIkey1' });
    expect(protectedHeader.alg).toBe('HS256');
    expect(payload.sub).toBe(identity);
    expect(payload.video).toMatchObject({
      room: 'allingo-rt-x',
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishSources: ['microphone'],
    });
    expect(payload.video).not.toHaveProperty('roomAdmin');
    expect(payload.roomConfig).toMatchObject({
      name: 'allingo-rt-x',
      maxParticipants: 2,
      agents: [{ agentName: 'allingo-voice', metadata: '{"session_id":"s"}' }],
    });
    expect(payload.exp! - payload.nbf!).toBe(600);
  });

  it('webhook: JWT đúng khoá + sha256 khớp thân → true; sai thân/khoá/thiếu header → false; nhận cả dạng Bearer', async () => {
    const body = JSON.stringify({ event: 'room_finished', room: { name: 'allingo-rt-x' } });
    const sign = (b: string, secret = SECRET, iss = 'APIkey1') =>
      new SignJWT({ sha256: createHash('sha256').update(b).digest('base64') })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuer(iss)
        .setExpirationTime('5m')
        .sign(enc(secret));
    expect(await lk.verifyWebhook(body, await sign(body))).toBe(true);
    expect(await lk.verifyWebhook(body, `Bearer ${await sign(body)}`)).toBe(true);
    expect(await lk.verifyWebhook(`${body} `, await sign(body))).toBe(false);
    expect(await lk.verifyWebhook(body, await sign(body, 'other-secret-0123456789abcdef0123'))).toBe(false);
    expect(await lk.verifyWebhook(body, await sign(body, SECRET, 'someone-else'))).toBe(false);
    expect(await lk.verifyWebhook(body, undefined)).toBe(false);
    const mock = new MockRoomProvider('mock-secret');
    expect(await mock.verifyWebhook(body, await mock.signWebhook(body))).toBe(true);
    expect(
      (
        await mock.issueToken({
          room: 'r',
          identity: 'learner-x',
          ttlSeconds: 1,
          agentName: 'a',
          agentMetadata: '{}',
          maxParticipants: 2,
        })
      ).startsWith('mock.'),
    ).toBe(true);
  });

  it('chế độ: auto + đủ cấu hình → livekit; thiếu → mock (dev/test) | off (production); off/livekit ép buộc', () => {
    const none = { LIVEKIT_URL: undefined, LIVEKIT_API_KEY: undefined, LIVEKIT_API_SECRET: undefined } as const;
    const full = { LIVEKIT_URL: 'wss://x', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's' };
    expect(voiceModeOf({ ...none, VOICE_REALTIME_MODE: 'auto', APP_ENV: 'development' })).toBe('mock');
    expect(voiceModeOf({ ...none, VOICE_REALTIME_MODE: 'auto', APP_ENV: 'production' })).toBe('off');
    expect(voiceModeOf({ ...full, VOICE_REALTIME_MODE: 'auto', APP_ENV: 'production' })).toBe('livekit');
    expect(voiceModeOf({ ...none, VOICE_REALTIME_MODE: 'livekit', APP_ENV: 'development' })).toBe('off');
    expect(voiceModeOf({ ...full, VOICE_REALTIME_MODE: 'off', APP_ENV: 'development' })).toBe('off');
    expect(voiceModeOf({ ...none, VOICE_REALTIME_MODE: 'mock', APP_ENV: 'production' })).toBe('off');
  });
});

/** Đồng hồ giả: chạy hẹn giờ theo thứ tự khi tua */
class FakeTimers implements TimerApi {
  now = 0;
  private seq = 0;
  private readonly q = new Map<number, { at: number; fn: () => void }>();
  setTimeout(fn: () => void, ms: number): unknown {
    const id = ++this.seq;
    this.q.set(id, { at: this.now + ms, fn });
    return id;
  }
  clearTimeout(h: unknown): void {
    this.q.delete(h as number);
  }
  async advance(ms: number): Promise<void> {
    const until = this.now + ms;
    for (;;) {
      const next = [...this.q.entries()].sort((a, b) => a[1].at - b[1].at).find(([, t]) => t.at <= until);
      if (!next) break;
      this.q.delete(next[0]);
      this.now = next[1].at;
      next[1].fn();
      await new Promise((r) => setImmediate(r));
    }
    this.now = until;
  }
}

class FakeRuntime implements VoiceRuntime {
  replies: string[] = [];
  started: Parameters<VoiceRuntime['start']>[0] | null = null;
  closed = 0;
  failStart = false;
  usage: ((u: VoiceUsageDelta) => void) | null = null;
  closedCb: ((r: 'participant_left' | 'error') => void) | null = null;
  async start(cfg: Parameters<VoiceRuntime['start']>[0]) {
    if (this.failStart) throw new Error('model unavailable');
    this.started = cfg;
  }
  async reply(i: string) {
    this.replies.push(i);
  }
  onUsage(cb: (u: VoiceUsageDelta) => void) {
    this.usage = cb;
  }
  onClosed(cb: (r: 'participant_left' | 'error') => void) {
    this.closedCb = cb;
  }
  async close() {
    this.closed++;
  }
}

const CTX: VoiceAgentContext = {
  sessionId: '11111111-2222-4333-8444-555555555555',
  userId: 'u',
  program: 'ielts',
  scenario: 'ielts_part1',
  maxSeconds: 120,
  instructions: 'SYSTEM PROMPT',
  opening: 'Start now',
  promptVersionId: 'pv',
  modelAlias: 'google:gemini-live',
  modelId: 'gemini-live-x',
  voice: 'Kore',
  temperature: 0.7,
  topP: 0.95,
  language: 'en-US',
};

function port(ctx: VoiceAgentContext | null = CTX) {
  const calls = {
    active: 0,
    finalize: [] as string[],
    usage: [] as Record<string, number>[],
    topic: null as string | null,
  };
  const p: VoiceSessionsPort = {
    agentContext: async (_id, topic) => {
      calls.topic = topic;
      return ctx;
    },
    markActive: async () => {
      calls.active++;
      return true;
    },
    recordUsage: async (_id, u) => {
      calls.usage.push(u);
    },
    finalize: async (_id, reason) => {
      calls.finalize.push(reason);
    },
  };
  return { p, calls };
}

describe('Đợt 5 – VoiceAgentRunner (runtime + đồng hồ giả)', () => {
  it('metadata dispatch: chỉ nhận session_id dạng uuid, topic cắt 80 ký tự', () => {
    expect(parseDispatchMetadata(JSON.stringify({ session_id: CTX.sessionId, topic: ` ${'x'.repeat(100)} ` }))).toEqual(
      { sessionId: CTX.sessionId, topic: 'x'.repeat(80) },
    );
    expect(parseDispatchMetadata('{"session_id":"../etc"}')).toBeNull();
    expect(parseDispatchMetadata('not json')).toBeNull();
  });

  it('khởi động theo prompt registry → active → câu mở đầu; nhắc sắp hết giờ trước 30 giây; dừng cứng ở max_seconds; kết thúc một lần + usage', async () => {
    const timers = new FakeTimers();
    const rt = new FakeRuntime();
    const { p, calls } = port();
    const done = new VoiceAgentRunner(p, rt, timers, 15_000).run(
      JSON.stringify({ session_id: CTX.sessionId, topic: 'travel' }),
    );
    await new Promise((r) => setImmediate(r));
    expect(calls.topic).toBe('travel');
    expect(rt.started).toMatchObject({
      instructions: 'SYSTEM PROMPT',
      modelId: 'gemini-live-x',
      voice: 'Kore',
      language: 'en-US',
    });
    expect(calls.active).toBe(1);
    expect(rt.replies).toEqual(['Start now']);
    rt.usage!({ inputTokens: 100, outputTokens: 40, inputAudioTokens: 90, outputAudioTokens: 35 });
    rt.usage!({ inputTokens: 50, outputTokens: 10 });
    await timers.advance(15_000);
    expect(calls.usage.at(-1)).toMatchObject({ input_tokens: 150, output_tokens: 50, input_audio_tokens: 90 });
    await timers.advance((CTX.maxSeconds - VOICE_WRAP_UP_SECONDS) * 1000 - 15_000);
    expect(rt.replies).toEqual(['Start now', WRAP_UP_SIGNAL]);
    await timers.advance(VOICE_WRAP_UP_SECONDS * 1000);
    expect(await done).toMatchObject({ ok: true, reason: 'time_limit' });
    expect(calls.finalize).toEqual(['time_limit']);
    expect(rt.closed).toBe(1);
    // người học rời phòng sau khi đã kết thúc → không kết thúc lần hai
    rt.closedCb!('participant_left');
    await new Promise((r) => setImmediate(r));
    expect(calls.finalize).toEqual(['time_limit']);
  });

  it('người học rời phòng giữa chừng → participant_left, huỷ hẹn giờ; lỗi model → agent_error', async () => {
    const timers = new FakeTimers();
    const rt = new FakeRuntime();
    const { p, calls } = port();
    const done = new VoiceAgentRunner(p, rt, timers).run(JSON.stringify({ session_id: CTX.sessionId }));
    await new Promise((r) => setImmediate(r));
    rt.closedCb!('participant_left');
    expect(await done).toMatchObject({ ok: true, reason: 'participant_left' });
    await timers.advance(CTX.maxSeconds * 1000);
    expect(calls.finalize).toEqual(['participant_left']);

    const rt2 = new FakeRuntime();
    rt2.failStart = true;
    const b = port();
    expect(
      await new VoiceAgentRunner(b.p, rt2, new FakeTimers()).run(JSON.stringify({ session_id: CTX.sessionId })),
    ).toMatchObject({ ok: false, reason: 'agent_error' });
    expect(b.calls.finalize).toEqual(['agent_error']);
    expect(b.calls.active).toBe(0);
  });

  it('phiên không còn hợp lệ / metadata sai → không mở model', async () => {
    const rt = new FakeRuntime();
    expect(
      await new VoiceAgentRunner(port(null).p, rt, new FakeTimers()).run(JSON.stringify({ session_id: CTX.sessionId })),
    ).toMatchObject({ ok: false, reason: 'session_unavailable' });
    expect(await new VoiceAgentRunner(port().p, rt, new FakeTimers()).run('{}')).toMatchObject({
      ok: false,
      reason: 'bad_metadata',
    });
    expect(rt.started).toBeNull();
  });
});
