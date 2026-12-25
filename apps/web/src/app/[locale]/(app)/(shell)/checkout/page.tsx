import * as React from 'react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CardSkeleton } from '@/components/states';
import { CheckoutPage } from '@/features/checkout/checkout-page';
import { LaunchCheckoutNotice, SellingOnly } from '@/features/billing/launch';
import { PageIntl } from '@/components/page-intl';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'checkout' });
  return { title: t('title') };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  // v1.2 – R1 (ADR-0055): năm ra mắt – không bán gói → cùng thông báo "miễn phí đến <ngày>" như trang giá
  return (
    <PageIntl page="(shell)/checkout">
      <SellingOnly fallback={<LaunchCheckoutNotice />}>
        <React.Suspense fallback={<CardSkeleton lines={6} />}>
          <CheckoutPage />
        </React.Suspense>
      </SellingOnly>
    </PageIntl>
  );
}
