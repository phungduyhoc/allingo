import type { CmsBlock, CmsPage, CmsText } from '@/lib/cms/types';
import { isLandingProgram, programStartPath, type LandingProgram } from './program-landing-data';

/**
 * Nội dung tĩnh khi CMS lỗi/không chạy (S10): dựng trang `home` / `toeic` cùng dạng blocks của CMS từ thông điệp i18n
 * (`marketing.fallback.*`) để giao diện + JSON-LD (FAQ) giữ nguyên cấu trúc. `t` = getTranslations('marketing.fallback').
 * v1.2 – R1: + trang giới thiệu `ielts` / `jlpt` / `hsk` (bản 1.0 mở cả 4 chương trình) – thêm khối "AI phản hồi thế nào" và câu
 * hỏi "miễn phí đến khi nào?" (chỉ khi năm ra mắt đang chạy; ngày lấy từ API, không ghi cứng).
 */

type T = ((key: string, values?: Record<string, string | number>) => string) & { raw: (key: string) => unknown };

export type FallbackSlug = 'home' | 'toeic' | LandingProgram;

export interface FallbackOptions {
  /** Tên hiển thị của chương trình (programs.<code>) cho câu hỏi năm ra mắt */
  programName?: string;
  /** Năm ra mắt đang chạy cho người xem → thêm câu hỏi "miễn phí đến khi nào?"; `date` = ngày kết thúc đã định dạng (null: chưa biết) */
  launch?: { date: string | null } | null;
}

export function fallbackPage(slug: FallbackSlug, t: T, locale: string, opts: FallbackOptions = {}): CmsPage {
  // Chuỗi đã dịch theo locale hiện tại (getTranslations) – gán cho cả vi/en để pickText trả đúng với mọi ngôn ngữ giao diện
  void locale;
  const L = (s: string): CmsText => ({ vi: s, en: s });
  const k = (key: string) => L(t(`${slug}.${key}`));
  const list = <X>(key: string) => (t.raw(`${slug}.${key}`) as X[] | undefined) ?? [];
  const program = isLandingProgram(slug) ? slug : null;
  const features = (key: string): CmsBlock => ({ blockType: 'features', heading: k(`${key}Heading`), items: list<{ icon: string; title: string; body: string }>(key).map((f) => ({ icon: f.icon, title: L(f.title), body: L(f.body) })) });
  const faq = list<{ q: string; a: string }>('faq').map((f) => ({ question: L(f.q), answer: L(f.a) }));
  if (program && opts.launch) {
    const name = opts.programName ?? program.toUpperCase();
    const answer = opts.launch.date ? t('launchFaq.aDate', { program: name, date: opts.launch.date }) : t('launchFaq.a', { program: name });
    faq.unshift({ question: L(t('launchFaq.q', { program: name })), answer: L(answer) });
  }
  // Trang chương trình: đăng ký xong vào thẳng khu học của chương trình; TOEIC/trang chủ giữ bài chẩn đoán TOEIC
  const register = program ? `/register?next=${programStartPath(program)}` : '/register?next=/toeic/diagnostic';
  const secondaryHref = slug === 'toeic' ? '/blog' : '/pricing';
  return {
    id: `fallback-${slug}`,
    slug,
    title: k('title'),
    layout: [
      { blockType: 'hero', eyebrow: k('eyebrow'), heading: k('heading'), subheading: k('subheading'), primaryCta: { label: k('primaryCta'), href: register }, secondaryCta: { label: k('secondaryCta'), href: secondaryHref } },
      features('features'),
      ...(program ? [features('ai')] : []),
      { blockType: 'pricing', heading: k('pricingHeading'), note: k('pricingNote'), program: program ?? 'toeic', highlightPlanCode: null },
      { blockType: 'faq', heading: k('faqHeading'), items: faq },
      { blockType: 'cta', heading: k('ctaHeading'), body: k('ctaBody'), button: { label: k('ctaButton'), href: program ? register : '/register' } },
    ],
    seo: { title: k('seoTitle'), description: k('seoDescription'), ogImage: null, canonical: null, noindex: false },
  };
}
