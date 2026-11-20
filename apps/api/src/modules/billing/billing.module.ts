import { OrgBillingService } from './org-billing.service.js';
import { B2BQuotesService } from './b2b-quotes.service.js';
import { B2BQuotesListener } from './b2b-quotes.listener.js';
import { BetaGrantService } from './beta-grant.service.js';
import { Module } from '@nestjs/common';
import { BillingAdminController } from './billing-admin.controller.js';
import { BillingAdminService } from './billing-admin.service.js';
import { BillingController } from './billing.controller.js';
import { BillingJobsService } from './billing-jobs.service.js';
import { CreditService } from './credit.service.js';
import { EntitlementService } from './entitlement.service.js';
import { FeatureFlagService } from './feature-flags.service.js';
import { FlagsController } from './flags.controller.js';
import { KillSwitchGuard } from './kill-switch.guard.js';
import { FeatureGateService } from './feature-gate.service.js';
import { FreeCreditsService } from './free-credits.service.js';
import { LaunchAccessService } from './launch-access.service.js';
import { FulfillmentService } from './fulfillment.service.js';
import { InvoiceProviderRegistry } from './invoices/invoice-provider.registry.js';
import { InvoicesService } from './invoices/invoices.service.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { PaymentProviderRegistry } from './payments/provider-registry.js';
import { PaymentsService } from './payments.service.js';
import { PlansService } from './plans.service.js';
import { PromotionsService } from './promotions.service.js';
import { QuotaService } from './quota.service.js';
import { PlanAdminService } from './plan-admin.service.js';
import { ReconciliationService } from './reconciliation.service.js';
import { SubscriptionsService } from './subscriptions.service.js';
import { WebhooksController } from './webhooks.controller.js';

/**
 * billing (tầng 1): entitlement/quota/credit (S5) + đơn hàng, 3 cổng thanh toán webhook-first, subscription, gating,
 * đối soát (S7 – ADR-0012) + hoá đơn điện tử, khuyến mãi đầy đủ/trial, Free credit tháng, billing admin (S8 – ADR-0030).
 * Giao diện công khai: index.ts.
 */
@Module({
  controllers: [BillingController, OrdersController, WebhooksController, BillingAdminController, FlagsController],
  providers: [
    OrgBillingService,
    // Đợt 6 (S204): báo giá ghế B2B
    B2BQuotesService,
    B2BQuotesListener,
    BetaGrantService,
    EntitlementService,
    QuotaService,
    CreditService,
    FeatureGateService,
    FeatureFlagService,
    KillSwitchGuard,
    PlansService,
    PlanAdminService,
    PromotionsService,
    PaymentProviderRegistry,
    FulfillmentService,
    OrdersService,
    PaymentsService,
    SubscriptionsService,
    BillingAdminService,
    ReconciliationService,
    BillingJobsService,
    InvoiceProviderRegistry,
    InvoicesService,
    FreeCreditsService,
    // v1.2 – R1: năm ra mắt (ff.billing.launch_access)
    LaunchAccessService,
  ],
  exports: [OrgBillingService, B2BQuotesService, PlanAdminService, BetaGrantService, EntitlementService, QuotaService, CreditService, FeatureGateService, FeatureFlagService, KillSwitchGuard, BillingJobsService, PaymentProviderRegistry, PaymentsService, SubscriptionsService, OrdersService, ReconciliationService, PromotionsService, InvoicesService, InvoiceProviderRegistry, FreeCreditsService, LaunchAccessService],
})
export class BillingModule {}
