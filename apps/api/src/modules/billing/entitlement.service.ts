import { Injectable } from '@nestjs/common';
import { and, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import type { AccessSource, FeatureCode } from '@allingo/schemas';
import { DbService } from '../../shared/db/db.module.js';
import { RedisService } from '../../shared/cache/redis.module.js';
import { Forbidden } from '../../shared/http/errors.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { LaunchAccessService, mergeLaunchAccess, type RealAccess } from './launch-access.service.js';

const { billingEntitlements, billingPlans, billingSubscriptions, billingVActiveEntitlements } = schema;

export type PlanKind = 'free' | 'monthly' | 'yearly' | 'lifetime' | 'combo' | 'credit_pack' | 'b2b_seat';

export interface EntitlementContext {
  userId: string;
  program: string;
  isPro: boolean;
  planKind: PlanKind;
  features: Set<string>;
  /** v1.2 – R1: nguồn quyền hiện hành (subscription | org | promo | launch | free) */
  accessSource: AccessSource;
  /** v1.2 – R1: hết hạn của nguồn quyền hiện hành (null = trọn đời / Free) */
  accessEndsAt: Date | null;
  /** v1.2 – R1: năm ra mắt đang áp → mốc kết thúc; không áp → null */
  launchEndsAt: Date | null;
}

/** Bản ghi cache Redis `ent:<user>:<program>` (JSON) */
export interface CachedContext {
  isPro?: boolean;
  planKind?: PlanKind;
  features?: string[];
  accessSource?: AccessSource;
  accessEndsAt?: string | null;
  launchEndsAt?: string | null;
}

/** TTL cache quyền (giây) – năm ra mắt: không quá thời gian còn lại tới ends_at */
export const ENTITLEMENT_CACHE_TTL_SECONDS = 60;

/** v1.2 – R1: TTL (giây, ≥ 1) của bản cache quyền – có năm ra mắt thì không vượt thời gian còn lại tới ends_at */
export function entitlementCacheTtl(launchEndsAt: Date | null, now: number): number {
  if (!launchEndsAt) return ENTITLEMENT_CACHE_TTL_SECONDS;
  return Math.max(1, Math.min(ENTITLEMENT_CACHE_TTL_SECONDS, Math.ceil((launchEndsAt.getTime() - now) / 1000)));
}

/** Bản cache dùng được: đủ trường định dạng mới (S9 + v1.2) và – nếu là quyền năm ra mắt – chưa qua ends_at theo đồng hồ hiện tại */
export function isUsableCachedContext(parsed: CachedContext, now: number): boolean {
  if (!parsed.planKind || !Array.isArray(parsed.features) || !parsed.accessSource) return false;
  return !parsed.launchEndsAt || now < Date.parse(parsed.launchEndsAt);
}

/** Nguồn entitlement (billing.entitlements.source) → nguồn quyền công khai; thứ tự ưu tiên khi có nhiều nguồn */
const SOURCE_OF: Record<string, Exclude<AccessSource, 'launch' | 'free'>> = { subscription: 'subscription', trial: 'subscription', org: 'org', promo: 'promo', admin: 'promo' };
const SOURCE_RANK: Record<Exclude<AccessSource, 'launch' | 'free'>, number> = { subscription: 3, org: 2, promo: 1 };

/**
 * Entitlement vật chất hoá (ADR-0010): đọc billing.v_active_entitlements; Free lấy features từ plan 'free'.
 * Cache Redis 60 giây; invalidate khi billing thay đổi (thanh toán, hoàn tiền, huỷ, hết hạn – S7).
 * `planKind` = gói của subscription đang hiệu lực ưu tiên combo > lifetime > yearly > monthly (quyết định quota áp dụng).
 *
 * v1.2 – R1 (năm ra mắt, cờ `ff.billing.launch_access`): tài khoản thật (không khách) → Pro, tính năng = gói tham chiếu
 * (`reference_plan`, mặc định combo_all_yearly) ∪ quyền thật, hạn mức = hạng cao hơn của gói thật và `plan_kind` cấu hình
 * (yearly), nguồn `launch` khi không có quyền thật. Cache không sống quá ends_at (TTL + kiểm lại khi đọc theo đồng hồ tiêm được);
 * đổi cờ năm ra mắt → xoá toàn bộ cache quyền (mọi replica).
 */
@Injectable()
export class EntitlementService {
  private readonly logger = getLogger({ component: 'billing.entitlements' });

  constructor(
    private readonly dbs: DbService,
    private readonly redis: RedisService,
    private readonly launch: LaunchAccessService,
  ) {
    this.launch.onChange(() => this.invalidateAll());
  }

  private key(userId: string, program: string) {
    return `ent:${userId}:${program}`;
  }

  async getContext(userId: string, program: string): Promise<EntitlementContext> {
    const now = this.launch.now();
    const cached = await this.redis.safe((r) => r.get(this.key(userId, program)));
    if (cached) {
      const parsed = JSON.parse(cached) as CachedContext;
      // Bản cache thiếu planKind/features/accessSource (định dạng cũ) → bỏ qua, tính lại (S9: tránh hạn mức theo phạm vi = null).
      // Bản cache có năm ra mắt đã qua ends_at (đồng hồ chạy qua mốc trong TTL) → tính lại.
      if (isUsableCachedContext(parsed, now)) {
        return {
          userId,
          program,
          isPro: !!parsed.isPro,
          planKind: parsed.planKind!,
          features: new Set(parsed.features),
          accessSource: parsed.accessSource!,
          accessEndsAt: parsed.accessEndsAt ? new Date(parsed.accessEndsAt) : null,
          launchEndsAt: parsed.launchEndsAt ? new Date(parsed.launchEndsAt) : null,
        };
      }
    }
    const real = await this.realAccess(userId, program);
    let launch = await this.launch.forUser(userId, { program, planKind: real.planKind }, now);
    let launchFeatures: string[] = [];
    if (launch) {
      launchFeatures = await this.planFeatures(launch.referencePlan);
      // Gói tham chiếu không có / không có tính năng → không áp năm ra mắt (tránh "Pro" mà thiếu quyền – cấu hình sai ở admin)
      if (!launchFeatures.length) {
        this.logger.warn({ reference_plan: launch.referencePlan }, 'launch access reference plan missing or empty – launch access not applied');
        launch = null;
      }
    }
    const m = mergeLaunchAccess(real, launch, launchFeatures);
    const ctx: EntitlementContext = { userId, program, isPro: m.isPro, planKind: m.planKind, features: m.features, accessSource: m.accessSource, accessEndsAt: m.accessEndsAt, launchEndsAt: m.launchEndsAt };
    const ttl = entitlementCacheTtl(m.launchEndsAt, now);
    const value: CachedContext = { isPro: ctx.isPro, planKind: ctx.planKind, features: [...ctx.features], accessSource: ctx.accessSource, accessEndsAt: ctx.accessEndsAt?.toISOString() ?? null, launchEndsAt: ctx.launchEndsAt?.toISOString() ?? null };
    await this.redis.safe((r) => r.set(this.key(userId, program), JSON.stringify(value), 'EX', ttl));
    return ctx;
  }

  /** Quyền thật (không tính năm ra mắt): entitlement hiệu lực + gói subscription; không có → tính năng gói Free */
  private async realAccess(userId: string, program: string): Promise<RealAccess> {
    const rows = await this.dbs.db
      .select({ feature: billingVActiveEntitlements.featureCode })
      .from(billingVActiveEntitlements)
      .where(and(eq(billingVActiveEntitlements.userId, userId), or(isNull(billingVActiveEntitlements.programCode), eq(billingVActiveEntitlements.programCode, program))));
    let isPro = rows.length > 0;
    let planKind: PlanKind = 'free';
    let source: RealAccess['source'] = null;
    let endsAt: Date | null = null;
    const features = new Set<string>(rows.map((r) => r.feature).filter((f): f is string => !!f));
    if (isPro) {
      const [sub] = await this.dbs.db
        .select({ kind: billingPlans.kind })
        .from(billingSubscriptions)
        .innerJoin(billingPlans, eq(billingPlans.id, billingSubscriptions.planId))
        .where(
          and(
            eq(billingSubscriptions.userId, userId),
            inArray(billingSubscriptions.status, ['active', 'trialing', 'lifetime']),
            or(isNull(billingSubscriptions.programCode), eq(billingSubscriptions.programCode, program)),
            // Kỳ đang hiệu lực (S7: gia hạn nối tiếp tạo subscription bắt đầu trong tương lai – chưa tính)
            sql`${billingSubscriptions.currentPeriodStart} <= now()`,
            or(isNull(billingSubscriptions.currentPeriodEnd), sql`${billingSubscriptions.currentPeriodEnd} > now()`),
          ),
        )
        .orderBy(sql`case ${billingPlans.kind} when 'combo' then 0 when 'lifetime' then 1 when 'yearly' then 2 else 3 end`)
        .limit(1);
      planKind = sub?.kind ?? 'monthly';
      if (!sub) isPro = features.size > 0;
      // v1.2 – R1: nguồn quyền + hạn (để /me/entitlements và năm ra mắt biết người dùng có quyền thật hay không)
      const sources = await this.dbs.db
        .select({ source: billingEntitlements.source, validTo: sql<Date | null>`max(${billingEntitlements.validTo})`, open: sql<boolean>`bool_or(${billingEntitlements.validTo} is null)` })
        .from(billingEntitlements)
        .where(
          and(
            eq(billingEntitlements.userId, userId),
            or(isNull(billingEntitlements.programCode), eq(billingEntitlements.programCode, program)),
            lte(billingEntitlements.validFrom, sql`now()`),
            or(isNull(billingEntitlements.validTo), gt(billingEntitlements.validTo, sql`now()`)),
          ),
        )
        .groupBy(billingEntitlements.source);
      for (const s of sources) {
        const mapped = SOURCE_OF[s.source] ?? 'promo';
        if (!source || SOURCE_RANK[mapped] > SOURCE_RANK[source]) source = mapped;
      }
      const open = sources.some((s) => s.open);
      const ends = sources.map((s) => (s.validTo ? new Date(s.validTo).getTime() : 0)).filter((t) => t > 0);
      endsAt = open || !ends.length ? null : new Date(Math.max(...ends));
      if (!isPro) source = null;
    } else {
      for (const f of await this.planFeatures('free')) features.add(f);
    }
    return { isPro, planKind, features, source, endsAt };
  }

  /** Tính năng bật của gói (billing.plans.features) */
  private async planFeatures(code: string): Promise<string[]> {
    const [plan] = await this.dbs.db.select({ features: billingPlans.features }).from(billingPlans).where(eq(billingPlans.code, code)).limit(1);
    return Object.entries((plan?.features ?? {}) as Record<string, unknown>)
      .filter(([, v]) => !!v)
      .map(([k]) => k);
  }

  /** Ném Forbidden nếu không có quyền tính năng (kiểm tra ở server – CLAUDE.md §5.7) */
  async require(userId: string, program: string, feature: FeatureCode): Promise<EntitlementContext> {
    const ctx = await this.getContext(userId, program);
    if (!ctx.features.has(feature)) throw new Forbidden('Feature requires an upgrade', { feature, program, upgrade: true });
    return ctx;
  }

  async invalidate(userId: string): Promise<void> {
    await this.redis.safe(async (r) => {
      const keys = await r.keys(`ent:${userId}:*`);
      if (keys.length) await r.del(...keys);
      return null;
    });
  }

  /**
   * Đợt 1: admin đổi quyền của gói (PUT /admin/plans) → xoá cache mọi người dùng (SCAN theo lô, không KEYS chặn Redis).
   * v1.2 – R1: cũng gọi khi cờ ff.billing.launch_access đổi.
   */
  async invalidateAll(): Promise<number> {
    const n = await this.redis.safe(async (r) => {
      let cursor = '0';
      let total = 0;
      do {
        const [next, keys] = await r.scan(cursor, 'MATCH', 'ent:*', 'COUNT', 500);
        cursor = next;
        if (keys.length) total += await r.del(...keys);
      } while (cursor !== '0');
      return total;
    });
    return n ?? 0;
  }
}
