import { INTL_LOCALE, isAppLocale } from '@allingo/i18n/locales';

/** Đợt 5 – locale BCP 47 cho Intl theo ngôn ngữ giao diện (vi-VN, en-GB, ja-JP, ko-KR, th-TH); lạ → vi-VN */
export function intlLocaleOf(locale: string | null | undefined): string {
  return isAppLocale(locale) ? INTL_LOCALE[locale] : 'vi-VN';
}
