import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ShadowingListPage } from '@/features/speech/shadowing-pages';
import { PageIntl } from '@/components/page-intl';
import { ProgramGate } from '@/features/program/program-gate';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'shadowing' });
  return { title: t('title') };
}

/** C6 – bộ câu shadowing */
export default async function Page({ params }: { params: Promise<{ locale: string; program: string }> }) {
  const { locale, program } = await params;
  setRequestLocale(locale);
  return (
    <PageIntl page="(shell)/[program]/shadowing">
      <ProgramGate program={program}>
        <ShadowingListPage />
      </ProgramGate>
    </PageIntl>
  );
}
