import { Suspense } from 'react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { WritingEditorPage } from '@/features/writing/writing-editor-page';
import { PageIntl } from '@/components/page-intl';
import { ProgramGate } from '@/features/program/program-gate';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'writing' });
  return { title: t('editor.title') };
}

/** C4 – trình soạn bài Writing (`?redo=<submissionId>` = làm lại); useSearchParams cần Suspense */
export default async function Page({ params }: { params: Promise<{ locale: string; program: string; questionId: string }> }) {
  const { locale, program, questionId } = await params;
  setRequestLocale(locale);
  return (
    <PageIntl page="(shell)/[program]/writing/[questionId]">
      <ProgramGate program={program}>
        <Suspense>
          <WritingEditorPage questionId={questionId} />
        </Suspense>
      </ProgramGate>
    </PageIntl>
  );
}
