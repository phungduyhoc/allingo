import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { GUEST_WELCOME_CREDITS } from '@allingo/schemas';
import type { DbOrTx } from '../../shared/db/db.module.js';
import { CreditService, FreeCreditsService } from '../billing/index.js';

/**
 * Credit khởi điểm: khách nhận GUEST_WELCOME_CREDITS; tài khoản đăng ký nhận credits_included của gói Free (cấp lại hằng tháng – Sprint 7).
 * v1.2 – R1 (năm ra mắt): tài khoản đăng ký ĐÃ XÁC MINH (OTP email/điện thoại, OAuth có email) nhận credit năm ra mắt
 * (`monthly_credits`, mặc định 5 000 – lượt của tháng hiện tại) thay cho 300; đăng ký mật khẩu (chưa xác minh) nhận 300 như cũ và
 * nhận credit năm ra mắt khi xác minh lần đầu (`onVerified`) – chống tạo tài khoản ảo lấy credit.
 */
@Injectable()
export class WelcomeCreditsService {
  constructor(
    private readonly credits: CreditService,
    private readonly free: FreeCreditsService,
  ) {}

  async grant(tx: DbOrTx, userId: string, kind: 'guest' | 'registered', opts: { verified?: boolean } = {}): Promise<void> {
    if (kind === 'registered' && opts.verified && (await this.free.grantLaunchWelcome(tx, userId))) return;
    let amount = GUEST_WELCOME_CREDITS;
    if (kind === 'registered') {
      const [free] = await tx.select({ credits: schema.billingPlans.creditsIncluded }).from(schema.billingPlans).where(eq(schema.billingPlans.code, 'free')).limit(1);
      amount = free?.credits ?? 0;
    }
    if (amount > 0) await this.credits.grant(tx, userId, amount, 'subscription_grant', { refType: 'plan', note: kind === 'guest' ? 'guest_welcome' : 'free_monthly' });
  }

  /** v1.2 – R1: tài khoản đăng ký vừa có định danh đã xác minh lần đầu → credit năm ra mắt của tháng (idempotent theo tháng) */
  async onVerified(tx: DbOrTx, userId: string): Promise<void> {
    await this.free.grantLaunchWelcome(tx, userId);
  }
}
