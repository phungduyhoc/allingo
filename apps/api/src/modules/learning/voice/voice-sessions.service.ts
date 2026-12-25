import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import {
  billableMinutes,
  DOMAIN_EVENTS,
  JOB_NAMES,
  programDef,
  sessionMaxSeconds,
  VOICE_AGENT_NAME,
  VOICE_JOIN_TTL_SECONDS,
  VOICE_SCENARIOS_BY_PROGRAM,
  type RealtimeToken,
  type RealtimeTokenInput,
  type VoiceEndReason,
  type VoiceScenario,
  type VoiceSession,
} from '@allingo/schemas';
import { ENV, type Env } from '../../../config/env.js';
import type { AuthUser } from '../../../shared/auth/auth.guard.js';
import { CLOCK, type Clock } from '../../../shared/clock/clock.module.js';
import { DbService, type DbOrTx } from '../../../shared/db/db.module.js';
import { OutboxService } from '../../../shared/events/outbox.service.js';
import { PersonalDataRegistry } from '../../../shared/events/personal-data.registry.js';
import {
  Conflict,
  ConsentRequired,
  FeatureDisabled,
  Forbidden,
  NotFound,
  QuotaExceeded,
  Unauthorized,
  ValidationFailed,
} from '../../../shared/http/errors.js';
import { JobsService } from '../../../shared/queue/jobs.service.js';
import { getLogger } from '../../../shared/telemetry/logger.js';
import { AiGatewayService } from '../../ai-gateway/index.js';
import { FeatureGateService, QuotaService } from '../../billing/index.js';
import { ConsentsService, EnrollmentsService, UsersService } from '../../iam/index.js';
import { learnerIdentity, VOICE_ROOM_PROVIDER, type VoiceRoomProvider } from './livekit.js';

const { learnVoiceSessions } = schema;
type Row = typeof learnVoiceSessions.$inferSelect;

/** Phiên active quá max_seconds + khoảng này mà chưa nhận webhook kết thúc → quét tự kết thúc theo trần */
export const VOICE_STALE_GRACE_MS = 120_000;
const SWEEP_INTERVAL_MS = 60_000;
const TERMINAL = new Set(['ended', 'expired', 'failed']);

/** Ngôn ngữ đích của hội thoại theo chương trình */
const TARGET_LANGUAGE: Record<string, string> = { en: 'English', ja: 'Japanese', zh: 'Mandarin Chinese' };

export interface VoiceAgentContext {
  sessionId: string;
  userId: string;
  program: string;
  scenario: VoiceScenario;
  maxSeconds: number;
  instructions: string;
  opening: string;
  promptVersionId: string;
  modelAlias: string;
  modelId: string;
  voice: string;
  temperature: number | null;
  topP: number | null;
  /** Ngôn ngữ BCP-47 cho Live API */
  language: string;
}

/**
 * Đợt 5 (ADR-0049) – phiên hội thoại giọng nói thời gian thực. Cấp token: khách 403 → (kill-switch + Exam Mode ở controller) →
 * đồng ý `voice_processing` đúng phiên bản → gate `voice_realtime` → còn ≥ 1 phút `voice_minutes` → kịch bản hợp chương trình →
 * không có phiên mở. Phút tiêu khi KẾT THÚC (client / webhook / agent / quét), idempotent theo phiên bằng khoá dòng. Không lưu ghi âm
 * hay bản ghi lời nói; usage chỉ là số token/giây agent báo.
 */
