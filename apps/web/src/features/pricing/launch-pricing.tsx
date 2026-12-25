'use client';

import { CheckCircle2, Gift } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Badge, buttonVariants } from '@allingo/ui';
import { DEFAULT_PROGRAM, isProgramCode } from '@allingo/schemas/program/registry';
import { Link } from '@/i18n/navigation';
import { useMe } from '@/lib/queries';
import { useLaunchAccess } from '@/features/billing/launch-core';
import { programHref } from '@/features/program/program-context';

const FAQ = ['after', 'charge', 'data'] as const;

/**
 * v1.2 – R1 (ADR-0055): trang /pricing trong năm ra mắt – "Miễn phí toàn bộ tính năng đến <ngày>" (ngày từ `GET /flags`, định
 * dạng theo ngôn ngữ), danh sách tính năng, FAQ ngắn (sau năm ra mắt, không tự trừ tiền, dữ liệu được giữ). Không có giá/nút mua.
 */
export function LaunchPricing() {
  const t = useTranslations('launch.pricing');
  const launch = useLaunchAccess();
  const me = useMe({ retry: false });
  const signedIn = !!me.data && !me.data.is_guest;
  const active = me.data?.active_program;
  const features = t.raw('features') as string[];
  return (
    <div className="mx-auto max-w-4xl space-y-12 px-4 py-12 sm:px-6 sm:py-16" data-testid="launch-pricing">
      <header className="mx-auto max-w-2xl space-y-4 text-center">
        <Badge variant="gold" className="mx-auto">
          <Gift aria-hidden />
          {t('eyebrow')}
        </Badge>
        <h1 className="text-3xl font-extrabold tracking-tight text-navy sm:text-4xl dark:text-foreground" data-testid="launch-ends-at" data-ends-at={launch.endsAt ?? ''}>
          {launch.endsLabel ? t('title', { date: launch.endsLabel }) : t('titleNoDate')}
        </h1>
        <p className="text-lg text-muted-foreground">{t('subtitle')}</p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          {signedIn ? (
            <Link href={programHref(isProgramCode(active) ? active : DEFAULT_PROGRAM, 'dashboard')} className={buttonVariants({ variant: 'navy', size: 'lg' })} data-testid="launch-pricing-cta">
              {t('ctaApp')}
            </Link>
          ) : (
            <Link href="/signup" className={buttonVariants({ variant: 'gold', size: 'lg' })} data-testid="launch-pricing-cta">
              {t('cta')}
            </Link>
          )}
        </div>
      </header>

      <section aria-labelledby="launch-features" className="rounded-2xl border border-border bg-card p-6 sm:p-8">
        <h2 id="launch-features" className="text-xl font-bold">
          {t('featuresTitle')}
        </h2>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {features.map((f) => (
            <li key={f} className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
              <span>{f}</span>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-sm text-muted-foreground">{t('fairUse')}</p>
      </section>

      <section aria-labelledby="launch-faq" className="mx-auto max-w-3xl">
        <h2 id="launch-faq" className="text-xl font-bold">
          {t('faqTitle')}
        </h2>
        <div className="mt-4 divide-y divide-border rounded-xl border border-border bg-card" data-testid="launch-faq">
          {FAQ.map((k) => (
            <div key={k} className="p-4" data-testid={`launch-faq-${k}`}>
              <h3 className="font-semibold">{t(`faq.${k}.q`)}</h3>
              <p className="mt-1.5 leading-relaxed text-muted-foreground">{t(`faq.${k}.a`)}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
