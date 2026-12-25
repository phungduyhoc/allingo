import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { ProgramLandingPage, programLandingMetadata } from '@/features/marketing/program-landing';

/**
 * /hsk – trang giới thiệu HSK/HSKK (v1.2 – R1, ADR-0055): blocks CMS (`pages` slug `hsk`, fallback tĩnh i18n), cấp HSK 1–6/7–9 +
 * HSKK (Allingo hiện có HSK 3, HSKK Sơ/Trung cấp), nhãn "Nội dung đang hoàn thiện", FAQPage JSON-LD, tuyên bố không liên kết (luôn
 * hiện). Cờ `ff.catalog.program.hsk` tắt → "sắp ra mắt". ISR 300 s.
 */
export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return programLandingMetadata('hsk', locale);
}

export default async function HskPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ProgramLandingPage locale={locale} program="hsk" />;
}
