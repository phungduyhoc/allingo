import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, Optional, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { jwtVerify, SignJWT } from 'jose';
import { schema } from '@allingo/db';
import { addDays, isValidTimeZone, localDate } from '@allingo/planner';
import {
  CALENDAR_SYNC_WINDOW_DAYS,
  JOB_NAMES,
  pickLocalized,
  type CalendarAuthorizeResult,
  type CalendarConnectInput,
  type CalendarIntegration,
  type CalendarSyncResult,
} from '@allingo/schemas';
import { ENV, type Env } from '../../../config/env.js';
import type { AuthUser } from '../../../shared/auth/auth.guard.js';
import { RedisService } from '../../../shared/cache/redis.module.js';
import { CLOCK, type Clock } from '../../../shared/clock/clock.module.js';
import { SecretBox } from '../../../shared/crypto/secret-box.js';
import { DbService } from '../../../shared/db/db.module.js';
import { AuditService } from '../../../shared/events/audit.service.js';
import { PersonalDataRegistry } from '../../../shared/events/personal-data.registry.js';
import {
  AppError,
  Conflict,
  FeatureDisabled,
  Forbidden,
  NotFound,
  ValidationFailed,
} from '../../../shared/http/errors.js';
import { startDailyJob } from '../../../shared/queue/daily-scheduler.js';
import { JobsService } from '../../../shared/queue/jobs.service.js';
import { getLogger } from '../../../shared/telemetry/logger.js';
import { UsersService } from '../../iam/index.js';
import { PlanService } from '../../learning/index.js';
import { NotificationService } from '../notify/notification.service.js';
import { buildDayEvent, eventHash, planSync } from './calendar-events.js';
import {
  CalendarMissingError,
  GOOGLE_CALENDAR_CLIENT,
  GoogleApiError,
  OAuthExchangeError,
  TokenRevokedError,
  calendarModeOf,
  type CalendarEventInput,
  type GoogleCalendarClient,
} from './google-calendar.client.js';

const { iamUserIntegrations } = schema;
type Row = typeof iamUserIntegrations.$inferSelect;

const PROVIDER = 'google_calendar';
export const CALENDAR_NAME = 'Allingo';
const STATE_TTL_SECONDS = 10 * 60;
/** Gom các thay đổi lộ trình liên tiếp: job trễ 30 giây, jobId theo mốc 30 giây */
export const CALENDAR_SYNC_DEBOUNCE_MS = 30_000;
const DEFAULT_TZ = 'Asia/Ho_Chi_Minh';

/**
 * Đợt 5 (ADR-0047) – đồng bộ lộ trình học sang Google Calendar. OAuth code flow (`access_type=offline`, `prompt=consent`,
 * scope `calendar.app.created`): `state` là JWT HS256 gắn người dùng (10 phút); token lưu mã hoá AES-256-GCM trong
 * iam.user_integrations (growth sở hữu). Lịch phụ "Allingo" riêng → ngắt kết nối = xoá cả lịch. Đồng bộ chênh lệch theo
 * hash nội dung (một sự kiện/ngày/chương trình, cửa sổ 21 ngày) qua job `calendar.sync` (> 2 giây – CLAUDE.md §5.5).
 */
