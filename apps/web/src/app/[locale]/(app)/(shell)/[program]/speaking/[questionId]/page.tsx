import { Suspense } from 'react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SpeakingTaskPage } from '@/features/speech/speaking-pages';
import { PageIntl } from '@/components/page-intl';
import { ProgramGate } from '@/features/program/program-gate';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'speaking' });
  return { title: t('taskTitle') };
}

/** C5 – làm bài Speaking: chuẩn bị → ghi âm → nộp (`?redo=<submissionId>` = làm lại) */
export default async function Page({ params }: { params: Promise<{ locale: string; program: string; questionId: string }> }) {
  const { locale, program, questionId } = await params;
  setRequestLocale(locale);
  return (
    <PageIntl page="(shell)/[program]/speaking/[questionId]">
      <ProgramGate program={program}>
        <Suspense>
          <SpeakingTaskPage questionId={questionId} />
        </Suspense>
      </ProgramGate>
    </PageIntl>
  );
}
