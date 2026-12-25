'use client';

import { Gift } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { buttonVariants, cn } from '@allingo/ui';
import { useLaunchAccess } from '@/features/billing/launch-core';

/**
 * v1.2 – R1 (ADR-0055): khối thay bảng so sánh Free/Pro trên trang chủ (CMS block `pricing`) trong năm ra mắt – "Miễn phí toàn bộ
 * tính năng đến <ngày>" + liên kết /pricing. Chỉ dùng lõi nhẹ (`launch-core`) – trang chủ không tải thêm `/me`/Zod.
 */
export function LaunchPricingTeaser({ href }: { href: string }) {
  const t = useTranslations('launch.teaser');
  const launch = useLaunchAccess();
  return (
    <section className="border-y border-border bg-card" data-testid="block-launch">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-14 sm:px-6">
        <h2 className="inline-flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl" data-ends-at={launch.endsAt ?? ''}>
          <Gift className="size-6 text-accent" aria-hidden />
          {launch.endsLabel ? t('title', { date: launch.endsLabel }) : t('titleNoDate')}
        </h2>
        <p className="max-w-2xl text-muted-foreground">{t('desc')}</p>
        <a href={href} className={cn(buttonVariants({ variant: 'gold', size: 'lg' }), 'w-fit')} data-testid="launch-teaser-link">
          {t('cta')}
        </a>
      </div>
    </section>
  );
}
