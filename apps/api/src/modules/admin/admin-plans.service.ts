import { Injectable } from '@nestjs/common';
import { KNOWN_FEATURE_CODES, type AdminPlanConfig, type AdminPlansUpdate } from '@allingo/schemas';
import type { AuthUser } from '../../shared/auth/auth.guard.js';
import { ConfigBus } from '../../shared/cache/config-bus.js';
import { DbService } from '../../shared/db/db.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { PromptAdminService } from '../ai-gateway/index.js';
import { EntitlementService, PlanAdminService } from '../billing/index.js';

/**
 * Đợt 1 – GET/PUT /admin/plans: điều phối billing (gói, giá, quota) + ai-gateway (bảng credit theo tác vụ) trong MỘT
 * transaction, audit `billing.plans.update` (lý do bắt buộc). Mỗi module chỉ ghi bảng của mình qua API công khai
 * (CLAUDE.md §5.1). Sau commit: ConfigBus xoá cache quota / task registry trên mọi replica, xoá cache entitlement khi
 * quyền của gói đổi (Free đọc quyền từ gói lúc chạy).
 */
@Injectable()
export class AdminPlansService {
  private readonly logger = getLogger({ component: 'admin.plans' });

  constructor(
    private readonly dbs: DbService,
    private readonly plans: PlanAdminService,
    private readonly prompts: PromptAdminService,
    private readonly entitlements: EntitlementService,
    private readonly audit: AuditService,
    private readonly bus: ConfigBus,
  ) {}

  async config(): Promise<AdminPlanConfig> {
    const [plans, quotas, creditCosts] = await Promise.all([this.plans.plans(), this.plans.quotas(), this.prompts.creditCosts()]);
    return { plans, quotas, credit_costs: creditCosts, known: { feature_codes: [...KNOWN_FEATURE_CODES] } };
  }

  async update(actor: AuthUser, input: AdminPlansUpdate, meta: { ip: string | null; userAgent: string | null }): Promise<AdminPlanConfig> {
    const r = await this.dbs.db.transaction(async (tx) => {
      const plans = await this.plans.applyPlans(tx, input.plans);
      const quotas = await this.plans.applyQuotas(tx, input.quotas);
      const credits = await this.prompts.setCreditCosts(tx, input.credit_costs);
      const changed = plans.changes.length + quotas.length + credits.length;
      if (changed) {
        await this.audit.log(
          {
            action: 'billing.plans.update',
            actorUserId: actor.id,
            actorRole: actor.roles.join(','),
            entityType: 'billing_config',
            after: { reason: input.reason, plans: plans.changes, quotas, credit_costs: credits },
            ip: meta.ip,
            userAgent: meta.userAgent,
          },
          tx,
        );
      }
      return { featuresChanged: plans.featuresChanged, quotas: quotas.length, credits: credits.length, changed };
    });
    if (r.quotas) await this.bus.publish('billing.quotas');
    if (r.credits) await this.bus.publish('ai.model_routes');
    if (r.featuresChanged) await this.entitlements.invalidateAll();
    this.logger.info({ changed: r.changed, quotas: r.quotas, credit_costs: r.credits, features_changed: r.featuresChanged }, 'billing config updated');
    return this.config();
  }
}