@Injectable()
export class VoiceSessionsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = getLogger({ component: 'learning.voice' });
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(CLOCK) private readonly clock: Clock,
    @Optional() @Inject(VOICE_ROOM_PROVIDER) private readonly rooms: VoiceRoomProvider | null,
    private readonly dbs: DbService,
    private readonly gate: FeatureGateService,
    private readonly quotas: QuotaService,
    private readonly consents: ConsentsService,
    private readonly users: UsersService,
    private readonly enrollments: EnrollmentsService,
    private readonly gateway: AiGatewayService,
    private readonly outbox: OutboxService,
    private readonly jobs: JobsService,
    private readonly personalData: PersonalDataRegistry,
  ) {}

  onModuleInit(): void {
    this.jobs.register('maintenance', JOB_NAMES.VOICE_SESSIONS_SWEEP, async () => this.sweep());
    this.personalData.register('learning.voice_sessions', async (userId) => {
      const rows = await this.dbs.db
        .delete(learnVoiceSessions)
        .where(eq(learnVoiceSessions.userId, userId))
        .returning({ id: learnVoiceSessions.id });
      return rows.length;
    });
    const isWorker = process.argv.some((a) => a.endsWith('worker.ts') || a.endsWith('worker.js'));
    if (this.rooms && this.env.APP_ENV !== 'test' && (isWorker || this.env.JOBS_INLINE)) {
      this.timer = setInterval(
        () =>
          void this.sweep().catch((err: Error) =>
            this.logger.warn({ err: err.message.slice(0, 200) }, 'voice sweep failed'),
          ),
        SWEEP_INTERVAL_MS,
      );
      this.timer.unref?.();
    }
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private now(): Date {
    return new Date(this.clock.now());
  }

  get provider(): VoiceRoomProvider {
    if (!this.rooms) throw new FeatureDisabled('ff.ai.voice_realtime');
    return this.rooms;
  }

  dto(r: Row): VoiceSession {
    return {
      id: r.id,
      program: r.programCode,
      scenario: r.scenario,
      status: r.status as VoiceSession['status'],
      provider: r.provider as VoiceSession['provider'],
      max_seconds: r.maxSeconds,
      started_at: r.startedAt?.toISOString() ?? null,
      ended_at: r.endedAt?.toISOString() ?? null,
      billed_seconds: r.billedSeconds,
      billed_minutes: r.billedMinutes,
      end_reason: (r.endReason as VoiceEndReason | null) ?? null,
      created_at: r.createdAt.toISOString(),
    };
  }

  /** Phút `voice_minutes` còn lại trong kỳ (null = không giới hạn) */
  async minutesRemaining(
    userId: string,
    program: string,
  ): Promise<{ remaining: number | null; limit: number | null; used: number; resetsAt: string | null }> {
    const q = await this.gate.quotaStatus(userId, program, 'voice_realtime');
    return { remaining: q.remaining, limit: q.limit, used: q.used, resetsAt: q.resets_at };
  }

  // ------------------------------------------------------------------ cấp token
  async issue(user: AuthUser, input: RealtimeTokenInput): Promise<RealtimeToken> {
    if (user.isGuest)
      throw new Forbidden('Guest accounts cannot use voice conversations', { reason: 'guest_not_allowed' });
    if (user.impersonatedBy)
      throw new Forbidden('Not allowed while impersonating', { reason: 'impersonation_read_only' });
    const rooms = this.provider;
    const version = this.consents.voiceConsentVersion;
    if (!(await this.consents.has(user.id, 'voice_processing', this.dbs.db, version)))
      throw new ConsentRequired({ consent: 'voice_processing', version, document: 'voice_consent' });
    await this.gate.check(user.id, input.program, 'voice_realtime');
    const quota = await this.minutesRemaining(user.id, input.program);
    const maxSeconds = sessionMaxSeconds(input.scenario, quota.remaining);
    if (maxSeconds <= 0) {
      const resets = quota.resetsAt ?? this.now().toISOString();
      throw new QuotaExceeded({
        feature: 'voice_minutes',
        period: 'month',
        limit: quota.limit ?? 0,
        used: quota.used,
        remaining: 0,
        resets_at: resets,
        reset_at: resets,
      });
    }
    if (!(VOICE_SCENARIOS_BY_PROGRAM[input.program] ?? []).includes(input.scenario))
      throw new ValidationFailed({
        reason: 'scenario_unavailable',
        issues: [{ path: 'scenario', message: `scenario ${input.scenario} is not available for ${input.program}` }],
      });

    const now = this.now();
    const expiresAt = new Date(now.getTime() + VOICE_JOIN_TTL_SECONDS * 1000);
    const row = await this.dbs.db.transaction(async (tx) => {
      // Một người một phiên mở: khoá theo người dùng để hai yêu cầu song song không cùng tạo phiên
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`voice:${user.id}`}))`);
      const [open] = await tx
        .select()
        .from(learnVoiceSessions)
        .where(and(eq(learnVoiceSessions.userId, user.id), inArray(learnVoiceSessions.status, ['created', 'active'])))
        .orderBy(desc(learnVoiceSessions.createdAt))
        .limit(1);
      if (open && !(open.status === 'created' && open.expiresAt <= now))
        throw new Conflict('Another voice session is still open', { reason: 'session_open', session_id: open.id });
      if (open)
        await tx
          .update(learnVoiceSessions)
          .set({ status: 'expired', endReason: 'expired', endedAt: now })
          .where(eq(learnVoiceSessions.id, open.id));
      const id = randomUUID();
      const [created] = await tx
        .insert(learnVoiceSessions)
        .values({
          id,
          userId: user.id,
          programCode: input.program,
          scenario: input.scenario,
          status: 'created',
          provider: rooms.kind,
          room: `allingo-rt-${id}`,
          maxSeconds,
          usage: {},
          expiresAt,
          createdAt: now,
        })
        .returning();
      return created!;
    });
    // Chủ đề gợi ý (≤ 80 ký tự, của chính người học) đi theo metadata dispatch tới agent – không lưu DB; prompt bọc <user_input>
    const agentMetadata = JSON.stringify({
      session_id: row.id,
      ...(input.topic ? { topic: input.topic.slice(0, 80) } : {}),
    });
    const token = await rooms.issueToken({
      room: row.room,
      identity: learnerIdentity(user.id, this.env.AUTH_SECRET),
      ttlSeconds: VOICE_JOIN_TTL_SECONDS + maxSeconds + 60,
      agentName: VOICE_AGENT_NAME,
      agentMetadata,
      maxParticipants: 2,
    });
    this.logger.info(
      { session: row.id, scenario: input.scenario, max_seconds: maxSeconds, provider: rooms.kind },
      'voice session issued',
    );
    return {
      session_id: row.id,
      room: row.room,
      token,
      url: rooms.url,
      provider: rooms.kind,
      max_seconds: maxSeconds,
      expires_at: expiresAt.toISOString(),
      scenario: input.scenario,
      minutes_remaining: quota.remaining,
    };
  }

  // ------------------------------------------------------------------ agent
  /** Agent vào phòng: phiên hợp lệ (created/active, chưa hết hạn) → ngữ cảnh + prompt đã render; không hợp lệ → null (agent rời phòng) */
  async agentContext(sessionId: string, topic: string | null = null): Promise<VoiceAgentContext | null> {
    const [r] = await this.dbs.db
      .select()
      .from(learnVoiceSessions)
      .where(eq(learnVoiceSessions.id, sessionId))
      .limit(1);
    if (!r || TERMINAL.has(r.status)) return null;
    if (r.status === 'created' && r.expiresAt <= this.now()) return null;
    const u = await this.users.findById(r.userId);
    const locale = u?.uiLocale ?? 'vi';
    const enrollment = await this.enrollments.get(r.userId, r.programCode as never);
    const cfg = await this.gateway.realtimeConfig({
      userId: r.userId,
      program: r.programCode,
      locale,
      variables: {
        program: r.programCode,
        program_name: r.programCode.toUpperCase(),
        scenario: r.scenario,
        scenario_is: { [r.scenario]: true },
        max_minutes: Math.max(1, Math.floor(r.maxSeconds / 60)),
        target_level:
          enrollment?.targetLevel ??
          (enrollment?.targetScore ? `target score ${enrollment.targetScore}` : 'intermediate'),
        target_language_name: TARGET_LANGUAGE[programDef(r.programCode)?.target_language ?? 'en'] ?? 'English',
        topic: topic ? topic.slice(0, 80) : null,
      },
    });
    const target = programDef(r.programCode)?.target_language ?? 'en';
    const language = target === 'ja' ? 'ja-JP' : target === 'zh' ? 'cmn-CN' : 'en-US';
    // Ghi model/prompt của phiên (server quyết định) để tính chi phí khi kết thúc – agent chỉ báo số token
    await this.dbs.db
      .update(learnVoiceSessions)
      .set({
        usage: sql`${learnVoiceSessions.usage} || ${JSON.stringify({ model: cfg.modelId, model_alias: cfg.modelAlias, prompt_version_id: cfg.promptVersionId })}::jsonb`,
      })
      .where(eq(learnVoiceSessions.id, r.id));
    return {
      sessionId: r.id,
      userId: r.userId,
      program: r.programCode,
      scenario: r.scenario as VoiceScenario,
      maxSeconds: r.maxSeconds,
      language,
      ...cfg,
    };
  }

  /** Người học (hoặc agent) bắt đầu nói chuyện: created → active, started_at = lúc này (một lần) */
  async markActive(sessionId: string, at: Date = this.now()): Promise<boolean> {
    const rows = await this.dbs.db
      .update(learnVoiceSessions)
      .set({ status: 'active', startedAt: at })
      .where(and(eq(learnVoiceSessions.id, sessionId), eq(learnVoiceSessions.status, 'created')))
      .returning({ id: learnVoiceSessions.id });
    return rows.length > 0;
  }

  /** Agent báo số liệu (cộng dồn) – token vào/ra, giây âm thanh */
  async recordUsage(sessionId: string, usage: Record<string, number>): Promise<void> {
    const clean = Object.fromEntries(
      Object.entries(usage)
        .filter(([, v]) => Number.isFinite(v) && v >= 0)
        .map(([k, v]) => [k.slice(0, 40), Math.round(v)]),
    );
    if (!Object.keys(clean).length) return;
    await this.dbs.db
      .update(learnVoiceSessions)
      .set({ usage: sql`${learnVoiceSessions.usage} || ${JSON.stringify(clean)}::jsonb` })
      .where(eq(learnVoiceSessions.id, sessionId));
  }

  // ------------------------------------------------------------------ kết thúc + tính phút
  /**
   * Kết thúc phiên (idempotent): active → phút = (at − started_at) làm tròn lên, ≤ max_seconds → tiêu `voice_minutes`; created (agent
   * chưa bắt đầu) → 0 phút. Ghi outbox `voice_session.ended` cùng transaction; ghi chi phí model (ai_tasks) nếu agent đã báo token;
   * đóng phòng LiveKit (best-effort).
   */
  async finalize(
    sessionId: string,
    reason: VoiceEndReason,
    at: Date = this.now(),
    db: DbOrTx = this.dbs.db,
  ): Promise<Row | null> {
    const res = await db.transaction(async (tx) => {
      const [r] = await tx
        .select()
        .from(learnVoiceSessions)
        .where(eq(learnVoiceSessions.id, sessionId))
        .for('update')
        .limit(1);
      if (!r) return null;
      if (TERMINAL.has(r.status)) return { row: r, changed: false };
      const elapsed = r.startedAt ? (at.getTime() - r.startedAt.getTime()) / 1000 : 0;
      const bill = r.status === 'active' ? billableMinutes(elapsed, r.maxSeconds) : { seconds: 0, minutes: 0 };
      const status =
        reason === 'expired' ? 'expired' : reason === 'agent_error' && bill.minutes === 0 ? 'failed' : 'ended';
      const [updated] = await tx
        .update(learnVoiceSessions)
        .set({ status, endedAt: at, billedSeconds: bill.seconds, billedMinutes: bill.minutes, endReason: reason })
        .where(eq(learnVoiceSessions.id, r.id))
        .returning();
      await this.outbox.write(tx, {
        aggregateType: 'voice_session',
        aggregateId: r.id,
        eventType: DOMAIN_EVENTS.VOICE_SESSION_ENDED,
        payload: {
          session_id: r.id,
          user_id: r.userId,
          program: r.programCode,
          scenario: r.scenario,
          billed_minutes: bill.minutes,
          reason,
        },
      });
      return { row: updated!, changed: true };
    });
    if (!res) return null;
    const { row, changed } = res;
    if (changed) {
      if ((row.billedMinutes ?? 0) > 0) {
        try {
          const ctx = await this.gate.context(row.userId, row.programCode);
          await this.quotas.consume(row.userId, ctx.planKind, 'voice_minutes', row.billedMinutes!);
        } catch (err) {
          // max_seconds đã tính theo phút còn lại – vượt chỉ khi đổi gói giữa chừng; vẫn ghi phiên, log để đối soát
          this.logger.warn(
            { session: row.id, err: (err as Error).message.slice(0, 160) },
            'voice minutes could not be fully counted',
          );
        }
      }
      await this.recordModelUsage(row).catch((err: Error) =>
        this.logger.warn({ err: err.message.slice(0, 160) }, 'voice usage cost not recorded'),
      );
      if (reason !== 'room_finished' && reason !== 'expired' && this.rooms) await this.rooms.deleteRoom(row.room);
      this.logger.info({ session: row.id, reason, billed_minutes: row.billedMinutes }, 'voice session ended');
    }
    return row;
  }

  private async recordModelUsage(row: Row): Promise<void> {
    const u = row.usage ?? {};
    const tokensIn = Number(u.input_tokens ?? 0);
    const tokensOut = Number(u.output_tokens ?? 0);
    if (!(tokensIn > 0 || tokensOut > 0) || row.aiTaskId) return;
    const id = await this.gateway.recordRealtimeUsage({
      userId: row.userId,
      promptVersionId: typeof u.prompt_version_id === 'string' ? u.prompt_version_id : null,
      modelAlias: typeof u.model_alias === 'string' ? u.model_alias : 'google:gemini-live',
      modelId: typeof u.model === 'string' ? u.model : this.env.GEMINI_LIVE_MODEL,
      tokensIn,
      tokensOut,
      durationMs: (row.billedSeconds ?? 0) * 1000,
      inputRef: { voice_session_id: row.id, scenario: row.scenario },
    });
    await this.dbs.db.update(learnVoiceSessions).set({ aiTaskId: id }).where(eq(learnVoiceSessions.id, row.id));
  }

  /** POST /ai/realtime/sessions/{id}/end */
  async end(user: AuthUser, sessionId: string): Promise<VoiceSession> {
    const [r] = await this.dbs.db
      .select()
      .from(learnVoiceSessions)
      .where(and(eq(learnVoiceSessions.id, sessionId), eq(learnVoiceSessions.userId, user.id)))
      .limit(1);
    if (!r) throw new NotFound('voice_session', sessionId);
    const done = await this.finalize(r.id, 'client');
    return this.dto(done ?? r);
  }

  /** GET /me/voice-sessions – cursor = created_at ISO của dòng cuối trang trước */
  async list(
    userId: string,
    cursor: string | undefined,
    limit = 20,
  ): Promise<{ data: VoiceSession[]; next_cursor: string | null }> {
    const conds = [eq(learnVoiceSessions.userId, userId)];
    if (cursor && !Number.isNaN(Date.parse(cursor))) conds.push(lt(learnVoiceSessions.createdAt, new Date(cursor)));
    const rows = await this.dbs.db
      .select()
      .from(learnVoiceSessions)
      .where(and(...conds))
      .orderBy(desc(learnVoiceSessions.createdAt))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    return {
      data: page.map((r) => this.dto(r)),
      next_cursor: rows.length > limit ? page[page.length - 1]!.createdAt.toISOString() : null,
    };
  }

  // ------------------------------------------------------------------ webhook LiveKit
  async onWebhook(rawBody: string, authorization: string | undefined): Promise<{ ok: true; handled: boolean }> {
    const rooms = this.provider;
    if (!(await rooms.verifyWebhook(rawBody, authorization))) throw new Unauthorized('Invalid webhook signature');
    let ev: {
      event?: string;
      room?: { name?: string };
      participant?: { identity?: string; joinedAt?: string | number };
      createdAt?: string | number;
    };
    try {
      ev = JSON.parse(rawBody) as typeof ev;
    } catch {
      return { ok: true, handled: false };
    }
    const room = ev.room?.name ?? '';
    if (!room.startsWith('allingo-rt-')) return { ok: true, handled: false };
    const [r] = await this.dbs.db.select().from(learnVoiceSessions).where(eq(learnVoiceSessions.room, room)).limit(1);
    if (!r) return { ok: true, handled: false };
    const learner = (ev.participant?.identity ?? '').startsWith('learner-');
    const at = ev.createdAt ? new Date(Number(ev.createdAt) * 1000) : this.now();
    switch (ev.event) {
      case 'participant_joined':
        if (!learner) return { ok: true, handled: false };
        return {
          ok: true,
          handled: await this.markActive(
            r.id,
            ev.participant?.joinedAt ? new Date(Number(ev.participant.joinedAt) * 1000) : at,
          ),
        };
      case 'participant_left':
        if (!learner) return { ok: true, handled: false };
        await this.finalize(r.id, 'participant_left', at);
        return { ok: true, handled: true };
      case 'room_finished':
        await this.finalize(r.id, 'room_finished', at);
        return { ok: true, handled: true };
      default:
        return { ok: true, handled: false };
    }
  }

  // ------------------------------------------------------------------ quét
  /** created quá hạn vào phòng → expired (0 phút); active quá max_seconds + 2′ (mất webhook) → kết thúc theo trần */
  async sweep(now: Date = this.now()): Promise<{ expired: number; capped: number }> {
    const expired = await this.dbs.db
      .update(learnVoiceSessions)
      .set({ status: 'expired', endReason: 'expired', endedAt: now, billedSeconds: 0, billedMinutes: 0 })
      .where(and(eq(learnVoiceSessions.status, 'created'), lt(learnVoiceSessions.expiresAt, now)))
      .returning({ id: learnVoiceSessions.id });
    const stale = await this.dbs.db
      .select({
        id: learnVoiceSessions.id,
        startedAt: learnVoiceSessions.startedAt,
        maxSeconds: learnVoiceSessions.maxSeconds,
      })
      .from(learnVoiceSessions)
      .where(
        and(
          eq(learnVoiceSessions.status, 'active'),
          sql`${learnVoiceSessions.startedAt} + make_interval(secs => ${learnVoiceSessions.maxSeconds}) + interval '2 minutes' < ${now.toISOString()}::timestamptz`,
        ),
      );
    for (const s of stale)
      await this.finalize(s.id, 'time_limit', new Date(s.startedAt!.getTime() + s.maxSeconds * 1000));
    if (expired.length || stale.length)
      this.logger.info({ expired: expired.length, capped: stale.length }, 'voice.sessions_sweep');
    return { expired: expired.length, capped: stale.length };
  }
}
