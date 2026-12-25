import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { ProgramLandingPage, programLandingMetadata } from '@/features/marketing/program-landing';

/**
 * /jlpt – trang giới thiệu JLPT (v1.2 – R1, ADR-0055): blocks CMS (`pages` slug `jlpt`, fallback tĩnh i18n), cấu trúc N5–N1 (Allingo
 * hiện có N3), nhãn "Nội dung đang hoàn thiện", FAQPage JSON-LD, tuyên bố không liên kết (luôn hiện). Cờ `ff.catalog.program.jlpt`
 * tắt → "sắp ra mắt". ISR 300 s.
 */
export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return programLandingMetadata('jlpt', locale);
}

export default async function JlptPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ProgramLandingPage locale={locale} program="jlpt" />;
}
