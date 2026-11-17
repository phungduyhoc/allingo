import * as React from 'react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CardSkeleton } from '@/components/states';
import { PageIntl } from '@/components/page-intl';
import { OrgDetailPage } from '@/features/b2b/org-pages';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'b2b' });
  return { title: t('home.title') };
}

export default async function Page({ params }: { params: Promise<{ locale: string; orgId: string}> }) {
  const { locale, orgId } = await params;
  setRequestLocale(locale);
  return (
    <PageIntl page="(shell)/org/[orgId]">
      <React.Suspense fallback={<CardSkeleton lines={4} />}>
        <OrgDetailPage orgId={orgId} />
      </React.Suspense>
    </PageIntl>
  );
}