@Injectable()
export class CalendarIntegrationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = getLogger({ component: 'growth.calendar' });
  private readonly box: SecretBox;
  private readonly stateKey: Uint8Array;
  private stopDaily: (() => void) | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(CLOCK) private readonly clock: Clock,
    @Optional() @Inject(GOOGLE_CALENDAR_CLIENT) private readonly google: GoogleCalendarClient | null,
    private readonly dbs: DbService,
    private readonly redis: RedisService,
    private readonly jobs: JobsService,
    private readonly plans: PlanService,
    private readonly users: UsersService,
    private readonly notify: NotificationService,
    private readonly audit: AuditService,
    private readonly personalData: PersonalDataRegistry,
  ) {
    this.box = new SecretBox(env.INTEGRATION_ENCRYPTION_KEY || `${env.AUTH_SECRET}:integrations-v1`);
    this.stateKey = createHash('sha256').update(`${env.AUTH_SECRET}:gcal-oauth-state-v1`).digest();
  }

  onModuleInit(): void {
    this.jobs.register('notify', JOB_NAMES.CALENDAR_SYNC, async (p) => this.syncUser(String(p.user_id)));
    this.jobs.register('notify', JOB_NAMES.CALENDAR_SYNC_ALL, async () => this.syncAll());
    this.personalData.register('growth.calendar', (userId) => this.purgeUser(userId));
    if (this.google)
      this.stopDaily = startDailyJob({
        name: JOB_NAMES.CALENDAR_SYNC_ALL,
        hourVn: this.env.CALENDAR_SYNC_HOUR_VN,
        env: this.env,
        redis: this.redis,
        run: () => this.syncAll(),
      });
  }

  onModuleDestroy(): void {
    this.stopDaily?.();
  }

  private now(): Date {
    return new Date(this.clock.now());
  }

  get available(): boolean {
    return !!this.google;
  }

  get redirectUri(): string {
    return (
      this.env.GOOGLE_CALENDAR_REDIRECT_URI ||
      `${this.env.WEB_PUBLIC_URL.replace(/\/$/, '')}/api/integrations/google-calendar/callback`
    );
  }

  private client(): GoogleCalendarClient {
    if (!this.google) throw new FeatureDisabled('google_calendar');
    return this.google;
  }

  private assertRegistered(user: AuthUser): void {
    if (user.isGuest)
      throw new Forbidden('Guest accounts cannot connect Google Calendar', { reason: 'guest_not_allowed' });
    if (user.impersonatedBy)
      throw new Forbidden('Not allowed while impersonating', { reason: 'impersonation_read_only' });
  }

  private async row(userId: string): Promise<Row | null> {
    const [r] = await this.dbs.db
      .select()
      .from(iamUserIntegrations)
      .where(and(eq(iamUserIntegrations.userId, userId), eq(iamUserIntegrations.provider, PROVIDER)))
      .limit(1);
    return r ?? null;
  }

  private dto(r: Row | null): CalendarIntegration {
    return {
      provider: PROVIDER,
      available: this.available,
      connected: !!r,
      status: (r?.status as CalendarIntegration['status']) ?? null,
      calendar_name: r?.externalRef ? CALENDAR_NAME : null,
      connected_at: r?.connectedAt.toISOString() ?? null,
      last_synced_at: r?.lastSyncedAt?.toISOString() ?? null,
      synced_events: r ? Object.keys(r.syncState?.events ?? {}).length : 0,
      window_days: CALENDAR_SYNC_WINDOW_DAYS,
      last_error: r?.lastError ?? null,
      mock: this.google?.mocked ?? calendarModeOf(this.env) === 'mock',
    };
  }

  async status(userId: string): Promise<CalendarIntegration> {
    return this.dto(await this.row(userId));
  }

  // ------------------------------------------------------------------ OAuth
  async authorize(user: AuthUser): Promise<CalendarAuthorizeResult> {
    this.assertRegistered(user);
    const google = this.client();
    const expires = new Date(this.now().getTime() + STATE_TTL_SECONDS * 1000);
    const state = await new SignJWT({ purpose: 'gcal', nonce: randomBytes(8).toString('base64url') })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuedAt(Math.floor(this.now().getTime() / 1000))
      .setExpirationTime(Math.floor(expires.getTime() / 1000))
      .sign(this.stateKey);
    let url: URL;
    if (google.mocked) {
      url = new URL(this.redirectUri);
      url.searchParams.set('code', `mock_${randomBytes(6).toString('base64url')}`);
    } else {
      url = new URL(this.env.GOOGLE_OAUTH_AUTH_URL);
      url.searchParams.set('client_id', this.env.GOOGLE_CLIENT_ID ?? '');
      url.searchParams.set('redirect_uri', this.redirectUri);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', this.env.GOOGLE_CALENDAR_SCOPE);
      url.searchParams.set('access_type', 'offline');
      url.searchParams.set('prompt', 'consent');
      url.searchParams.set('include_granted_scopes', 'false');
    }
    url.searchParams.set('state', state);
    return { authorize_url: url.toString(), state, expires_at: expires.toISOString() };
  }

  private async verifyState(user: AuthUser, state: string): Promise<void> {
    try {
      const { payload } = await jwtVerify(state, this.stateKey, { algorithms: ['HS256'], currentDate: this.now() });
      if (payload.sub !== user.id || payload.purpose !== 'gcal') throw new Error('state mismatch');
    } catch {
      throw new ValidationFailed(
        { reason: 'invalid_state', issues: [{ path: 'state', message: 'invalid or expired OAuth state' }] },
        'Google Calendar connection failed',
      );
    }
  }

  async connect(
    user: AuthUser,
    input: CalendarConnectInput,
    meta: { ip?: string | null; userAgent?: string | null } = {},
  ): Promise<CalendarIntegration> {
    this.assertRegistered(user);
    const google = this.client();
    await this.verifyState(user, input.state);
    if (input.redirect_uri && input.redirect_uri !== this.redirectUri)
      throw new ValidationFailed({
        reason: 'redirect_uri_mismatch',
        issues: [{ path: 'redirect_uri', message: 'redirect_uri is not registered' }],
      });
    let tokens;
    try {
      tokens = await google.exchangeCode(input.code, this.redirectUri);
    } catch (err) {
      if (err instanceof OAuthExchangeError)
        throw new ValidationFailed(
          { reason: 'oauth_failed', issues: [{ path: 'code', message: 'authorization code was rejected by Google' }] },
          'Google Calendar connection failed',
        );
      throw this.unavailable(err);
    }
    const granted = tokens.scope.split(/\s+/);
    if (!granted.includes(this.env.GOOGLE_CALENDAR_SCOPE)) {
      await google.revoke(tokens.accessToken);
      throw new ValidationFailed(
        { reason: 'scope_missing', issues: [{ path: 'scope', message: 'calendar permission was not granted' }] },
        'Google Calendar connection failed',
      );
    }
    const existing = await this.row(user.id);
    const refreshToken =
      tokens.refreshToken ??
      (existing?.status !== 'revoked' && existing ? this.box.decryptText(existing.refreshTokenEnc) : null);
    if (!refreshToken) {
      await google.revoke(tokens.accessToken);
      throw new ValidationFailed(
        { reason: 'no_refresh_token', issues: [{ path: 'code', message: 'Google did not return a refresh token' }] },
        'Google Calendar connection failed',
      );
    }
    let calendarId = existing?.externalRef ?? null;
    if (!calendarId) {
      const tz = await this.userTz(user.id);
      try {
        calendarId = await google.createCalendar(tokens.accessToken, {
          summary: CALENDAR_NAME,
          description: 'Allingo study plan',
          timeZone: tz,
        });
      } catch (err) {
        throw this.unavailable(err);
      }
    }
    const values = {
      status: 'active',
      scope: this.env.GOOGLE_CALENDAR_SCOPE,
      refreshTokenEnc: this.box.encrypt(refreshToken),
      accessTokenEnc: this.box.encrypt(tokens.accessToken),
      accessExpiresAt: new Date(this.now().getTime() + tokens.expiresIn * 1000),
      externalRef: calendarId,
      lastError: null,
    };
    await this.dbs.db.transaction(async (tx) => {
      if (existing)
        await tx
          .update(iamUserIntegrations)
          .set({ ...values, updatedAt: this.now() })
          .where(eq(iamUserIntegrations.id, existing.id));
      else
        await tx.insert(iamUserIntegrations).values({
          userId: user.id,
          provider: PROVIDER,
          ...values,
          syncState: { events: {} },
          connectedAt: this.now(),
        });
      await this.audit.log(
        {
          action: existing ? 'integration.reconnected' : 'integration.connected',
          actorUserId: user.id,
          entityType: 'user_integration',
          entityId: user.id,
          after: { provider: PROVIDER },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });
    this.logger.info({ provider: PROVIDER, reconnect: !!existing }, 'calendar connected');
    await this.enqueueSync(user.id, 0).catch((err: Error) =>
      this.logger.warn({ err: err.message.slice(0, 200) }, 'calendar.sync enqueue failed'),
    );
    return this.status(user.id);
  }

  async disconnect(user: AuthUser, meta: { ip?: string | null; userAgent?: string | null } = {}): Promise<void> {
    const r = await this.row(user.id);
    if (!r) return;
    await this.teardown(r);
    await this.audit.log({
      action: 'integration.disconnected',
      actorUserId: user.id,
      entityType: 'user_integration',
      entityId: user.id,
      before: { provider: PROVIDER },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    this.logger.info({ provider: PROVIDER }, 'calendar disconnected');
  }

  /** Xoá lịch + thu hồi token ở Google (lỗi phía Google không chặn) rồi xoá bản ghi */
  private async teardown(r: Row): Promise<void> {
    const google = this.google;
    if (google && r.status !== 'revoked') {
      try {
        const access = await this.accessToken(r);
        if (r.externalRef) await google.deleteCalendar(access, r.externalRef);
      } catch (err) {
        this.logger.warn({ err: (err as Error).name }, 'calendar delete at Google failed – continuing disconnect');
      }
      await google.revoke(this.box.decryptText(r.refreshTokenEnc)).catch(() => undefined);
    }
    await this.dbs.db.delete(iamUserIntegrations).where(eq(iamUserIntegrations.id, r.id));
  }

  async purgeUser(userId: string): Promise<number> {
    const r = await this.row(userId);
    if (!r) return 0;
    await this.teardown(r);
    return 1;
  }

  private unavailable(err: unknown): AppError {
    this.logger.warn(
      { err: (err as Error)?.name, status: err instanceof GoogleApiError ? err.status : undefined },
      'google calendar unavailable',
    );
    return new AppError('internal', 'Google Calendar is temporarily unavailable', 503, {
      reason: 'google_unavailable',
    });
  }

  private async userTz(userId: string): Promise<string> {
    const u = await this.users.findById(userId);
    return u?.timezone && isValidTimeZone(u.timezone) ? u.timezone : DEFAULT_TZ;
  }

  /** Access token còn ≥ 60 giây; hết → refresh (TokenRevokedError khi người dùng đã thu hồi quyền) */
  private async accessToken(r: Row): Promise<string> {
    if (r.accessTokenEnc && r.accessExpiresAt && r.accessExpiresAt.getTime() - this.now().getTime() > 60_000)
      return this.box.decryptText(r.accessTokenEnc);
    const t = await this.client().refresh(this.box.decryptText(r.refreshTokenEnc));
    const accessExpiresAt = new Date(this.now().getTime() + t.expiresIn * 1000);
    await this.dbs.db
      .update(iamUserIntegrations)
      .set({ accessTokenEnc: this.box.encrypt(t.accessToken), accessExpiresAt, updatedAt: this.now() })
      .where(eq(iamUserIntegrations.id, r.id));
    r.accessTokenEnc = this.box.encrypt(t.accessToken);
    r.accessExpiresAt = accessExpiresAt;
    return t.accessToken;
  }

  // ------------------------------------------------------------------ đồng bộ
  /**
   * Đưa job `calendar.sync`. jobId = người dùng + mốc thời gian (30 giây khi gom sự kiện lộ trình, 5 giây khi bấm "Đồng bộ ngay"):
   * yêu cầu trùng mốc khi job còn chờ/đang chạy bị gộp; `removeOnComplete` để job xong không chặn lần đồng bộ sau cùng mốc.
   */
  async enqueueSync(
    userId: string,
    debounceMs = CALENDAR_SYNC_DEBOUNCE_MS,
  ): Promise<{ jobId: string; mode: 'queued' | 'inline'; done?: Promise<unknown> }> {
    const bucket = Math.floor(this.now().getTime() / (debounceMs > 0 ? debounceMs : 5_000));
    return this.jobs.dispatch(
      'notify',
      JOB_NAMES.CALENDAR_SYNC,
      `${userId}:${debounceMs > 0 ? 'd' : 'n'}${bucket}`,
      { user_id: userId },
      { removeOnComplete: true, ...(debounceMs > 0 ? { delayMs: debounceMs } : {}) },
    );
  }

  /** POST /integrations/google-calendar/sync */
  async requestSync(user: AuthUser): Promise<CalendarSyncResult> {
    this.client();
    const r = await this.row(user.id);
    if (!r) throw new NotFound('integration', PROVIDER);
    if (r.status === 'revoked')
      throw new Conflict('Google Calendar access was revoked – reconnect', { reason: 'reconnect_required' });
    const d = await this.enqueueSync(user.id, 0);
    if (d.mode === 'inline' && d.done) {
      const res = (await d.done.catch(() => null)) as { ok?: boolean } | null;
      return { job_id: d.jobId, status: res?.ok ? 'completed' : 'failed' };
    }
    return { job_id: d.jobId, status: 'queued' };
  }

  /** Sự kiện lộ trình (sinh lại/điều chỉnh/hoàn thành nhiệm vụ) → đồng bộ trễ 30 giây nếu người dùng đã kết nối */
  async onPlanChanged(userId: string | undefined): Promise<void> {
    if (!userId || !this.google) return;
    const r = await this.row(userId);
    if (!r || r.status === 'revoked') return;
    await this.enqueueSync(userId);
  }

  /** Bộ xử lý job calendar.sync */
  async syncUser(userId: string): Promise<{ ok: boolean; skipped?: string; upserted?: number; deleted?: number }> {
    const google = this.google;
    if (!google) return { ok: false, skipped: 'unavailable' };
    const r = await this.row(userId);
    if (!r) return { ok: false, skipped: 'not_connected' };
    if (r.status === 'revoked') return { ok: false, skipped: 'revoked' };
    let access: string;
    try {
      access = await this.accessToken(r);
    } catch (err) {
      if (err instanceof TokenRevokedError) {
        await this.markRevoked(r);
        return { ok: false, skipped: 'revoked' };
      }
      await this.markError(r, 'google_unavailable');
      throw err;
    }
    const u = await this.users.findById(userId);
    const locale = u?.uiLocale ?? 'vi';
    const userTz = u?.timezone && isValidTimeZone(u.timezone) ? u.timezone : DEFAULT_TZ;
    const today = localDate(this.clock.now(), userTz);
    const until = addDays(today, CALENDAR_SYNC_WINDOW_DAYS - 1);
    const programs = await this.plans.calendarDays(userId, today, until);
    const desired: CalendarEventInput[] = [];
    for (const p of programs) {
      const tz = p.timezone && isValidTimeZone(p.timezone) ? p.timezone : userTz;
      for (const d of p.days) {
        const ev = buildDayEvent(
          {
            program: p.program,
            date: d.date,
            tasks: d.tasks.map((t) => ({
              title: pickLocalized(t.title, locale) || t.task_type,
              est_minutes: t.est_minutes,
              status: t.status,
            })),
          },
          { timeZone: tz, startTime: p.reminderTime, locale, webUrl: this.env.WEB_PUBLIC_URL },
        );
        if (ev) desired.push(ev);
      }
    }
    let state: Record<string, string> = { ...(r.syncState?.events ?? {}) };
    let calendarId = r.externalRef;
    let upserted = 0;
    let deleted = 0;
    try {
      if (!calendarId) calendarId = await this.recreateCalendar(r, access, userTz);
      const run = async (cal: string) => {
        const plan = planSync(state, desired, today);
        // Sổ mới = sự kiện không đổi + cập nhật dần sau mỗi lời gọi thành công (lỗi giữa chừng vẫn lưu phần đã xong)
        const next: Record<string, string> = { ...plan.unchanged };
        for (const id of plan.deletes) if (state[id]) next[id] = state[id]!;
        state = next;
        for (const ev of plan.upserts) {
          await google.upsertEvent(access, cal, ev);
          state[ev.id] = eventHash(ev);
          upserted++;
        }
        for (const id of plan.deletes) {
          await google.deleteEvent(access, cal, id);
          delete state[id];
          deleted++;
        }
      };
      try {
        await run(calendarId);
      } catch (err) {
        if (!(err instanceof CalendarMissingError)) throw err;
        // Người dùng đã xoá lịch "Allingo" ở Google → tạo lại và đồng bộ toàn bộ cửa sổ
        state = {};
        calendarId = await this.recreateCalendar(r, access, userTz);
        await run(calendarId);
      }
    } catch (err) {
      await this.dbs.db
        .update(iamUserIntegrations)
        .set({ syncState: { events: state }, externalRef: calendarId, updatedAt: this.now() })
        .where(eq(iamUserIntegrations.id, r.id));
      if (err instanceof TokenRevokedError) {
        await this.markRevoked(r);
        return { ok: false, skipped: 'revoked' };
      }
      await this.markError(r, 'google_unavailable');
      throw err;
    }
    await this.dbs.db
      .update(iamUserIntegrations)
      .set({
        syncState: { events: state },
        externalRef: calendarId,
        status: 'active',
        lastError: null,
        lastSyncedAt: this.now(),
        updatedAt: this.now(),
      })
      .where(eq(iamUserIntegrations.id, r.id));
    this.logger.info({ upserted, deleted, events: Object.keys(state).length }, 'calendar.sync');
    return { ok: true, upserted, deleted };
  }

  private async recreateCalendar(r: Row, access: string, tz: string): Promise<string> {
    const id = await this.client().createCalendar(access, {
      summary: CALENDAR_NAME,
      description: 'Allingo study plan',
      timeZone: tz,
    });
    await this.dbs.db
      .update(iamUserIntegrations)
      .set({ externalRef: id, syncState: { events: {} }, updatedAt: this.now() })
      .where(eq(iamUserIntegrations.id, r.id));
    return id;
  }

  private async markError(r: Row, code: string): Promise<void> {
    await this.dbs.db
      .update(iamUserIntegrations)
      .set({ status: 'error', lastError: code, updatedAt: this.now() })
      .where(eq(iamUserIntegrations.id, r.id));
  }

  private async markRevoked(r: Row): Promise<void> {
    await this.dbs.db
      .update(iamUserIntegrations)
      .set({
        status: 'revoked',
        lastError: 'token_revoked',
        accessTokenEnc: null,
        accessExpiresAt: null,
        updatedAt: this.now(),
      })
      .where(eq(iamUserIntegrations.id, r.id));
    this.logger.warn({ provider: PROVIDER }, 'calendar access revoked by user');
    await this.notify
      .send(
        r.userId,
        'growth.calendar_disconnected',
        {},
        { dedupeKey: `calendar_revoked:${r.id}:${r.connectedAt.getTime()}` },
      )
      .catch((err: Error) =>
        this.logger.warn({ err: err.message.slice(0, 200) }, 'calendar revoked notification failed'),
      );
  }

  /** Job calendar.sync_all (hằng đêm): đưa job đồng bộ cho mọi kết nối còn hiệu lực */
  async syncAll(): Promise<{ queued: number }> {
    if (!this.google) return { queued: 0 };
    const rows = await this.dbs.db
      .select({ userId: iamUserIntegrations.userId })
      .from(iamUserIntegrations)
      .where(and(eq(iamUserIntegrations.provider, PROVIDER), inArray(iamUserIntegrations.status, ['active', 'error'])));
    let queued = 0;
    for (const r of rows) {
      await this.enqueueSync(r.userId, 0)
        .then(() => queued++)
        .catch((err: Error) => this.logger.warn({ err: err.message.slice(0, 200) }, 'calendar.sync enqueue failed'));
    }
    return { queued };
  }
}
