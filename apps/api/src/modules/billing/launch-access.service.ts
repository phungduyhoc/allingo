import { Inject, Injectable } from '@nestjs/common';
import { LAUNCH_ACCESS_FLAG, parseLaunchAccessConfig, type AccessSource, type LaunchPlanKind } from '@allingo/schemas';
import { ENV, type Env } from '../../config/env.js';
import { CLOCK, type Clock } from '../../shared/clock/clock.module.js';
import { UserDirectory } from '../../shared/events/user-directory.js';
import { evaluateFlag, FeatureFlagService, flagFallback, type FlagValue } from './feature-flags.service.js';
import type { PlanKind } from './entitlement.service.js';

/** Cấu hình năm ra mắt đã chuẩn hoá (rules.config của `ff.billing.launch_access` + env cho ends_at) */
export interface LaunchAccessSettings {
  endsAt: Date;
  /** Hạn mức (billing.quotas) áp cho mọi người trong năm ra mắt */
  planKind: LaunchPlanKind;
  /** Gói lấy danh sách tính năng (billing.plans.features) */
  referencePlan: string;
  /** Credit tháng (job credit.grant_free_monthly) + credit chào mừng khi tài khoản đã xác minh */
  monthlyCredits: number;
  /** Ghế học viên miễn phí cho mỗi tổ chức B2B */
  orgSeats: number;
}

/** rules.config → cấu hình (trường hỏng → mặc định, ends_at thiếu/hỏng → env LAUNCH_ACCESS_ENDS_AT) */
export function launchSettings(flag: FlagValue | null, envEndsAt: string): LaunchAccessSettings {
  const c = parseLaunchAccessConfig(flag?.rules?.config);
  return { endsAt: new Date(c.ends_at ?? envEndsAt), planKind: c.plan_kind, referencePlan: c.reference_plan, monthlyCredits: c.monthly_credits, orgSeats: c.org_seats };
}

/**
 * Quyết định THUẦN (test ma trận): năm ra mắt áp cho chủ thể tại `now` khi
 *  (1) không phải tài khoản khách, (2) cờ bật cho chủ thể – cùng luật mọi cờ (user_ids luôn bật, percent theo bucket, plan_kinds,
 *  programs; chưa có dòng DB → mặc định theo môi trường), (3) now < ends_at (mốc kết thúc là thời điểm hết – không còn hiệu lực).
 */
export function resolveLaunchAccess(
  flag: FlagValue | null,
  input: { now: number; envEndsAt: string; appEnv: string; subjectId?: string | null; planKind?: string; program?: string; isGuest?: boolean },
): LaunchAccessSettings | null {
  if (input.isGuest) return null;
  if (!evaluateFlag(flag, { userId: input.subjectId ?? null, planKind: input.planKind, program: input.program }, flagFallback(LAUNCH_ACCESS_FLAG, input.appEnv), LAUNCH_ACCESS_FLAG)) return null;
  const s = launchSettings(flag, input.envEndsAt);
  const end = s.endsAt.getTime();
  if (!Number.isFinite(end) || input.now >= end) return null;
  return s;
}

/** Thứ hạng gói theo hạn mức (ghép quyền năm ra mắt với gói thật: hạng cao hơn thắng) – khớp ưu tiên combo > lifetime > yearly > monthly */
export const PLAN_KIND_RANK: Readonly<Record<PlanKind, number>> = { free: 0, credit_pack: 0, b2b_seat: 1, monthly: 1, yearly: 2, lifetime: 3, combo: 4 };

export function maxPlanKind(a: PlanKind, b: PlanKind): PlanKind {
  return PLAN_KIND_RANK[b] > PLAN_KIND_RANK[a] ? b : a;
}

/** Quyền "thật" (không tính năm ra mắt) đọc từ billing – đầu vào của mergeLaunchAccess */
export interface RealAccess {
  isPro: boolean;
  planKind: PlanKind;
  features: ReadonlySet<string>;
  /** Nguồn quyền thật mạnh nhất: subscription > org > promo; null = Free */
  source: Exclude<AccessSource, 'launch' | 'free'> | null;
  /** Hết hạn của quyền thật (null = trọn đời hoặc Free) */
  endsAt: Date | null;
}

export interface MergedAccess {
  isPro: boolean;
  planKind: PlanKind;
  features: Set<string>;
  accessSource: AccessSource;
  accessEndsAt: Date | null;
  launchEndsAt: Date | null;
}

