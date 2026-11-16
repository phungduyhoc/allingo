import { Controller, Get, Put, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { adminPlanConfigSchema, adminPlansUpdateSchema, type AdminPlansUpdate } from '@allingo/schemas';
import { CurrentUser, Roles, type AuthUser } from '../../shared/auth/auth.guard.js';
import { ApiZod, ZodBody } from '../../shared/http/zod.js';
import { AdminPlansService } from './admin-plans.service.js';

const meta = (req: FastifyRequest) => ({ ip: req.ip ?? null, userAgent: req.headers['user-agent'] ?? null });

/** Đợt 1 – cấu hình gói/giá/quota/bảng credit không cần deploy (admin/superadmin; MFA theo AuthGuard) */
@ApiTags('Admin')
@Controller('admin')
@Roles('admin', 'superadmin')
export class AdminPlansController {
  constructor(private readonly plans: AdminPlansService) {}

  @Get('plans')
  @ApiZod({ responses: { 200: adminPlanConfigSchema, 403: 'empty' } })
  config() {
    return this.plans.config();
  }

  @Put('plans')
  @ApiZod({ body: adminPlansUpdateSchema, responses: { 200: adminPlanConfigSchema, 400: 'empty', 403: 'empty', 404: 'empty' } })
  update(@CurrentUser() user: AuthUser, @ZodBody(adminPlansUpdateSchema) body: AdminPlansUpdate, @Req() req: FastifyRequest) {
    return this.plans.update(user, body, meta(req));
  }
}
