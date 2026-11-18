import { Controller, Delete, Get, HttpCode, Inject, Patch, Post, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  cursorQuerySchema,
  notificationItemSchema,
  adminTestNotificationInputSchema,
  adminTestNotificationResultSchema,
  notificationPreferencesPatchSchema,
  notificationPreferencesSchema,
  pageSchema,
  pushSubscriptionInputSchema,
  pushSubscriptionSchema,
  mobilePushTokenInputSchema,
  mobilePushTokenSchema,
  vapidPublicKeySchema,
  notificationManagePatchSchema,
  notificationManageSchema,
  notificationReadAllResultSchema,
  unsubscribeResultSchema,
  unsubscribeTokenQuerySchema,
  type AdminTestNotificationInput,
  type NotificationPreferencesPatch,
  type PushSubscriptionInput,
  type MobilePushTokenInput,
} from '@allingo/schemas';
import { ENV, type Env } from '../../config/env.js';
import { CurrentUser, Public, Roles, type AuthUser } from '../../shared/auth/auth.guard.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { ApiZod, ZodBody, ZodParams, ZodQuery } from '../../shared/http/zod.js';
import { NotificationsService } from './notifications.service.js';
import { NotificationService } from './notify/notification.service.js';

const subParam = z.object({ subscriptionId: z.uuid() });
const tokenParam = z.object({ tokenId: z.uuid() });
const notificationParam = z.object({ notificationId: z.uuid() });
const inboxQuery = cursorQuerySchema.extend({ unread: z.stringbool().optional() });

/** Tuỳ chọn thông báo + đăng ký Web Push của người dùng (S6) */
@ApiTags('Growth')
@Controller('me')
export class MeNotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('notification-preferences')
  @ApiZod({ responses: { 200: notificationPreferencesSchema } })
  get(@CurrentUser() user: AuthUser) {
    return this.notifications.getPreferences(user.id);
  }

  @Patch('notification-preferences')
  @ApiZod({ body: notificationPreferencesPatchSchema, responses: { 200: notificationPreferencesSchema, 400: 'empty' } })
  patch(@CurrentUser() user: AuthUser, @ZodBody(notificationPreferencesPatchSchema) body: NotificationPreferencesPatch) {
    return this.notifications.updatePreferences(user.id, body);
  }

  /**
   * Thông báo in-app (S7 billing; S8 mọi mẫu NotificationService) – mới nhất trước, `unread=true` chỉ chưa đọc, kèm `unread_count`.
   * Web dịch theo `template_code` + `payload` (dự phòng `title`/`body` đã dựng). Realtime: Socket.IO `notification.new`.
   */
  @Get('notifications')
  @ApiZod({ query: inboxQuery, responses: { 200: pageSchema(notificationItemSchema).extend({ unread_count: z.number().int() }) } })
  inbox(@CurrentUser() user: AuthUser, @ZodQuery(inboxQuery) q: z.infer<typeof inboxQuery>) {
    return this.notifications.listInApp(user.id, q.cursor, q.limit, { unread: q.unread });
  }

  /** Đánh dấu đã đọc (idempotent); thông báo của người khác → 404 */
  @Post('notifications/:notificationId/read')
  @HttpCode(200)
  @ApiZod({ responses: { 200: notificationItemSchema, 404: 'empty' } })
  read(@CurrentUser() user: AuthUser, @ZodParams(notificationParam) p: z.infer<typeof notificationParam>) {
    return this.notifications.markRead(user.id, p.notificationId);
  }

  @Post('notifications/read-all')
  @HttpCode(200)
  @ApiZod({ responses: { 200: notificationReadAllResultSchema } })
  readAll(@CurrentUser() user: AuthUser) {
    return this.notifications.markAllRead(user.id);
  }

  @Get('push-subscriptions')
  @ApiZod({ responses: { 200: pageSchema(pushSubscriptionSchema) } })
  async list(@CurrentUser() user: AuthUser) {
    return { data: await this.notifications.listSubscriptions(user.id), next_cursor: null };
  }

  /** 201 mới, 200 đã có (cùng endpoint); push chưa cấu hình → 503 feature_disabled */
  @Post('push-subscriptions')
  @HttpCode(201)
  @ApiZod({ body: pushSubscriptionInputSchema, responses: { 200: pushSubscriptionSchema, 201: pushSubscriptionSchema, 400: 'empty', 503: 'empty' } })
  async subscribe(@CurrentUser() user: AuthUser, @ZodBody(pushSubscriptionInputSchema) body: PushSubscriptionInput, @Res({ passthrough: true }) reply: FastifyReply) {
    const r = await this.notifications.subscribe(user.id, body);
    if (r.created === false) void reply.status(200);
    return r;
  }

  @Delete('push-subscriptions/:subscriptionId')
  @HttpCode(204)
  @ApiZod({ responses: { 204: 'empty', 404: 'empty' } })
  async unsubscribe(@CurrentUser() user: AuthUser, @ZodParams(subParam) p: z.infer<typeof subParam>) {
    await this.notifications.unsubscribe(user.id, p.subscriptionId);
  }

  // Đợt 6 (S216): token Expo push của app mobile
  @Get('push-tokens')
  @ApiZod({ responses: { 200: pageSchema(mobilePushTokenSchema) } })
  async listTokens(@CurrentUser() user: AuthUser) {
    return { data: await this.notifications.listMobileTokens(user.id), next_cursor: null };
  }

  /** 201 mới, 200 đã có (cùng token – chuyển sang người dùng hiện tại); Expo push tắt → 503 feature_disabled */
  @Post('push-tokens')
  @HttpCode(201)
  @ApiZod({ body: mobilePushTokenInputSchema, responses: { 200: mobilePushTokenSchema, 201: mobilePushTokenSchema, 400: 'empty', 503: 'empty' } })
  async registerToken(@CurrentUser() user: AuthUser, @ZodBody(mobilePushTokenInputSchema) body: MobilePushTokenInput, @Res({ passthrough: true }) reply: FastifyReply) {
    const r = await this.notifications.registerMobileToken(user.id, body);
    if (r.created === false) void reply.status(200);
    return r;
  }

  @Delete('push-tokens/:tokenId')
  @HttpCode(204)
  @ApiZod({ responses: { 204: 'empty', 404: 'empty' } })
  async deleteToken(@CurrentUser() user: AuthUser, @ZodParams(tokenParam) p: z.infer<typeof tokenParam>) {
    await this.notifications.deleteMobileToken(user.id, p.tokenId);
  }
}

