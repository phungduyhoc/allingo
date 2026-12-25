import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { serializeJsonLd, type JsonLd } from '@/lib/seo/json-ld';
import { alternatesFor, absoluteUrl } from '@/lib/seo/site';
import { isDraftLocale } from '@allingo/i18n/locales';

const OG_LOCALE: Record<string, string> = { vi: 'vi_VN', en: 'en_US', ja: 'ja_JP', ko: 'ko_KR', th: 'th_TH' };

/**
 * <script type="application/ld+json"> an toàn (serializeJsonLd escape `<`, `>`, `&`). S11: mang nonce CSP của request (khối dữ liệu
 * không thực thi nhưng giữ quy tắc "mọi script inline có nonce" – Semgrep/ZAP không báo).
 */
export async function JsonLdScript({ data, id }: { data: JsonLd | JsonLd[] | null | undefined; id?: string }) {
  if (!data || (Array.isArray(data) && !data.length)) return null;
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  // nosemgrep: allingo-dangerously-set-inner-html – JSON-LD đã escape `<`, `>`, `&` (serializeJsonLd), không thực thi
  return <script type="application/ld+json" id={id} nonce={nonce} data-testid="json-ld" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}

/** Metadata trang marketing: tiêu đề, mô tả, canonical + hreflang, Open Graph/Twitter (ảnh OG lấy từ opengraph-image theo route) */
export function marketingMetadata(o: { locale: string; path: string; title: string; description?: string; type?: 'website' | 'article'; noindex?: boolean; absoluteTitle?: boolean; publishedTime?: string | null; modifiedTime?: string | null }): Metadata {
  const url = absoluteUrl(o.locale, o.path);
  return {
    title: o.absoluteTitle ? { absolute: o.title } : o.title,
    description: o.description,
    alternates: alternatesFor(o.locale, o.path),
    openGraph: {
      title: o.title,
      description: o.description,
      url,
      siteName: 'Allingo',
      locale: OG_LOCALE[o.locale] ?? 'vi_VN',
      alternateLocale: (['vi', 'en'] as const).filter((l) => l !== o.locale).map((l) => OG_LOCALE[l]!),
      type: o.type ?? 'website',
      ...(o.type === 'article' ? { publishedTime: o.publishedTime ?? undefined, modifiedTime: o.modifiedTime ?? undefined } : {}),
    },
    twitter: { card: 'summary_large_image', title: o.title, description: o.description },
    // Đợt 5: bản dịch nháp ja/ko/th không cho lập chỉ mục (chưa duyệt bản ngữ; không có trong sitemap/hreflang)
    ...(o.noindex || isDraftLocale(o.locale) ? { robots: { index: false, follow: true } } : {}),
  };
}
