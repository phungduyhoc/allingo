// Giao diện công khai của module billing
export { BillingModule } from './billing.module.js';
export { EntitlementService, type EntitlementContext, type PlanKind } from './entitlement.service.js';
export { QuotaService, periodKey, periodResetAt, type QuotaStatus, type QuotaPeriod } from './quota.service.js';
export { CreditService, type CreditReason } from './credit.service.js';
export { FeatureGateService, type GateTicket } from './feature-gate.service.js';
export { FeatureFlagService, evaluateFlag, flagFallback, PUBLIC_FLAG_KEYS, FLAG_FALLBACKS, DEV_FLAG_FALLBACKS } from './feature-flags.service.js';
export { KillSwitch, KillSwitchGuard } from './kill-switch.guard.js';
export { BillingJobsService, BILLING_JOB_INTERVALS } from './billing-jobs.service.js';
export { OrdersService, CHECKOUT_FLAG } from './orders.service.js';
export { PaymentsService } from './payments.service.js';
export { SubscriptionsService } from './subscriptions.service.js';
export { ReconciliationService } from './reconciliation.service.js';
export { PaymentProviderRegistry } from './payments/provider-registry.js';
export type { PaymentProvider, CreatePaymentInput, CreatePaymentResult, ParsedWebhook, HttpClient, WebhookInput, WebhookOutcome } from './payments/payment-provider.js';
export { MockPaymentProvider, signMockWebhook, type MockWebhookPayload } from './payments/mock.provider.js';
export { VnpayProvider, vnpaySign, vnpaySignData } from './payments/vnpay.provider.js';
export { MomoProvider, momoRaw } from './payments/momo.provider.js';
export { ZalopayProvider } from './payments/zalopay.provider.js';
export { encodeMerchantRef, decodeMerchantRef } from './payments/merchant-ref.js';
// S8
export { PromotionsService } from './promotions.service.js';
export { InvoicesService, type InvoiceIssueOutcome } from './invoices/invoices.service.js';
export { InvoiceProviderRegistry } from './invoices/invoice-provider.registry.js';
export { MockEInvoiceProvider } from './invoices/mock.provider.js';
export { MisaMeInvoiceProvider } from './invoices/misa.provider.js';
export { ViettelSInvoiceProvider } from './invoices/viettel.provider.js';
export { EInvoiceError, splitVat, vndInWords, stripVietnamese, type EInvoiceProvider, type InvoiceIssueInput, type InvoiceHttpClient } from './invoices/einvoice-provider.js';
export { buildSimplePdf, isStructurallyValidPdf } from './invoices/minimal-pdf.js';
export { FreeCreditsService, freeMonthlyRefId, launchMonthlyRefId, monthlyGrantFor, type MonthlyGrant } from './free-credits.service.js';
// v1.2 – R1: năm ra mắt
export { LaunchAccessService, launchSettings, resolveLaunchAccess, mergeLaunchAccess, maxPlanKind, PLAN_KIND_RANK, type LaunchAccessSettings, type RealAccess, type MergedAccess } from './launch-access.service.js';
export { evaluatePromotion, isNewUser, type PromotionRow } from './pricing.js';
// S12
export { BetaGrantService, type BetaGrantResult } from './beta-grant.service.js';
export { reconciliationEmail, type DailyReconDetail } from './reconciliation.service.js';
// Đợt 1
export { PlanAdminService, type PlanChange, type QuotaChange } from './plan-admin.service.js';
// Đợt 3 – B2B
export { OrgBillingService, B2B_SEAT_PLAN_CODE, type SeatSummary, type SeatAllowance } from './org-billing.service.js';
// Đợt 6 – bán gói B2B (báo giá ghế)
export { B2BQuotesService, B2B_QUOTE_EVENTS, type QuoteRow } from './b2b-quotes.service.js';