/**
 * Huỷ đăng ký / quản lý thông báo bằng link ký HMAC trong email (S8, không cần đăng nhập). GET không đổi trạng thái (email client
 * hay tải trước link) – chuyển tới trang quản lý của web; POST one-click theo RFC 8058 (`List-Unsubscribe-Post`).
 */
@ApiTags('Growth')
@Controller('notifications')
export class NotificationLinksController {
  constructor(
    private readonly notify: NotificationService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Public()
  @Get('unsubscribe')
  @ApiZod({ query: unsubscribeTokenQuerySchema, responses: { 302: 'empty', 400: 'empty' } })
  async unsubscribePage(@ZodQuery(unsubscribeTokenQuerySchema) q: z.infer<typeof unsubscribeTokenQuerySchema>, @Res() reply: FastifyReply) {
    const v = await this.notify.manageGet(q.token);
    const u = new URL(`${this.env.WEB_PUBLIC_URL.replace(/\/+$/, '')}/notifications/manage`);
    u.searchParams.set('token', q.token);
    u.searchParams.set('unsubscribe', v.token_category);
    return reply.status(302).header('location', u.toString()).send();
  }

  @Public()
  @Post('unsubscribe')
  @HttpCode(200)
  @ApiZod({ query: unsubscribeTokenQuerySchema, responses: { 200: unsubscribeResultSchema, 400: 'empty' } })
  unsubscribe(@ZodQuery(unsubscribeTokenQuerySchema) q: z.infer<typeof unsubscribeTokenQuerySchema>) {
    return this.notify.unsubscribe(q.token);
  }

  @Public()
  @Get('manage')
  @ApiZod({ query: unsubscribeTokenQuerySchema, responses: { 200: notificationManageSchema, 400: 'empty' } })
  manage(@ZodQuery(unsubscribeTokenQuerySchema) q: z.infer<typeof unsubscribeTokenQuerySchema>) {
    return this.notify.manageGet(q.token);
  }

  @Public()
  @Patch('manage')
  @ApiZod({ query: unsubscribeTokenQuerySchema, body: notificationManagePatchSchema, responses: { 200: notificationManageSchema, 400: 'empty' } })
  managePatch(@ZodQuery(unsubscribeTokenQuerySchema) q: z.infer<typeof unsubscribeTokenQuerySchema>, @ZodBody(notificationManagePatchSchema) body: z.infer<typeof notificationManagePatchSchema>) {
    return this.notify.managePatch(q.token, body);
  }
}

/** Khoá công khai VAPID (không cần đăng nhập) */
@ApiTags('Growth')
@Controller('push')
export class PushPublicController {
  constructor(private readonly notifications: NotificationsService) {}

  @Public()
  @Get('vapid-public-key')
  @ApiZod({ responses: { 200: vapidPublicKeySchema } })
  key() {
    return this.notifications.vapidPublicKey();
  }
}

/** Admin gửi thử "Đến giờ học" (S6; lịch tự động ở S9) */
@ApiTags('Admin')
@Controller('admin/notifications')
@Roles('admin', 'superadmin')
export class AdminNotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  @Post('test')
  @HttpCode(200)
  @ApiZod({ body: adminTestNotificationInputSchema, responses: { 200: adminTestNotificationResultSchema, 404: 'empty', 503: 'empty' } })
  async test(@CurrentUser() actor: AuthUser, @ZodBody(adminTestNotificationInputSchema) body: AdminTestNotificationInput) {
    const target = body.user_id ?? actor.id;
    const r = await this.notifications.sendPush(target, body);
    await this.audit.log({ actorUserId: actor.id, actorRole: 'admin', action: 'notification.test_push', entityType: 'user', entityId: target, after: { template_code: body.template_code, status: r.status, sent: r.sent, failed: r.failed, removed: r.removed } });
    return r;
  }
}
