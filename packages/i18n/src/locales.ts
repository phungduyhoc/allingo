/**
 * Hằng số locale giao diện – entry riêng `@allingo/i18n/locales` (không kéo JSON thông điệp) để code client (routing, nút đổi
 * ngôn ngữ, route callback) nhập được mà không đưa ~1 MB thông điệp 5 ngôn ngữ vào bundle trình duyệt.
 */
export const LOCALES = ['vi', 'en', 'ja', 'ko', 'th'] as const;
export type AppLocale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: AppLocale = 'vi';

/**
 * Đợt 5: bản dịch NHÁP (AI soạn, chờ người duyệt bản ngữ) – web gắn `noindex` và không đưa vào sitemap/hreflang; vận hành có thể
 * tắt hẳn bằng `NEXT_PUBLIC_UI_LOCALES`. Khoá thiếu trong bản nháp tự rơi về en rồi vi (CLAUDE.md §5.11).
 */
export const DRAFT_LOCALES: readonly AppLocale[] = ['ja', 'ko', 'th'];

/** Nhánh thông điệp chỉ dành cho nhân viên vận hành (giữ vi/en; locale khác dùng bản en) */
export const STAFF_ONLY_NAMESPACES = ['admin', 'adminOps', 'contentTools'] as const;

/** Tên BCP 47 đầy đủ cho Intl (định dạng số/tiền/ngày) */
export const INTL_LOCALE: Record<AppLocale, string> = { vi: 'vi-VN', en: 'en-GB', ja: 'ja-JP', ko: 'ko-KR', th: 'th-TH' };

export function isAppLocale(x: string | undefined | null): x is AppLocale {
  return !!x && (LOCALES as readonly string[]).includes(x);
}

export function isDraftLocale(x: string | undefined | null): boolean {
  return !!x && (DRAFT_LOCALES as readonly string[]).includes(x);
}

/** Nội dung chỉ có vi/en (CMS, mẫu thông báo, cổng thanh toán): vi giữ vi, mọi locale khác dùng en */
export function viOrEn(locale: string | undefined | null): 'vi' | 'en' {
  return locale === 'vi' ? 'vi' : 'en';
}