/**
 * Ghép quyền thật với năm ra mắt (thuần): đang áp → Pro, tính năng = gói tham chiếu ∪ tính năng thật, hạn mức = hạng cao hơn của
 * gói thật và `plan_kind` cấu hình; nguồn = nguồn thật nếu có (subscription/org/promo), không có → `launch`. Không áp → giữ nguyên.
 */
export function mergeLaunchAccess(real: RealAccess, launch: LaunchAccessSettings | null, launchFeatures: Iterable<string>): MergedAccess {
  if (!launch) return { isPro: real.isPro, planKind: real.planKind, features: new Set(real.features), accessSource: real.source ?? 'free', accessEndsAt: real.source ? real.endsAt : null, launchEndsAt: null };
  const features = new Set<string>(real.features);
  for (const f of launchFeatures) features.add(f);
  return {
    isPro: true,
    planKind: maxPlanKind(real.planKind, launch.planKind),
    features,
    accessSource: real.source ?? 'launch',
    accessEndsAt: real.source ? real.endsAt : launch.endsAt,
    launchEndsAt: launch.endsAt,
  };
}

/**
 * v1.2 – R1 (năm ra mắt): đọc cờ `ff.billing.launch_access` + cấu hình, quyết định cho người dùng / tổ chức theo đồng hồ tiêm được
 * (test đặt đồng hồ qua ends_at). Không truy vấn bảng iam – trạng thái khách / đã xác minh qua UserDirectory (iam đăng ký).
 */
@Injectable()
export class LaunchAccessService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly flags: FeatureFlagService,
    private readonly users: UserDirectory,
  ) {}

  now(): number {
    return this.clock.now();
  }

  /** Cấu hình hiện hành (không xét người dùng) */
  async settings(): Promise<LaunchAccessSettings> {
    return launchSettings(await this.flags.get(LAUNCH_ACCESS_FLAG), this.env.LAUNCH_ACCESS_ENDS_AT);
  }

  private resolve(flag: FlagValue | null, now: number, ctx: { subjectId?: string | null; planKind?: string; program?: string; isGuest?: boolean }): LaunchAccessSettings | null {
    return resolveLaunchAccess(flag, { now, envEndsAt: this.env.LAUNCH_ACCESS_ENDS_AT, appEnv: this.env.APP_ENV, ...ctx });
  }

  /**
   * Năm ra mắt áp cho người dùng? Tài khoản khách / không tồn tại / không hoạt động → không. `isGuest` truyền sẵn (AuthUser) thì
   * không tra danh bạ. `planKind` = gói thật (cho luật plan_kinds của cờ).
   */
  async forUser(userId: string, ctx: { program?: string; planKind?: string; isGuest?: boolean } = {}, now = this.now()): Promise<LaunchAccessSettings | null> {
    const s = this.resolve(await this.flags.get(LAUNCH_ACCESS_FLAG), now, { subjectId: userId, planKind: ctx.planKind, program: ctx.program });
    if (!s) return null;
    if (ctx.isGuest !== undefined) return ctx.isGuest ? null : s;
    const c = await this.users.contact(userId);
    return c && !c.isGuest && c.status === 'active' ? s : null;
  }

  /** Ghế miễn phí của tổ chức (bucket percent theo org_id) */
  async forOrg(orgId: string, now = this.now()): Promise<LaunchAccessSettings | null> {
    return this.resolve(await this.flags.get(LAUNCH_ACCESS_FLAG), now, { subjectId: orgId });
  }

  /** Cờ công khai cho người gọi (GET /flags): cờ bật cho chủ thể VÀ chưa qua ends_at – không xét khách (thông điệp marketing) */
  async publicState(subjectId: string | null, now = this.now()): Promise<LaunchAccessSettings | null> {
    return this.resolve(await this.flags.get(LAUNCH_ACCESS_FLAG), now, { subjectId });
  }

  /** Người dùng đã xác minh (OTP email/điện thoại, OAuth có email) – điều kiện nhận credit năm ra mắt (chống tài khoản ảo) */
  verifiedUsers(userIds: string[]): Promise<Set<string>> {
    return this.users.verifiedIds(userIds);
  }

  /** Gọi `fn` khi cờ năm ra mắt đổi (PUT /admin/flags ở replica này hoặc pub/sub từ replica khác) */
  onChange(fn: () => unknown): void {
    this.flags.onChange((key) => (key === LAUNCH_ACCESS_FLAG || key === '*' ? fn() : undefined));
  }
}
