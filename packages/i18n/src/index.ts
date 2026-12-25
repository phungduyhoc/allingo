import vi from './messages/vi.json' with { type: 'json' };
import en from './messages/en.json' with { type: 'json' };
import ja from './messages/ja.json' with { type: 'json' };
import ko from './messages/ko.json' with { type: 'json' };
import th from './messages/th.json' with { type: 'json' };
import type { AppLocale } from './locales.js';

export { LOCALES, DEFAULT_LOCALE, DRAFT_LOCALES, STAFF_ONLY_NAMESPACES, INTL_LOCALE, isAppLocale, isDraftLocale, viOrEn, type AppLocale } from './locales.js';

export type Messages = typeof vi;

type Tree = { [k: string]: unknown };

const isObject = (x: unknown): x is Tree => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Gộp sâu: lớp sau đè lớp trước theo từng khoá lá; mảng thay nguyên khối */
export function mergeMessages(...layers: Tree[]): Tree {
  const out: Tree = {};
  for (const layer of layers) {
    for (const [k, v] of Object.entries(layer)) out[k] = isObject(v) && isObject(out[k]) ? mergeMessages(out[k], v) : v;
  }
  return out;
}

/**
 * Thông điệp theo locale. Đợt 5: ja/ko/th là bản dịch nháp – gộp trên en rồi vi (khoá thiếu, nhánh chỉ dành cho nhân viên →
 * bản en; en thiếu → vi), nên next-intl không gặp MISSING_MESSAGE. Code client chỉ cần hằng số locale → `@allingo/i18n/locales`.
 */
export const messages: Record<AppLocale, Messages> = {
  vi,
  en,
  ja: mergeMessages(vi, en, ja) as Messages,
  ko: mergeMessages(vi, en, ko) as Messages,
  th: mergeMessages(vi, en, th) as Messages,
};

/** Bản dịch thô (chưa gộp fallback) – kiểm thử độ phủ */
export const rawMessages: Record<AppLocale, Tree> = { vi, en, ja, ko, th };
