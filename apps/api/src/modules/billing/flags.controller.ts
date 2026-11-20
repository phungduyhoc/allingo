import { Controller, Get, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { LAUNCH_ACCESS_FLAG } from '@allingo/schemas';
import { Public } from '../../shared/auth/auth.guard.js';
import { ApiZod } from '../../shared/http/zod.js';
import { FeatureFlagService, PUBLIC_FLAG_KEYS } from './feature-flags.service.js';
import { LaunchAccessService } from './launch-access.service.js';

export const publicFlagsSchema = z.object({
  flags: z.record(z.string(), z.boolean()),
  ttl_sec: z.number().int(),
  evaluated_at: z.string(),
  /** v1.2 – R1: năm ra mắt đang chạy cho người gọi → mốc kết thúc (ISO); không chạy → null (trang công khai/bảng giá hiển thị) */
  launch_access_ends_at: z.string().nullable().optional(),
});

/**
 * GET /flags (v1.1 – S11): cờ công khai đã đánh giá cho người gọi (ẩn danh hoặc đăng nhập – rollout theo user/percent).
 * Chỉ boolean của PUBLIC_FLAG_KEYS; không trả rules/user_ids/config. Client tự làm mới mỗi `ttl_sec`; HTTP `private, no-cache`
 * (không để cache trình duyệt trả cờ cũ ngay sau 503 `feature_disabled` – phát hiện ở giao diện S11).
 * v1.2 – R1: `ff.billing.launch_access` = cờ bật cho người gọi VÀ chưa qua `ends_at`; kèm `launch_access_ends_at`. Quyền thật của
 * từng người (khách không được) xem GET /me/entitlements.
 */
@ApiTags('Catalog')
@Controller('flags')
export class FlagsController {
  constructor(
    private readonly flags: FeatureFlagService,
    private readonly launch: LaunchAccessService,
  ) {}

  @Public()
  @Get()
  @ApiZod({ responses: { 200: publicFlagsSchema } })
  async list(@Req() req: FastifyRequest & { user?: { id: string } }, @Res({ passthrough: true }) reply: FastifyReply) {
    const ttl = 30;
    void reply.header('cache-control', 'private, no-cache');
    const userId = req.user?.id ?? null;
    const flags = await this.flags.publicFlags({ userId });
    const launch = await this.launch.publicState(userId);
    flags[LAUNCH_ACCESS_FLAG] = !!launch;
    return { flags, ttl_sec: ttl, evaluated_at: new Date().toISOString(), launch_access_ends_at: launch?.endsAt.toISOString() ?? null };
  }
}

export { PUBLIC_FLAG_KEYS };
