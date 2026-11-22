import { Controller, Get, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { APP_MIN_VERSION_FLAG, LAUNCH_ACCESS_FLAG, appMinVersionSchema, parseAppMinVersion, type AppMinVersion } from '@allingo/schemas';
import { Public } from '../../shared/auth/auth.guard.js';
import { ApiZod } from '../../shared/http/zod.js';
import { FeatureFlagService, PUBLIC_FLAG_KEYS, type FlagValue } from './feature-flags.service.js';
import { LaunchAccessService } from './launch-access.service.js';

export const publicFlagsSchema = z.object({
  flags: z.record(z.string(), z.boolean()),
  ttl_sec: z.number().int(),
  evaluated_at: z.string(),
  /** v1.2 – R1: năm ra mắt đang chạy cho người gọi → mốc kết thúc (ISO); không chạy → null (trang công khai/bảng giá hiển thị) */
  launch_access_ends_at: z.string().nullable().optional(),
  /** v1.2 – R4: phiên bản app mobile tối thiểu (cờ `ff.app.min_version` bật + có mức iOS/Android hợp lệ); không áp → null */
  app_min_version: appMinVersionSchema.nullable().optional(),
});

/** v1.2 – R4 (thuần): cờ bật cho người gọi → cấu hình công khai đọc khoan dung từ `rules.config`; tắt/thiếu mức → null */
export function publicAppMinVersion(enabled: boolean, flag: FlagValue | null): AppMinVersion | null {
  return enabled ? parseAppMinVersion(flag?.rules?.config) : null;
}

/**
 * GET /flags (v1.1 – S11): cờ công khai đã đánh giá cho người gọi (ẩn danh hoặc đăng nhập – rollout theo user/percent).
 * Chỉ boolean của PUBLIC_FLAG_KEYS; không trả rules/user_ids/config. Client tự làm mới mỗi `ttl_sec`; HTTP `private, no-cache`
 * (không để cache trình duyệt trả cờ cũ ngay sau 503 `feature_disabled` – phát hiện ở giao diện S11).
 * v1.2 – R1: `ff.billing.launch_access` = cờ bật cho người gọi VÀ chưa qua `ends_at`; kèm `launch_access_ends_at`. Quyền thật của
 * từng người (khách không được) xem GET /me/entitlements.
 * v1.2 – R4: `ff.app.min_version` bật → kèm `app_min_version` (chỉ phần công khai của `rules.config`: mức iOS/Android, thông điệp,
 * URL cửa hàng) – app mobile chặn bằng màn "Cần cập nhật" khi phiên bản thấp hơn.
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
    // Cờ vừa đọc trong publicFlags → get() trúng cache trong process (không thêm truy vấn DB/Redis)
    const minVersion = publicAppMinVersion(!!flags[APP_MIN_VERSION_FLAG], await this.flags.get(APP_MIN_VERSION_FLAG));
    return {
      flags,
      ttl_sec: ttl,
      evaluated_at: new Date().toISOString(),
      launch_access_ends_at: launch?.endsAt.toISOString() ?? null,
      app_min_version: minVersion,
    };
  }
}

export { PUBLIC_FLAG_KEYS };
