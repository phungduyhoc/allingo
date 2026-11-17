import * as React from 'react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CardSkeleton } from '@/components/states';
import { PageIntl } from '@/components/page-intl';
import { OrgHomePage } from '@/features/b2b/org-pages';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'b2b' });
  return { title: t('home.title') };
}

export default async function Page({ params }: { params: Promise<{ locale: string}> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <PageIntl page="(shell)/org">
      <React.Suspense fallback={<CardSkeleton lines={4} />}>
        <OrgHomePage />
      </React.Suspense>
    </PageIntl>
  );
}
