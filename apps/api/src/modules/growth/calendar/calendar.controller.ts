import { Controller, Delete, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import {
  calendarAuthorizeResultSchema,
  calendarConnectInputSchema,
  calendarIntegrationSchema,
  calendarSyncResultSchema,
  type CalendarConnectInput,
} from '@allingo/schemas';
import { CurrentUser, type AuthUser } from '../../../shared/auth/auth.guard.js';
import { ApiZod, ZodBody } from '../../../shared/http/zod.js';
import { CalendarIntegrationService } from './calendar.service.js';

function meta(req: FastifyRequest): { ip: string | null; userAgent: string | null } {
  return {
    ip: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 300) : null,
  };
}

/** Đợt 5 (ADR-0047) – kết nối Google Calendar: trạng thái, URL đồng ý OAuth, đổi code, đồng bộ ngay, ngắt kết nối */
@ApiTags('Growth')
@Controller('integrations/google-calendar')
export class CalendarIntegrationController {
  constructor(private readonly calendar: CalendarIntegrationService) {}

  @Get()
  @ApiZod({ responses: { 200: calendarIntegrationSchema } })
  status(@CurrentUser() user: AuthUser) {
    return this.calendar.status(user.id);
  }

  @Post()
  @HttpCode(200)
  @ApiZod({
    body: calendarConnectInputSchema,
    responses: { 200: calendarIntegrationSchema, 400: 'empty', 403: 'empty', 503: 'empty' },
  })
  connect(
    @CurrentUser() user: AuthUser,
    @ZodBody(calendarConnectInputSchema) body: CalendarConnectInput,
    @Req() req: FastifyRequest,
  ) {
    return this.calendar.connect(user, body, meta(req));
  }

  @Delete()
  @HttpCode(204)
  @ApiZod({ responses: { 204: 'empty' } })
  async disconnect(@CurrentUser() user: AuthUser, @Req() req: FastifyRequest): Promise<void> {
    await this.calendar.disconnect(user, meta(req));
  }

  @Post('authorize')
  @HttpCode(200)
  @ApiZod({ responses: { 200: calendarAuthorizeResultSchema, 403: 'empty', 503: 'empty' } })
  authorize(@CurrentUser() user: AuthUser) {
    return this.calendar.authorize(user);
  }

  @Post('sync')
  @HttpCode(202)
  @ApiZod({ responses: { 202: calendarSyncResultSchema, 404: 'empty', 409: 'empty' } })
  sync(@CurrentUser() user: AuthUser) {
    return this.calendar.requestSync(user);
  }
}
