import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ScopedIntl } from '@/components/scoped-intl';
import { marketingMetadata } from '@/features/marketing/seo';
import { DownloadCenter } from '@/features/download/download-center';
import { detectBrowser, detectPlatform } from '@/features/download/platform';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'download' });
  return marketingMetadata({ locale, path: '/download', title: t('metaTitle'), description: t('metaDescription') });
}

/**
 * v1.2 – R4: trang công khai "Tải ứng dụng Allingo" (/{locale}/download). Tiêu đề/giới thiệu render ở server (SEO); khối cài đặt là
 * component client (nút cài PWA, manifest APK, URL cửa hàng từ cờ). Lớp gốc đã đọc `headers()` (nonce CSP) nên trang luôn động →
 * đoán nền tảng từ `User-Agent`/`Sec-CH-UA-Platform` ngay ở server để khối phù hợp đứng đầu từ lần vẽ đầu (không nhảy bố cục).
 */
export default async function DownloadPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'download' });
  const h = await headers();
  const ua = h.get('user-agent') ?? '';
  const platform = detectPlatform({ ua, uaPlatform: h.get('sec-ch-ua-platform') });
  return (
    <article className="mx-auto max-w-4xl space-y-8 px-4 py-12 sm:px-6 sm:py-16" data-testid="download-page">
      <header className="space-y-3">
        <h1 className="text-4xl font-extrabold tracking-tight text-navy sm:text-5xl dark:text-foreground">{t('title')}</h1>
        <p className="text-lg leading-relaxed text-muted-foreground">{t('lead')}</p>
      </header>
      {/* Provider lồng THAY thông điệp của layout – component client của trang chỉ dùng nhánh `download` */}
      <ScopedIntl namespaces={['download']}>
        <DownloadCenter initialPlatform={platform} initialBrowser={detectBrowser(ua)} />
      </ScopedIntl>
    </article>
  );
}
