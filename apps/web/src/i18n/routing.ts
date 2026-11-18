import { defineRouting } from 'next-intl/routing';
import { DEFAULT_LOCALE, LOCALES, isAppLocale, type AppLocale } from '@allingo/i18n/locales';

/**
 * Đợt 5: 5 ngôn ngữ giao diện (ja/ko/th là bản dịch nháp – noindex). `NEXT_PUBLIC_UI_LOCALES` (vd `vi,en`, inline lúc build) tắt
 * ngôn ngữ chưa duyệt ở môi trường thật; trống → bật cả 5. Ngôn ngữ mặc định luôn bật.
 */
const enabled = (process.env.NEXT_PUBLIC_UI_LOCALES ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(isAppLocale);

export const UI_LOCALES: readonly AppLocale[] = enabled.length ? LOCALES.filter((l) => l === DEFAULT_LOCALE || enabled.includes(l)) : LOCALES;

export const routing = defineRouting({
  locales: UI_LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: 'always',
});

export type { AppLocale };
