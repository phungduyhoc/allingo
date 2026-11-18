import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { VoiceLivePage } from '@/features/voice/voice-live-page';
import { PageIntl } from '@/components/page-intl';
import { ProgramGate } from '@/features/program/program-gate';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'voiceLive' });
  return { title: t('title') };
}

/** Đợt 5 – hội thoại giọng nói thời gian thực với AI (LiveKit + Gemini Live) */
export default async function Page({ params }: { params: Promise<{ locale: string; program: string }> }) {
  const { locale, program } = await params;
  setRequestLocale(locale);
  return (
    <PageIntl page="(shell)/[program]/speaking/live">
      <ProgramGate program={program}>
        <VoiceLivePage />
      </ProgramGate>
    </PageIntl>
  );
}
