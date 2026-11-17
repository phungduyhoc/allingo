import * as React from 'react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CardSkeleton } from '@/components/states';
import { PageIntl } from '@/components/page-intl';
import { InviteAcceptPage } from '@/features/b2b/learner-pages';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'b2b' });
  return { title: t('invite.title') };
}

export default async function Page({ params }: { params: Promise<{ locale: string; token: string}> }) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  return (
    <PageIntl page="(shell)/org-invites/[token]">
      <React.Suspense fallback={<CardSkeleton lines={4} />}>
        <InviteAcceptPage token={token} />
      </React.Suspense>
    </PageIntl>
  );
}
