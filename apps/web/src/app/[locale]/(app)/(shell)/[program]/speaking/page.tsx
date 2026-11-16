import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SpeakingListPage } from '@/features/speech/speaking-pages';
import { PageIntl } from '@/components/page-intl';
import { ProgramGate } from '@/features/program/program-gate';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'speaking' });
  return { title: t('title') };
}

/** C5 – đề Speaking theo chương trình + lịch sử bài nói */
export default async function Page({ params }: { params: Promise<{ locale: string; program: string }> }) {
  const { locale, program } = await params;
  setRequestLocale(locale);
  return (
    <PageIntl page="(shell)/[program]/speaking">
      <ProgramGate program={program}>
        <SpeakingListPage />
      </ProgramGate>
    </PageIntl>
  );
}
