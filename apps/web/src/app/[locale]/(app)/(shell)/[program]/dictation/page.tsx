import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { DictationPage } from '@/features/speech/dictation-page';
import { PageIntl } from '@/components/page-intl';
import { ProgramGate } from '@/features/program/program-gate';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'dictation' });
  return { title: t('title') };
}

/** C6 – chép chính tả từ audio Listening */
export default async function Page({ params }: { params: Promise<{ locale: string; program: string }> }) {
  const { locale, program } = await params;
  setRequestLocale(locale);
  return (
    <PageIntl page="(shell)/[program]/dictation">
      <ProgramGate program={program}>
        <DictationPage />
      </ProgramGate>
    </PageIntl>
  );
}
