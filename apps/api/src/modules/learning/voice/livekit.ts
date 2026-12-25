import { createHash, randomBytes } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import type { Env } from '../../../config/env.js';
import { getLogger } from '../../../shared/telemetry/logger.js';

/** Token DI của nhà cung cấp phòng voice (LiveKit thật hoặc giả lập) */
export const VOICE_ROOM_PROVIDER = Symbol('VOICE_ROOM_PROVIDER');

export interface IssueRoomTokenInput {
  room: string;
  /** Danh tính trong phòng – băm, không chứa email/user_id */
  identity: string;
  ttlSeconds: number;
  /** Agent được gọi vào phòng khi người học vào (dispatch theo tên) */
  agentName: string;
  agentMetadata: string;
  maxParticipants: number;
}

export interface VoiceRoomProvider {
  readonly kind: 'livekit' | 'mock';
  /** URL WebSocket client dùng để vào phòng ('' khi giả lập) */
  readonly url: string;
  issueToken(input: IssueRoomTokenInput): Promise<string>;
  /** Đóng phòng (ngắt mọi người) – best-effort */
  deleteRoom(room: string): Promise<void>;
  /** Xác minh webhook: header Authorization (JWT HS256, claim sha256 = base64(SHA-256(thân))) → true nếu hợp lệ */
  verifyWebhook(rawBody: string, authorization: string | undefined): Promise<boolean>;
}

const enc = (s: string) => new TextEncoder().encode(s);

/**
 * LiveKit tự ký (không kéo livekit-server-sdk): access token HS256 `iss` = API key, `sub` = identity, grant `video` chỉ vào đúng
 * phòng + chỉ phát micro, `roomConfig.agents` gọi agent theo tên (dispatch trong token); DeleteRoom qua Twirp; webhook kiểm JWT
 * + SHA-256 thân như WebhookReceiver của SDK.
 */
export class LivekitRoomProvider implements VoiceRoomProvider {
  readonly kind = 'livekit' as const;
  private readonly logger = getLogger({ component: 'learning.voice.livekit' });

  constructor(private readonly cfg: { url: string; apiKey: string; apiSecret: string }) {}

  get url(): string {
    return this.cfg.url;
  }

  private get httpUrl(): string {
    return this.cfg.url.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/$/, '');
  }

  async issueToken(i: IssueRoomTokenInput): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      video: {
        room: i.room,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
        canPublishSources: ['microphone'],
      },
      roomConfig: {
        name: i.room,
        emptyTimeout: 60,
        departureTimeout: 10,
        maxParticipants: i.maxParticipants,
        agents: [{ agentName: i.agentName, metadata: i.agentMetadata }],
      },
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(this.cfg.apiKey)
      .setSubject(i.identity)
      .setNotBefore(now)
      .setExpirationTime(now + i.ttlSeconds)
      .setJti(randomBytes(8).toString('hex'))
      .sign(enc(this.cfg.apiSecret));
  }

  private async adminToken(room: string): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ video: { room, roomCreate: true, roomAdmin: true } })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(this.cfg.apiKey)
      .setNotBefore(now)
      .setExpirationTime(now + 60)
      .sign(enc(this.cfg.apiSecret));
  }

  async deleteRoom(room: string): Promise<void> {
    try {
      const res = await fetch(`${this.httpUrl}/twirp/livekit.RoomService/DeleteRoom`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${await this.adminToken(room)}` },
        body: JSON.stringify({ room }),
        signal: AbortSignal.timeout(5_000),
      });
      // 404: phòng đã đóng
      if (!res.ok && res.status !== 404) this.logger.warn({ status: res.status }, 'livekit delete room failed');
    } catch (err) {
      this.logger.warn({ err: (err as Error).name }, 'livekit delete room failed');
    }
  }

  async verifyWebhook(rawBody: string, authorization: string | undefined): Promise<boolean> {
    if (!authorization) return false;
    const token = authorization.replace(/^Bearer\s+/i, '').trim();
    try {
      const { payload } = await jwtVerify(token, enc(this.cfg.apiSecret), {
        algorithms: ['HS256'],
        issuer: this.cfg.apiKey,
        clockTolerance: 60,
      });
      const sha = createHash('sha256').update(rawBody, 'utf8').digest('base64');
      return typeof payload.sha256 === 'string' && payload.sha256 === sha;
    } catch {
      return false;
    }
  }
}

/**
 * Giả lập (dev/test, VOICE_REALTIME_MODE=mock hoặc auto thiếu cấu hình): token là chuỗi giả, web dựng phòng giả lập; webhook kiểm
 * bằng khoá dẫn xuất AUTH_SECRET (test tự ký) – cùng định dạng JWT + sha256 như LiveKit.
 */
export class MockRoomProvider implements VoiceRoomProvider {
  readonly kind = 'mock' as const;
  readonly url = '';
  readonly deleted: string[] = [];
  private readonly inner: LivekitRoomProvider;

  constructor(readonly secret: string) {
    this.inner = new LivekitRoomProvider({ url: 'ws://mock.invalid', apiKey: 'mock', apiSecret: secret });
  }

  async issueToken(i: IssueRoomTokenInput): Promise<string> {
    return `mock.${Buffer.from(JSON.stringify({ room: i.room, identity: i.identity })).toString('base64url')}`;
  }

  async deleteRoom(room: string): Promise<void> {
    this.deleted.push(room);
  }

  verifyWebhook(rawBody: string, authorization: string | undefined): Promise<boolean> {
    return this.inner.verifyWebhook(rawBody, authorization);
  }

  /** Test: ký webhook như LiveKit */
  async signWebhook(rawBody: string): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ sha256: createHash('sha256').update(rawBody, 'utf8').digest('base64') })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('mock')
      .setNotBefore(now)
      .setExpirationTime(now + 300)
      .sign(enc(this.secret));
  }
}

export type VoiceMode = 'livekit' | 'mock' | 'off';

export function voiceModeOf(
  env: Pick<Env, 'VOICE_REALTIME_MODE' | 'LIVEKIT_URL' | 'LIVEKIT_API_KEY' | 'LIVEKIT_API_SECRET' | 'APP_ENV'>,
): VoiceMode {
  if (env.VOICE_REALTIME_MODE === 'off') return 'off';
  if (env.VOICE_REALTIME_MODE === 'mock') return env.APP_ENV === 'production' ? 'off' : 'mock';
  const configured = !!env.LIVEKIT_URL && !!env.LIVEKIT_API_KEY && !!env.LIVEKIT_API_SECRET;
  if (env.VOICE_REALTIME_MODE === 'livekit') return configured ? 'livekit' : 'off';
  if (configured) return 'livekit';
  return env.APP_ENV === 'production' ? 'off' : 'mock';
}

export function createVoiceRoomProvider(env: Env): VoiceRoomProvider | null {
  const mode = voiceModeOf(env);
  if (mode === 'off') return null;
  if (mode === 'livekit')
    return new LivekitRoomProvider({
      url: env.LIVEKIT_URL!,
      apiKey: env.LIVEKIT_API_KEY!,
      apiSecret: env.LIVEKIT_API_SECRET!,
    });
  return new MockRoomProvider(createHash('sha256').update(`${env.AUTH_SECRET}:voice-mock-webhook-v1`).digest('hex'));
}

/** Danh tính trong phòng: `learner-<băm 16 hex>` – ổn định theo người dùng, không đảo ngược được (không lộ user_id cho LiveKit) */
export function learnerIdentity(userId: string, secret: string): string {
  return `learner-${createHash('sha256').update(`${secret}:voice-identity:${userId}`).digest('hex').slice(0, 16)}`;
}
