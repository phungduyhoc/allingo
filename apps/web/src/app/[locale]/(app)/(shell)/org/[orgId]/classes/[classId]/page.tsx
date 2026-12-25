import * as React from 'react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CardSkeleton } from '@/components/states';
import { PageIntl } from '@/components/page-intl';
import { ClassDetailPage } from '@/features/b2b/org-pages';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'b2b' });
  return { title: t('classTabs.learners') };
}

export default async function Page({ params }: { params: Promise<{ locale: string; orgId: string; classId: string}> }) {
  const { locale, orgId, classId } = await params;
  setRequestLocale(locale);
  return (
    <PageIntl page="(shell)/org/[orgId]/classes/[classId]">
      <React.Suspense fallback={<CardSkeleton lines={4} />}>
        <ClassDetailPage orgId={orgId} classId={classId} />
      </React.Suspense>
    </PageIntl>
  );
}
