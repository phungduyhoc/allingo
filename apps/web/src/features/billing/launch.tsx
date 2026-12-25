'use client';

import * as React from 'react';
import { Gift, PartyPopper, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { Entitlements } from '@allingo/schemas/api/core';
import { Alert, AlertDescription, AlertTitle, Button, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, cn } from '@allingo/ui';
import { Link } from '@/i18n/navigation';
import { useProgramHref } from '@/features/program/program-context';
import { isLaunchBannerDismissed, launchBannerKey } from '@/lib/launch';
import { useMe } from '@/lib/queries';
import { useLaunchAccess } from './launch-core';

/**
 * v1.2 – R1 (ADR-0055) – năm ra mắt ở giao diện: một hook + vài khối dùng chung để KHÔNG bán hàng trong năm ra mắt
 * (ẩn mọi lời mời nâng cấp/mua, thay bằng "Miễn phí toàn bộ tính năng đến <ngày>"). Ngày luôn lấy từ API
 * (`/flags.launch_access_ends_at`, `/me/entitlements.launch_ends_at`) và định dạng theo ngôn ngữ – không ghi cứng.
 */

/** Đường dẫn CTA nâng cấp (trang /pricing) – ngoài năm ra mắt */
export const UPGRADE_HREF = '/pricing';

// Lõi nhẹ (cờ + ngày) dùng chung với header/footer/trang chủ – giữ tên xuất ở đây cho các màn khu vực học
export { SellingOnly, useLaunchAccess, type LaunchAccess } from './launch-core';

/**
 * CTA nâng cấp có ý thức năm ra mắt: ngoài năm ra mắt → liên kết như cũ (mặc định /pricing, `data-testid="upgrade-cta"`);
 * trong năm ra mắt → khách được mời ĐĂNG KÝ miễn phí (tài khoản đăng ký có toàn bộ tính năng), tài khoản đã đăng ký → không hiện gì.
 */
export function UpgradeCta({ href = UPGRADE_HREF, className, testId = 'upgrade-cta', children }: { href?: string; className?: string; testId?: string; children: React.ReactNode }) {
  const t = useTranslations('launch');
  const launch = useLaunchAccess();
  const me = useMe({ enabled: launch.active });
  if (!launch.active) {
    return (
      <Link href={href} className={className} data-testid={testId}>
        {children}
      </Link>
    );
  }
  if (!me.data?.is_guest) return null;
  return (
    <Link href="/signup" className={className} data-testid="launch-signup-cta">
      {t('signupCta')}
    </Link>
  );
}

// ----------------------------------------------------------------------------- banner bảng điều khiển (ẩn được, nhớ theo người dùng/thiết bị)

const bannerListeners = new Set<() => void>();
const SSR_SNAPSHOT = '\u0000ssr';

function subscribeBanner(cb: () => void): () => void {
  bannerListeners.add(cb);
  window.addEventListener('storage', cb);
  return () => {
    bannerListeners.delete(cb);
    window.removeEventListener('storage', cb);
  };
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Ẩn banner: lưu mốc kết thúc hiện tại (đổi mốc → hiện lại); bộ nhớ bị chặn → chỉ ẩn trong phiên này */
function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* chế độ riêng tư / bộ nhớ bị chặn */
  }
  for (const l of bannerListeners) l();
}

export function LaunchBanner() {
  const t = useTranslations('launch.banner');
  const launch = useLaunchAccess();
  const me = useMe();
  const key = launchBannerKey(me.data?.id);
  const [hiddenNow, setHiddenNow] = React.useState(false);
  const stored = React.useSyncExternalStore(
    subscribeBanner,
    () => readStorage(key),
    () => SSR_SNAPSHOT,
  );
  if (!launch.active || !me.data || hiddenNow || stored === SSR_SNAPSHOT || isLaunchBannerDismissed(stored, launch.endsAt)) return null;
  return (
    <Alert variant="gold" className="relative pr-12" data-testid="launch-banner" data-ends-at={launch.endsAt ?? ''}>
      <PartyPopper aria-hidden />
      <AlertTitle>{launch.endsLabel ? t('title', { date: launch.endsLabel }) : t('titleNoDate')}</AlertTitle>
      <AlertDescription>
        <p>
          {t('desc')}{' '}
          <Link href="/pricing" className="font-semibold underline-offset-4 hover:underline" data-testid="launch-banner-more">
            {t('more')}
          </Link>
        </p>
      </AlertDescription>
      <Button
        variant="ghost"
        size="icon"
        className="absolute top-2 right-2 size-8"
        aria-label={t('dismiss')}
        title={t('dismiss')}
        data-testid="launch-banner-dismiss"
        onClick={() => {
          setHiddenNow(true);
          writeStorage(key, launch.endsAt ?? '');
        }}
      >
        <X aria-hidden />
      </Button>
    </Alert>
  );
}

// ----------------------------------------------------------------------------- Tài khoản → Thanh toán, checkout

/** Thẻ "Năm ra mắt – miễn phí đến <ngày>" ở Tài khoản → Thanh toán */
export function LaunchPlanCard({ ent }: { ent?: Pick<Entitlements, 'launch_ends_at'> | null }) {
  const t = useTranslations('launch.billing');
  const launch = useLaunchAccess(ent);
  if (!launch.active) return null;
  return (
    <Card data-testid="launch-plan" data-ends-at={launch.endsAt ?? ''} className="border-accent/60">
      <CardHeader>
        <CardTitle className="inline-flex items-center gap-2">
          <Gift className="size-5 text-accent" aria-hidden />
          {launch.endsLabel ? t('title', { date: launch.endsLabel }) : t('titleNoDate')}
        </CardTitle>
        <CardDescription>{t('desc')}</CardDescription>
      </CardHeader>
    </Card>
  );
}

/** Trang /checkout trong năm ra mắt: không có gói để mua → thông báo như trang giá */
export function LaunchCheckoutNotice() {
  const t = useTranslations('launch.checkout');
  const launch = useLaunchAccess();
  const href = useProgramHref();
  return (
    <div className="mx-auto max-w-2xl" data-testid="launch-checkout">
      <Card>
        <CardHeader>
          <CardTitle className="inline-flex items-center gap-2">
            <Gift className="size-5 text-accent" aria-hidden />
            {t('title')}
          </CardTitle>
          <CardDescription data-testid="launch-ends-at" data-ends-at={launch.endsAt ?? ''}>
            {launch.endsLabel ? t('desc', { date: launch.endsLabel }) : t('descNoDate')}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Link href="/pricing" className={buttonVariants({ variant: 'outline' })}>
            {t('details')}
          </Link>
          <Link href={href('dashboard')} className={cn(buttonVariants({ variant: 'navy' }))} data-testid="launch-checkout-back">
            {t('back')}
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
