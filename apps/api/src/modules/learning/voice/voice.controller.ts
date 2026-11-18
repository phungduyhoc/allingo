import { Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  cursorQuerySchema,
  pageSchema,
  realtimeTokenInputSchema,
  realtimeTokenSchema,
  voiceSessionSchema,
  type RealtimeTokenInput,
} from '@allingo/schemas';
import { CurrentUser, Public, type AuthUser } from '../../../shared/auth/auth.guard.js';
import { ExamLocked } from '../../../shared/exam/exam-mode.js';
import { RateLimit } from '../../../shared/http/rate-limit.js';
import { ApiZod, ZodBody, ZodParams, ZodQuery } from '../../../shared/http/zod.js';
import { KillSwitch } from '../../billing/index.js';
import { VoiceSessionsService } from './voice-sessions.service.js';

const sessionParam = z.object({ sessionId: z.uuid() });
const listQuery = cursorQuerySchema.extend({ limit: z.coerce.number().int().min(1).max(50).default(20) });

/** Đợt 5 (ADR-0049) – voice realtime: cấp token phòng LiveKit, kết thúc phiên */
@ApiTags('AI')
@Controller('ai/realtime')
export class VoiceRealtimeController {
  constructor(private readonly voice: VoiceSessionsService) {}

  @Post('token')
  @HttpCode(201)
  @ExamLocked()
  @KillSwitch('ff.ai.voice_realtime')
  @RateLimit('explain')
  @ApiZod({
    body: realtimeTokenInputSchema,
    responses: {
      201: realtimeTokenSchema,
      400: 'empty',
      402: 'empty',
      403: 'empty',
      409: 'empty',
      429: 'empty',
      503: 'empty',
    },
  })
  token(@CurrentUser() user: AuthUser, @ZodBody(realtimeTokenInputSchema) body: RealtimeTokenInput) {
    return this.voice.issue(user, body);
  }

  @Post('sessions/:sessionId/end')
  @HttpCode(200)
  @ApiZod({ responses: { 200: voiceSessionSchema, 404: 'empty' } })
  end(@CurrentUser() user: AuthUser, @ZodParams(sessionParam) p: z.infer<typeof sessionParam>) {
    return this.voice.end(user, p.sessionId);
  }
}

@ApiTags('AI')
@Controller('me')
export class MeVoiceSessionsController {
  constructor(private readonly voice: VoiceSessionsService) {}

  @Get('voice-sessions')
  @ApiZod({ query: listQuery, responses: { 200: pageSchema(voiceSessionSchema) } })
  list(@CurrentUser() user: AuthUser, @ZodQuery(listQuery) q: z.infer<typeof listQuery>) {
    return this.voice.list(user.id, q.cursor, q.limit);
  }
}

/** Webhook LiveKit (công khai, xác minh JWT + SHA-256 thân) – người học rời phòng / phòng đóng → kết thúc, tính phút */
@ApiTags('Webhooks')
@Controller('webhooks')
export class LivekitWebhookController {
  constructor(private readonly voice: VoiceSessionsService) {}

  @Public()
  @Post('livekit')
  @HttpCode(200)
  @RateLimit('webhook_ip')
  @ApiZod({ responses: { 200: z.object({ ok: z.boolean(), handled: z.boolean() }), 401: 'empty' } })
  hook(@Req() req: FastifyRequest & { rawBody?: string }) {
    const raw = req.rawBody ?? (typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {}));
    const auth = req.headers.authorization;
    return this.voice.onWebhook(raw, typeof auth === 'string' ? auth : undefined);
  }
}
