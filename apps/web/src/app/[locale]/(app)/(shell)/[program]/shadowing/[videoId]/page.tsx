import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ShadowingSetPage } from '@/features/speech/shadowing-pages';
import { PageIntl } from '@/components/page-intl';
import { ProgramGate } from '@/features/program/program-gate';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'shadowing' });
  return { title: t('setTitle') };
}

/** C6 – luyện một bộ câu: nghe mẫu → nói lặp → chấm phát âm theo từ/âm vị */
export default async function Page({ params }: { params: Promise<{ locale: string; program: string; videoId: string }> }) {
  const { locale, program, videoId } = await params;
  setRequestLocale(locale);
  return (
    <PageIntl page="(shell)/[program]/shadowing/[videoId]">
      <ProgramGate program={program}>
        <ShadowingSetPage videoId={videoId} />
      </ProgramGate>
    </PageIntl>
  );
}
