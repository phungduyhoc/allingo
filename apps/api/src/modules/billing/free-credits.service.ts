import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { CLOCK, type Clock } from '../../shared/clock/clock.module.js';
import { DbService, type DbOrTx } from '../../shared/db/db.module.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { UserDirectory } from '../../shared/events/user-directory.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { CreditService } from './credit.service.js';
import { LaunchAccessService, type LaunchAccessSettings } from './launch-access.service.js';
import { vnMonth, vnMonthRange } from './payments/crypto.js';

const { billingPlans, billingCreditLedger } = schema;

function periodRefId(prefix: string, period: string): string {
  const h = createHash('sha256').update(`${prefix}:${period}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** ref_id ổn định cho lô credit Free của một kỳ (cùng mọi người dùng – job credit.expire khoá theo (user, ref_type, ref_id)) */
export function freeMonthlyRefId(period: string): string {
  return periodRefId('free_monthly', period);
}

/** v1.2 – R1: ref_id ổn định cho lô credit năm ra mắt của một kỳ (ref_type `launch_monthly` hoặc `launch_welcome`) */
export function launchMonthlyRefId(period: string): string {
  return periodRefId('launch_monthly', period);
}

/** Lượt cấp credit tháng cho một người dùng (ledger `subscription_grant`) */
export interface MonthlyGrant {
  amount: number;
  refType: 'free_monthly' | 'launch_monthly';
  refId: string;
  note: string;
}

/**
 * Quyết định thuần lượt cấp tháng (v1.2 – R1): năm ra mắt áp cho người dùng VÀ tài khoản đã xác minh (chống tạo tài khoản ảo lấy
 * credit) → `monthly_credits` (mặc định 5 000, ref `launch_monthly`); còn lại → credit Free của gói `free` (ref `free_monthly`).
 */
export function monthlyGrantFor(period: string, input: { freeAmount: number; launch: LaunchAccessSettings | null; verified: boolean }): MonthlyGrant | null {
  if (input.launch && input.verified && input.launch.monthlyCredits > 0) return { amount: input.launch.monthlyCredits, refType: 'launch_monthly', refId: launchMonthlyRefId(period), note: `launch_monthly:${period}` };
  if (input.freeAmount > 0) return { amount: input.freeAmount, refType: 'free_monthly', refId: freeMonthlyRefId(period), note: `free_monthly:${period}` };
  return null;
}

/**
 * Free cấp lại credit hằng tháng (A105 → S8, job `credit.grant_free_monthly`, mỗi giờ). Kỳ = tháng lịch Asia/Ho_Chi_Minh.
 *  - Số credit = `billing.plans['free'].credits_included` (seed 300) – đổi trong admin không cần deploy.
 *  - Đối tượng: tài khoản đăng ký (đã nhận credit đăng ký `free_monthly` hoặc – v1.2 – credit chào mừng năm ra mắt
 *    `launch_welcome`), đang hoạt động, không phải khách, KHÔNG có subscription trả phí đang hiệu lực (dùng thử vẫn tính là Free).
 *  - Không cộng dồn: lô của kỳ hết hạn đầu tháng sau (credit.expire thu phần chưa dùng); credit mua/tặng không bị ảnh hưởng.
 *    Tháng đăng ký: credit đăng ký (Free 300 không hạn, hoặc năm ra mắt) được tính là lượt cấp của kỳ đó.
 *  - Idempotent theo (user, kỳ): ledger `subscription_grant` ref_type `free_monthly` | `launch_monthly` | `launch_welcome`, ref_id theo
 *    kỳ, kiểm tra dưới khoá hàng số dư – mỗi kỳ tối đa một lượt (Free HOẶC năm ra mắt).
 *  - v1.2 – R1 (năm ra mắt `ff.billing.launch_access`): người dùng đã xác minh nhận `monthly_credits` (5 000) thay cho 300.
 *    Năm ra mắt bắt đầu giữa tháng: người đã nhận lượt Free của tháng đó nhận lượt năm ra mắt từ tháng sau (hoặc ngay khi xác minh).
 */
@Injectable()
export class FreeCreditsService {
  private readonly logger = getLogger({ component: 'billing.free-credits' });

  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly dbs: DbService,
    private readonly credits: CreditService,
    private readonly users: UserDirectory,
    private readonly outbox: OutboxService,
    private readonly launch: LaunchAccessService,
  ) {}

  async monthlyAmount(): Promise<number> {
    const [free] = await this.dbs.db.select({ credits: billingPlans.creditsIncluded, period: billingPlans.creditsPeriod }).from(billingPlans).where(eq(billingPlans.code, 'free')).limit(1);
    return free && free.period === 'monthly' ? free.credits : 0;
  }

  /** Cấp cho mọi người dùng Free chưa nhận kỳ hiện tại (tối đa `maxUsers` mỗi lần chạy – lần sau chạy tiếp) */
  async grantDue(now: Date = new Date(this.clock.now()), opts: { maxUsers?: number; userIds?: string[] } = {}): Promise<{ period: string; users: number; credits: number; skipped: number; launch_users: number }> {
    const maxUsers = opts.maxUsers ?? 5000;
    const only = opts.userIds?.length ? sql`and b.owner_id = any(${`{${opts.userIds.join(',')}}`}::uuid[])` : sql``;
    const period = vnMonth(now);
    const { start, end } = vnMonthRange(period);
    const freeRef = freeMonthlyRefId(period);
    const launchRef = launchMonthlyRefId(period);
    const freeAmount = await this.monthlyAmount();
    if (freeAmount <= 0 && (await this.launch.settings()).monthlyCredits <= 0) return { period, users: 0, credits: 0, skipped: 0, launch_users: 0 };
    let cursor = '00000000-0000-0000-0000-000000000000';
    let users = 0;
    let launchUsers = 0;
    let credits = 0;
    let skipped = 0;
    let scanned = 0;
    while (scanned < maxUsers) {
      const batch = await this.dbs.db.execute<{ user_id: string }>(sql`
        select b.owner_id as user_id from billing.credit_balances b
        where b.owner_type = 'user' and b.owner_id > ${cursor}::uuid ${only}
          and exists (select 1 from billing.credit_ledger l where l.user_id = b.owner_id and l.reason = 'subscription_grant'
                      and ((l.ref_type = 'plan' and l.note = 'free_monthly') or l.ref_type = 'launch_welcome'))
          and not exists (select 1 from billing.subscriptions s where s.user_id = b.owner_id and s.status in ('active','lifetime')
                          and s.current_period_start <= ${now.toISOString()}::timestamptz and (s.current_period_end is null or s.current_period_end > ${now.toISOString()}::timestamptz))
          and not exists (select 1 from billing.credit_ledger g where g.user_id = b.owner_id and g.reason = 'subscription_grant'
                          and ((g.ref_type = 'free_monthly' and g.ref_id = ${freeRef}::uuid)
                               or (g.ref_type in ('launch_monthly','launch_welcome') and g.ref_id = ${launchRef}::uuid)
                               or (g.ref_type = 'plan' and g.note = 'free_monthly' and g.created_at >= ${start.toISOString()}::timestamptz and g.created_at < ${end.toISOString()}::timestamptz)))
        order by b.owner_id limit 500`);
      const ids = [...batch].map((r) => r.user_id);
      if (!ids.length) break;
      cursor = ids[ids.length - 1]!;
      scanned += ids.length;
      const [contacts, verified] = await Promise.all([this.users.contacts(ids).then((cs) => new Map(cs.map((c) => [c.id, c]))), this.launch.verifiedUsers(ids)]);
      for (const id of ids) {
        const c = contacts.get(id);
        if (!c || c.isGuest || c.status !== 'active') {
          skipped++;
          continue;
        }
        const launch = await this.launch.forUser(id, { isGuest: false }, now.getTime());
        const grant = monthlyGrantFor(period, { freeAmount, launch, verified: verified.has(id) });
        if (!grant) {
          skipped++;
          continue;
        }
        const granted = await this.dbs.db.transaction(async (tx) => {
          await this.credits.lock(tx, id);
          const [done] = await tx
            .select({ id: billingCreditLedger.id })
            .from(billingCreditLedger)
            .where(
              and(
                eq(billingCreditLedger.userId, id),
                eq(billingCreditLedger.reason, 'subscription_grant'),
                sql`((${billingCreditLedger.refType} = 'free_monthly' and ${billingCreditLedger.refId} = ${freeRef}::uuid) or (${billingCreditLedger.refType} in ('launch_monthly','launch_welcome') and ${billingCreditLedger.refId} = ${launchRef}::uuid))`,
              ),
            )
            .limit(1);
          if (done) return null;
          return this.credits.grant(tx, id, grant.amount, 'subscription_grant', { refType: grant.refType, refId: grant.refId, note: grant.note, expiresAt: end });
        });
        if (granted) {
          users++;
          credits += grant.amount;
          if (grant.refType === 'launch_monthly') launchUsers++;
          this.outbox.emitLocal('credits.changed', { user_id: id, balance: granted.balanceAfter });
        }
      }
      if (ids.length < 500) break;
    }
    if (users) this.logger.info({ period, users, launch_users: launchUsers, credits, skipped }, 'monthly credits granted');
    return { period, users, credits, skipped, launch_users: launchUsers };
  }

  /**
   * v1.2 – R1: credit chào mừng năm ra mắt (= `monthly_credits`) – là lượt cấp của THÁNG hiện tại: ref `launch_welcome` +
   * launchMonthlyRefId(kỳ), hết hạn đầu tháng sau như lượt tháng. Người gọi (iam) chỉ gọi khi tài khoản ĐÃ XÁC MINH (đăng ký OTP/
   * OAuth có email, hoặc lần đầu xác minh sau khi đăng ký mật khẩu). Năm ra mắt không áp → null (người gọi cấp credit Free).
   * Idempotent theo (user, kỳ): đã có lượt năm ra mắt kỳ này (welcome hoặc monthly) → null.
   */
  async grantLaunchWelcome(tx: DbOrTx, userId: string, now: Date = new Date(this.clock.now())): Promise<{ amount: number; balanceAfter: number } | null> {
    // Tài khoản vừa tạo trong `tx` chưa commit → không tra danh bạ (người gọi bảo đảm không phải khách)
    const launch = await this.launch.forUser(userId, { isGuest: false }, now.getTime());
    if (!launch || launch.monthlyCredits <= 0) return null;
    const period = vnMonth(now);
    const { end } = vnMonthRange(period);
    const refId = launchMonthlyRefId(period);
    await this.credits.lock(tx, userId);
    const [done] = await tx
      .select({ id: billingCreditLedger.id })
      .from(billingCreditLedger)
      .where(and(eq(billingCreditLedger.userId, userId), eq(billingCreditLedger.reason, 'subscription_grant'), inArray(billingCreditLedger.refType, ['launch_welcome', 'launch_monthly']), eq(billingCreditLedger.refId, refId)))
      .limit(1);
    if (done) return null;
    const g = await this.credits.grant(tx, userId, launch.monthlyCredits, 'subscription_grant', { refType: 'launch_welcome', refId, note: `launch_welcome:${period}`, expiresAt: end });
    return { amount: launch.monthlyCredits, balanceAfter: g.balanceAfter };
  }
}
