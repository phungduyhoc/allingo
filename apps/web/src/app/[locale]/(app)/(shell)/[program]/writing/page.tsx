import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { WritingListPage } from '@/features/writing/writing-list-page';
import { PageIntl } from '@/components/page-intl';
import { ProgramGate } from '@/features/program/program-gate';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'writing' });
  return { title: t('title') };
}

/** C4 – đề Writing theo chương trình + lịch sử bài đã chấm */
export default async function Page({ params }: { params: Promise<{ locale: string; program: string }> }) {
  const { locale, program } = await params;
  setRequestLocale(locale);
  return (
    <PageIntl page="(shell)/[program]/writing">
      <ProgramGate program={program}>
        <WritingListPage />
      </ProgramGate>
    </PageIntl>
  );
}
