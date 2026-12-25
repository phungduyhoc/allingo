'use client';

import { Coins, Gauge, TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Alert, AlertDescription, AlertTitle, buttonVariants, cn, Progress } from '@allingo/ui';
import { useEntitlements } from '@/lib/queries';
import { parseInsufficientCredits, parseQuotaExceeded, quotaOf, resetParts, type QuotaInfo } from '@/lib/quota';
import { useNowMinute } from '@/lib/use-now-minute';
import { useProgram } from '@/features/program/program-context';
import { UPGRADE_HREF, UpgradeCta, useLaunchAccess } from '@/features/billing/launch';

// Giữ tên xuất cũ (nhiều màn import từ đây)
export { UPGRADE_HREF, useNowMinute };

/** Nhãn tính năng trong câu thông báo (vd. "giải thích AI") */
export function useFeatureLabel(): (feature: string) => string {
  const t = useTranslations('quota');
  return (feature) => (t.has(`feature.${feature}` as never) ? t(`feature.${feature}` as never) : t('feature.unknown'));
}

/** "Lượt mới lúc 00:00 ngày mai (giờ Việt Nam)" */
export function ResetHint({ iso, className }: { iso: string | null | undefined; className?: string }) {
  const t = useTranslations('quota');
  const locale = useLocale();
  const now = useNowMinute();
  const parts = now ? resetParts(iso, locale, new Date(now)) : null;
  if (!parts) return null;
  return (
    <span className={className} data-testid="quota-reset" data-reset-at={iso ?? ''}>
      {t('resetAt', { ...parts })}
    </span>
  );
}

/** Hạn mức của một tính năng từ GET /me/entitlements (chỉ hiển thị – server mới là nơi kiểm tra) */
export function useQuota(feature: string): { quota: QuotaInfo | null; isPending: boolean; isPro: boolean; credits: number | null; features: readonly string[] } {
  const program = useProgram();
  const ent = useEntitlements(program);
  return { quota: quotaOf(ent.data, feature), isPending: ent.isPending, isPro: !!ent.data?.is_pro, credits: ent.data?.credits ?? null, features: ent.data?.features ?? [] };
}

/**
 * "Còn x lượt giải thích hôm nay" / "Đề đầy đủ còn y lượt tháng này" + thời điểm reset (giờ VN).
 * Không có dòng hạn mức (Pro không giới hạn) → không hiện gì.
 */
export function QuotaLeft({ feature, bar = false, className }: { feature: 'ai_explain' | 'full_test'; bar?: boolean; className?: string }) {
  const t = useTranslations('quota');
  const { quota } = useQuota(feature);
  if (!quota || quota.limit === null || quota.remaining === null) return null;
  const pct = quota.limit > 0 ? (quota.remaining / quota.limit) * 100 : 0;
  const label = feature === 'ai_explain' ? t('explainLeft', { remaining: quota.remaining }) : t('fullTestLeft', { remaining: quota.remaining });
  return (
    <div
      className={cn('flex flex-col gap-1.5 rounded-lg border px-3 py-2 text-sm', quota.remaining === 0 ? 'border-accent/60 bg-accent/10' : 'border-border bg-card', className)}
      data-testid={`quota-left-${feature}`}
      data-remaining={quota.remaining}
      data-limit={quota.limit}
      title={t('serverNote')}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Gauge className="size-4 text-muted-foreground" aria-hidden />
          {label}
        </span>
        <span className="tabular text-xs text-muted-foreground">{t('ofLimit', { remaining: quota.remaining, limit: quota.limit })}</span>
      </div>
      {bar ? <Progress value={pct} tone={pct < 34 ? 'gold' : 'primary'} label={label} className="h-1.5" /> : null}
      <ResetHint iso={quota.resetAt} className="text-xs text-muted-foreground" />
    </div>
  );
}

/**
 * Chi tiết 429 quota_exceeded: đã dùng/giới hạn, còn lại, thời điểm reset (giờ VN), CTA nâng cấp.
 * v1.2 – R1: năm ra mắt → "Bạn đã dùng hết lượt hôm nay – quay lại vào ngày mai", không mời nâng cấp (khách: mời đăng ký miễn phí).
 */
export function QuotaExceededNotice({ error, className, testId = 'quota-exceeded' }: { error: unknown; className?: string; testId?: string }) {
  const t = useTranslations('quota');
  const tl = useTranslations('launch');
  const launch = useLaunchAccess();
  const featureLabel = useFeatureLabel();
  const info = parseQuotaExceeded(error);
  if (!info) return null;
  return (
    <Alert variant="gold" className={className} data-testid={testId} data-feature={info.feature} data-remaining={info.remaining ?? 0} data-launch={launch.active ? 'true' : 'false'}>
      <TriangleAlert aria-hidden />
      <AlertTitle>{t('exceededTitle', { period: info.period, feature: featureLabel(info.feature) })}</AlertTitle>
      <AlertDescription>
        {info.limit !== null ? <p className="tabular">{t('exceededUsed', { used: info.used, limit: info.limit, remaining: info.remaining ?? 0 })}</p> : null}
        <ResetHint iso={info.resetAt} className="block" />
        <p data-testid={launch.active ? 'launch-quota-exhausted' : undefined}>{launch.active ? tl('quotaExhausted', { period: info.period }) : t('exceededHint')}</p>
        <UpgradeCta className={cn(buttonVariants({ variant: 'gold', size: 'sm' }), 'mt-2')}>{t('upgradeCta')}</UpgradeCta>
      </AlertDescription>
    </Alert>
  );
}

/** 402 insufficient_credits: số credit cần/còn + CTA (năm ra mắt: credit cấp lại đầu tháng – không mời mua gói credit) */
export function CreditsNotice({ error, className }: { error: unknown; className?: string }) {
  const t = useTranslations('quota');
  const tl = useTranslations('launch');
  const launch = useLaunchAccess();
  const info = parseInsufficientCredits(error);
  if (!info) return null;
  return (
    <Alert variant="gold" className={className} data-testid="credits-exceeded">
      <Coins aria-hidden />
      <AlertTitle>{t('creditsTitle')}</AlertTitle>
      <AlertDescription>
        <p>{info.required !== null && info.balance !== null ? t('creditsDesc', { required: info.required, balance: info.balance }) : t('creditsDescUnknown')}</p>
        {launch.active ? <p>{tl('creditsHint')}</p> : null}
        <UpgradeCta className={cn(buttonVariants({ variant: 'gold', size: 'sm' }), 'mt-2')}>{t('creditsCta')}</UpgradeCta>
      </AlertDescription>
    </Alert>
  );
}
