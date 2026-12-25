import { Inject, Injectable, Optional, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import {
  NOTIFICATION_FREQUENCY,
  type AdminTestNotificationInput,
  type AdminTestNotificationResult,
  type NotificationCategories,
  type NotificationItem,
  type NotificationPreferences,
  type NotificationPreferencesPatch,
  type PushPayload,
  type PushSubscriptionInput,
  type PushSubscriptionView,
  type MobilePushTokenInput,
  type MobilePushTokenView,
} from '@allingo/schemas';
import { ENV, type Env } from '../../config/env.js';
import { DbService } from '../../shared/db/db.module.js';
import { PersonalDataRegistry } from '../../shared/events/personal-data.registry.js';
import { decodeCursor, encodeCursor } from '../../shared/http/cursor.js';
import { FeatureDisabled, NotFound } from '../../shared/http/errors.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { ConsentsService, UsersService } from '../iam/index.js';
import { PUSH_SENDER, type PushSender } from './push/push-sender.js';
import { EXPO_PUSH_SENDER, type ExpoMessage, type ExpoPushSender } from './push/expo-push-sender.js';

const { opsNotificationPreferences, opsPushSubscriptions, opsNotifications, opsMobilePushTokens } = schema;
type TokenRow = typeof opsMobilePushTokens.$inferSelect;
type SubRow = typeof opsPushSubscriptions.$inferSelect;
type NotificationRow = typeof opsNotifications.$inferSelect;

/** Mặc định theo DDL ops.notification_preferences (S8: categories – marketing email/push tắt tới khi có đồng ý marketing) */
export const DEFAULT_CATEGORIES: NotificationCategories = {
  learning: { email: true, push: true, inapp: true },
  billing: { email: true, push: true, inapp: true },
  marketing: { email: false, push: false, inapp: true },
};
export const DEFAULT_PREFERENCES: Omit<NotificationPreferences, 'updated_at' | 'push_subscriptions'> = {
  channels: { email: true, push: true, zalo: false, inapp: true },
  quiet_hours: { start: '22:00', end: '07:00' },
  reminder_times: ['20:00'],
  categories: DEFAULT_CATEGORIES,
  frequency: { ...NOTIFICATION_FREQUENCY },
  timezone: 'Asia/Ho_Chi_Minh',
};

const originOf = (endpoint: string): string => {
  try {
    return new URL(endpoint).origin;
  } catch {
    return 'invalid';
  }
};

function mergeCategories(base: NotificationCategories, patch: unknown): NotificationCategories {
  const p = (patch ?? {}) as Partial<Record<keyof NotificationCategories, Partial<NotificationCategories['learning']>>>;
  return {
    learning: { ...base.learning, ...(p.learning ?? {}) },
    billing: { ...base.billing, ...(p.billing ?? {}) },
    marketing: { ...base.marketing, ...(p.marketing ?? {}) },
  };
}

export interface PushDelivery {
  sent: number;
  failed: number;
  removed: number;
  results: AdminTestNotificationResult['results'];
}

/**
 * Tuỳ chọn thông báo, đăng ký Web Push, hộp thư in-app (growth – S6/S7, S8: theo loại × kênh, đọc/đọc tất cả, đẩy push dùng chung).
 * Gửi đa kênh theo mẫu: NotificationService (notify/notification.service.ts). Dữ liệu cá nhân: purger xoá đăng ký + tuỳ chọn.
 */
@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = getLogger({ component: 'growth.notifications' });

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PUSH_SENDER) private readonly sender: PushSender | null,
    private readonly dbs: DbService,
    private readonly users: UsersService,
    private readonly consents: ConsentsService,
    private readonly personalData: PersonalDataRegistry,
    @Optional() @Inject(EXPO_PUSH_SENDER) private readonly expo: ExpoPushSender | null = null,
  ) {}

  onModuleInit(): void {
    this.personalData.register('growth.push', async (userId) => {
      const subs = await this.dbs.db.delete(opsPushSubscriptions).where(eq(opsPushSubscriptions.userId, userId)).returning({ id: opsPushSubscriptions.id });
      // Đợt 6: token Expo của app mobile
      const tokens = await this.dbs.db.delete(opsMobilePushTokens).where(eq(opsMobilePushTokens.userId, userId)).returning({ id: opsMobilePushTokens.id });
      const prefs = await this.dbs.db.delete(opsNotificationPreferences).where(eq(opsNotificationPreferences.userId, userId)).returning({ id: opsNotificationPreferences.userId });
      return subs.length + tokens.length + prefs.length;
    });
  }

  /** Web Push bật khi có khoá VAPID (hoặc sender memory ở test) */
  get webPushEnabled(): boolean {
    return !!this.sender;
  }

  /** Đợt 6: push app mobile (Expo) – tắt khi EXPO_PUSH_MODE=off */
  get mobilePushEnabled(): boolean {
    return !!this.expo;
  }

  /** Kênh push bật khi có ít nhất một đường gửi (web hoặc mobile) */
  get pushEnabled(): boolean {
    return this.webPushEnabled || this.mobilePushEnabled;
  }

  vapidPublicKey(): { public_key: string | null; enabled: boolean } {
    return { public_key: this.env.VAPID_PUBLIC_KEY ?? null, enabled: this.webPushEnabled };
  }

  // ------------------------------------------------------------------ in-app
  /**
   * Thông báo trong ứng dụng không qua mẫu (S7 – giữ tương thích): `ops.notifications` channel `inapp`, status `sent`, idempotent
   * theo `dedupe_key`. S8 dùng NotificationService.send (mẫu đa kênh).
   */
  async notifyInApp(userId: string, input: { template_code: string; payload: Record<string, unknown>; dedupe_key: string }): Promise<{ id: string; created: boolean }> {
    return this.dbs.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`notif:${input.dedupe_key}`}))`);
      const [hit] = await tx
        .select({ id: opsNotifications.id })
        .from(opsNotifications)
        .where(and(eq(opsNotifications.userId, userId), eq(opsNotifications.templateCode, input.template_code), eq(opsNotifications.channel, 'inapp'), sql`${opsNotifications.payload}->>'dedupe_key' = ${input.dedupe_key}`))
        .limit(1);
      if (hit) return { id: hit.id, created: false };
      const now = new Date();
      const [row] = await tx
        .insert(opsNotifications)
        .values({ userId, channel: 'inapp', templateCode: input.template_code, payload: { ...input.payload, dedupe_key: input.dedupe_key }, status: 'sent', scheduledAt: now, sentAt: now })
        .returning({ id: opsNotifications.id });
      return { id: row!.id, created: true };
    });
  }

  toItem(r: NotificationRow): NotificationItem {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' ? v : null);
    return { id: r.id, channel: r.channel, template_code: r.templateCode, payload: p, status: r.status, scheduled_at: r.scheduledAt.toISOString(), sent_at: r.sentAt?.toISOString() ?? null, read_at: r.readAt?.toISOString() ?? null, category: str(p.category), title: str(p.title), body: str(p.body), url: str(p.url) };
  }

  async unreadCount(userId: string): Promise<number> {
    const [r] = await this.dbs.db.select({ n: sql<number>`count(*)::int` }).from(opsNotifications).where(and(eq(opsNotifications.userId, userId), eq(opsNotifications.channel, 'inapp'), eq(opsNotifications.status, 'sent')));
    return r?.n ?? 0;
  }

  /** GET /me/notifications – thông báo in-app mới nhất trước (cursor); `unread=true` chỉ chưa đọc; kèm `unread_count` */
  async listInApp(userId: string, cursor: string | undefined, limit: number, opts: { unread?: boolean } = {}) {
    const c = decodeCursor<{ t: string; id: string }>(cursor);
    const rows = await this.dbs.db
      .select()
      .from(opsNotifications)
      .where(and(eq(opsNotifications.userId, userId), eq(opsNotifications.channel, 'inapp'), opts.unread ? eq(opsNotifications.status, 'sent') : sql`${opsNotifications.status} in ('sent','read')`, c ? sql`(${opsNotifications.scheduledAt}, ${opsNotifications.id}) < (${c.t}::timestamptz, ${c.id}::uuid)` : undefined))
      .orderBy(desc(opsNotifications.scheduledAt), desc(opsNotifications.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      data: page.map((r) => this.toItem(r)),
      next_cursor: rows.length > limit && last ? encodeCursor({ t: last.scheduledAt.toISOString(), id: last.id }) : null,
      unread_count: await this.unreadCount(userId),
    };
  }

  /** POST /me/notifications/{id}/read – idempotent; thông báo của người khác → 404 */
  async markRead(userId: string, id: string): Promise<NotificationItem> {
    const [row] = await this.dbs.db.select().from(opsNotifications).where(and(eq(opsNotifications.id, id), eq(opsNotifications.userId, userId), eq(opsNotifications.channel, 'inapp'))).limit(1);
    if (!row) throw new NotFound('notification', id);
    if (row.status === 'read') return this.toItem(row);
    const [u] = await this.dbs.db.update(opsNotifications).set({ status: 'read', readAt: new Date() }).where(and(eq(opsNotifications.id, id), eq(opsNotifications.userId, userId))).returning();
    return this.toItem(u!);
  }

  /** POST /me/notifications/read-all */
  async markAllRead(userId: string): Promise<{ updated: number; unread_count: number }> {
    const rows = await this.dbs.db
      .update(opsNotifications)
      .set({ status: 'read', readAt: new Date() })
      .where(and(eq(opsNotifications.userId, userId), eq(opsNotifications.channel, 'inapp'), eq(opsNotifications.status, 'sent')))
      .returning({ id: opsNotifications.id });
    return { updated: rows.length, unread_count: 0 };
  }

  // ------------------------------------------------------------------ tuỳ chọn
  async getPreferences(userId: string): Promise<NotificationPreferences> {
    const [row] = await this.dbs.db.select().from(opsNotificationPreferences).where(eq(opsNotificationPreferences.userId, userId)).limit(1);
    const cnt = { n: await this.subscriptionCount(userId) };
    if (!row) {
      // Chưa lưu tuỳ chọn: email marketing theo đồng ý marketing lúc đăng ký (PDPL/NĐ 13 – cần đồng ý)
      const marketing = await this.consents.has(userId, 'marketing').catch(() => false);
      return { ...DEFAULT_PREFERENCES, categories: mergeCategories(DEFAULT_CATEGORIES, { marketing: { email: marketing } }), push_subscriptions: cnt?.n ?? 0 };
    }
    return {
      channels: { ...DEFAULT_PREFERENCES.channels, ...((row.channels as Record<string, boolean>) ?? {}) },
      quiet_hours: (row.quietHours as NotificationPreferences['quiet_hours']) ?? DEFAULT_PREFERENCES.quiet_hours,
      reminder_times: row.reminderTimes ?? DEFAULT_PREFERENCES.reminder_times,
      updated_at: row.updatedAt.toISOString(),
      push_subscriptions: cnt?.n ?? 0,
      categories: mergeCategories(DEFAULT_CATEGORIES, row.categories),
      frequency: { ...NOTIFICATION_FREQUENCY },
      timezone: 'Asia/Ho_Chi_Minh',
    };
  }

  async updatePreferences(userId: string, patch: NotificationPreferencesPatch): Promise<NotificationPreferences> {
    const cur = await this.getPreferences(userId);
    const channels = { ...cur.channels, ...(patch.channels ?? {}) };
    const quietHours = patch.quiet_hours ?? cur.quiet_hours;
    const reminderTimes = patch.reminder_times ? [...new Set(patch.reminder_times)].sort() : cur.reminder_times;
    const categories = mergeCategories(cur.categories ?? DEFAULT_CATEGORIES, patch.categories);
    await this.dbs.db
      .insert(opsNotificationPreferences)
      .values({ userId, channels, quietHours, reminderTimes, categories, updatedAt: new Date() })
      .onConflictDoUpdate({ target: opsNotificationPreferences.userId, set: { channels, quietHours, reminderTimes, categories, updatedAt: new Date() } });
    return this.getPreferences(userId);
  }

  // ------------------------------------------------------------------ đăng ký push
  private toView(r: SubRow, created?: boolean): PushSubscriptionView {
    return { id: r.id, endpoint_origin: originOf(r.endpoint), user_agent: r.userAgent ?? null, locale: r.locale ?? null, created_at: r.createdAt.toISOString(), last_success_at: r.lastSuccessAt?.toISOString() ?? null, expires_at: r.expiresAt?.toISOString() ?? null, ...(created === undefined ? {} : { created }) };
  }

  async listSubscriptions(userId: string): Promise<PushSubscriptionView[]> {
    const rows = await this.dbs.db.select().from(opsPushSubscriptions).where(eq(opsPushSubscriptions.userId, userId)).orderBy(desc(opsPushSubscriptions.createdAt));
    return rows.map((r) => this.toView(r));
  }

  /** Số thiết bị nhận push: trình duyệt (Web Push) + app mobile (Expo – Đợt 6) */
  async subscriptionCount(userId: string): Promise<number> {
    const [cnt] = await this.dbs.db.select({ n: sql<number>`count(*)::int` }).from(opsPushSubscriptions).where(eq(opsPushSubscriptions.userId, userId));
    const [mob] = await this.dbs.db.select({ n: sql<number>`count(*)::int` }).from(opsMobilePushTokens).where(eq(opsMobilePushTokens.userId, userId));
    return (cnt?.n ?? 0) + (mob?.n ?? 0);
  }

  /** Idempotent theo endpoint: đã có → cập nhật khoá/người dùng (thiết bị đổi tài khoản), created=false */
  async subscribe(userId: string, input: PushSubscriptionInput): Promise<PushSubscriptionView> {
    if (!this.webPushEnabled) throw new FeatureDisabled('push');
    const values = {
      userId,
      endpoint: input.endpoint,
      p256Dh: input.keys.p256dh,
      auth: input.keys.auth,
      expiresAt: input.expirationTime ? new Date(input.expirationTime) : null,
      userAgent: input.user_agent?.slice(0, 300) ?? null,
      locale: input.locale ?? null,
    };
    const [existing] = await this.dbs.db.select({ id: opsPushSubscriptions.id }).from(opsPushSubscriptions).where(eq(opsPushSubscriptions.endpoint, input.endpoint)).limit(1);
    const [row] = await this.dbs.db
      .insert(opsPushSubscriptions)
      .values(values)
      .onConflictDoUpdate({ target: opsPushSubscriptions.endpoint, set: { userId, p256Dh: values.p256Dh, auth: values.auth, expiresAt: values.expiresAt, userAgent: values.userAgent, locale: values.locale, failureCount: 0 } })
      .returning();
    return this.toView(row!, !existing);
  }

  async unsubscribe(userId: string, subscriptionId: string): Promise<void> {
    const r = await this.dbs.db.delete(opsPushSubscriptions).where(and(eq(opsPushSubscriptions.id, subscriptionId), eq(opsPushSubscriptions.userId, userId))).returning({ id: opsPushSubscriptions.id });
    if (!r.length) throw new NotFound('push_subscription', subscriptionId);
  }

  // ------------------------------------------------------------------ Đợt 6: token Expo của app mobile
  private tokenView(r: TokenRow, created?: boolean): MobilePushTokenView {
    return { id: r.id, platform: r.platform as MobilePushTokenView['platform'], app_version: r.appVersion ?? null, locale: r.locale ?? null, created_at: r.createdAt.toISOString(), last_success_at: r.lastSuccessAt?.toISOString() ?? null, ...(created === undefined ? {} : { created }) };
  }

  async listMobileTokens(userId: string): Promise<MobilePushTokenView[]> {
    const rows = await this.dbs.db.select().from(opsMobilePushTokens).where(eq(opsMobilePushTokens.userId, userId)).orderBy(desc(opsMobilePushTokens.createdAt));
    return rows.map((r) => this.tokenView(r));
  }

  /** Idempotent theo token: đã có → cập nhật nền tảng/phiên bản và chuyển sang người dùng hiện tại (máy đổi tài khoản) */
  async registerMobileToken(userId: string, input: MobilePushTokenInput): Promise<MobilePushTokenView> {
    if (!this.mobilePushEnabled) throw new FeatureDisabled('push');
    const [existing] = await this.dbs.db.select({ id: opsMobilePushTokens.id }).from(opsMobilePushTokens).where(eq(opsMobilePushTokens.token, input.token)).limit(1);
    const set = { userId, platform: input.platform, appVersion: input.app_version ?? null, locale: input.locale ?? null, failureCount: 0 };
    const [row] = await this.dbs.db
      .insert(opsMobilePushTokens)
      .values({ token: input.token, ...set })
      .onConflictDoUpdate({ target: opsMobilePushTokens.token, set })
      .returning();
    return this.tokenView(row!, !existing);
  }

  async deleteMobileToken(userId: string, tokenId: string): Promise<void> {
    const r = await this.dbs.db.delete(opsMobilePushTokens).where(and(eq(opsMobilePushTokens.id, tokenId), eq(opsMobilePushTokens.userId, userId))).returning({ id: opsMobilePushTokens.id });
    if (!r.length) throw new NotFound('push_token', tokenId);
  }

  // ------------------------------------------------------------------ gửi push
  /**
   * Đẩy một payload tới MỌI thiết bị của người dùng (S6, dùng chung với NotificationService – S8). Endpoint 404/410 → xoá
   * đăng ký; lỗi khác tăng failure_count. Không log endpoint/khoá (định danh thiết bị).
   */
  async pushToUser(userId: string, payload: PushPayload, opts: { topic?: string; urgency?: 'very-low' | 'low' | 'normal' | 'high' } = {}): Promise<PushDelivery> {
    if (!this.pushEnabled) throw new FeatureDisabled('push');
    const results: AdminTestNotificationResult['results'] = [];
    if (this.expo) results.push(...(await this.pushToMobile(this.expo, userId, payload, opts.urgency)));
    const sender = this.sender;
    const subs = sender ? await this.dbs.db.select().from(opsPushSubscriptions).where(eq(opsPushSubscriptions.userId, userId)) : [];
    const body = JSON.stringify(payload);
    for (const s of subs) {
      const r = await sender!.send({ endpoint: s.endpoint, p256dh: s.p256Dh, auth: s.auth }, body, { ttlSeconds: this.env.PUSH_TTL_SECONDS, topic: (opts.topic ?? payload.template_code).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32), urgency: opts.urgency ?? 'normal' });
      if (r.ok) await this.dbs.db.update(opsPushSubscriptions).set({ lastSuccessAt: new Date(), failureCount: 0 }).where(eq(opsPushSubscriptions.id, s.id));
      else if (r.gone) await this.dbs.db.delete(opsPushSubscriptions).where(eq(opsPushSubscriptions.id, s.id));
      else await this.dbs.db.update(opsPushSubscriptions).set({ failureCount: sql`least(${opsPushSubscriptions.failureCount} + 1, 32000)` }).where(eq(opsPushSubscriptions.id, s.id));
      results.push({ subscription_id: s.id, ok: r.ok, status_code: r.statusCode, removed: r.gone });
    }
    const sent = results.filter((r) => r.ok).length;
    return { sent, failed: results.length - sent, removed: results.filter((r) => r.removed).length, results };
  }

  /**
   * Đợt 6 (S216): gửi qua Expo tới mọi token app của người dùng (một request ≤ 100 tin). `data.url` là đường dẫn web – app tự
   * ánh xạ sang màn hình. DeviceNotRegistered → xoá token; lỗi khác tăng failure_count.
   */
  private async pushToMobile(expo: ExpoPushSender, userId: string, payload: PushPayload, urgency?: 'very-low' | 'low' | 'normal' | 'high'): Promise<AdminTestNotificationResult['results']> {
    const tokens = await this.dbs.db.select().from(opsMobilePushTokens).where(eq(opsMobilePushTokens.userId, userId));
    if (!tokens.length) return [];
    const messages: ExpoMessage[] = tokens.map((t) => ({
      to: t.token,
      title: payload.title,
      body: payload.body,
      data: { url: payload.url, notification_id: payload.notification_id, template_code: payload.template_code },
      sound: 'default',
      priority: urgency === 'high' ? 'high' : 'default',
      ttl: this.env.PUSH_TTL_SECONDS,
      channelId: 'default',
    }));
    const tickets = await expo.send(messages);
    const out: AdminTestNotificationResult['results'] = [];
    for (const [i, t] of tokens.entries()) {
      const r = tickets[i] ?? { ok: false, gone: false };
      if (r.ok) await this.dbs.db.update(opsMobilePushTokens).set({ lastSuccessAt: new Date(), failureCount: 0 }).where(eq(opsMobilePushTokens.id, t.id));
      else if (r.gone) await this.dbs.db.delete(opsMobilePushTokens).where(eq(opsMobilePushTokens.id, t.id));
      else await this.dbs.db.update(opsMobilePushTokens).set({ failureCount: sql`least(${opsMobilePushTokens.failureCount} + 1, 32000)` }).where(eq(opsMobilePushTokens.id, t.id));
      out.push({ subscription_id: t.id, ok: r.ok, status_code: null, removed: r.gone });
    }
    return out;
  }

  /** Admin gửi thử (S6): ghi ops.notifications (push, template_code), bỏ qua giờ yên lặng; tắt push → skipped (trừ `force`) */
  async sendPush(userId: string, input: AdminTestNotificationInput): Promise<AdminTestNotificationResult> {
    if (!this.pushEnabled) throw new FeatureDisabled('push');
    const user = await this.users.findById(userId);
    if (!user) throw new NotFound('user', userId);
    const prefs = await this.getPreferences(userId);
    if (prefs.channels.push === false && !input.force) return { notification_id: null, user_id: userId, status: 'skipped', reason: 'push_disabled', sent: 0, failed: 0, removed: 0, results: [] };
    if (!(await this.subscriptionCount(userId))) return { notification_id: null, user_id: userId, status: 'skipped', reason: 'no_subscriptions', sent: 0, failed: 0, removed: 0, results: [] };
    const [n] = await this.dbs.db
      .insert(opsNotifications)
      .values({ userId, channel: 'push', templateCode: input.template_code, payload: { title: input.title ?? null, body: input.body ?? null, url: input.url, test: true }, status: 'scheduled' })
      .returning({ id: opsNotifications.id });
    const notificationId = n!.id;
    const payload: PushPayload = { v: 1, notification_id: notificationId, template_code: input.template_code, title: input.title ?? null, body: input.body ?? null, url: input.url, tag: `allingo-${input.template_code}`, locale: user.uiLocale ?? 'vi', sent_at: new Date().toISOString() };
    const d = await this.pushToUser(userId, payload, { topic: input.template_code });
    const status = d.sent > 0 ? 'sent' : 'failed';
    await this.dbs.db
      .update(opsNotifications)
      .set({ status, sentAt: d.sent > 0 ? new Date() : null, error: d.failed ? `${d.failed} failed (${d.removed} removed)` : null })
      .where(eq(opsNotifications.id, notificationId));
    this.logger.info({ notification_id: notificationId, sent: d.sent, failed: d.failed, removed: d.removed, sender: this.sender?.kind ?? null, expo: this.expo?.kind ?? null }, 'push notification sent');
    return { notification_id: notificationId, user_id: userId, status, reason: d.sent > 0 ? null : 'all_failed', ...d };
  }
}
