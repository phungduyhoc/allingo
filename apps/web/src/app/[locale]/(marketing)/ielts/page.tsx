import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { ProgramLandingPage, programLandingMetadata } from '@/features/marketing/program-landing';

/**
 * /ielts – trang giới thiệu IELTS (v1.2 – R1, ADR-0055): blocks CMS (`pages` slug `ielts`, fallback tĩnh i18n), định dạng IELTS
 * Academic, FAQPage JSON-LD, tuyên bố không liên kết (luôn hiện). Cờ `ff.catalog.program.ielts` tắt → "sắp ra mắt". ISR 300 s.
 */
export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return programLandingMetadata('ielts', locale);
}

export default async function IeltsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ProgramLandingPage locale={locale} program="ielts" />;
}
