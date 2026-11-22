import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { AppLauncher } from '@/features/pwa/app-launcher';

/** v1.2 – R4: điểm vào của PWA đã cài (manifest `start_url`) – không lập chỉ mục */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function StartPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <AppLauncher />;
}
