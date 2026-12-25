import { describe, expect, it } from 'vitest';
import { createTranslator } from 'next-intl';
import { messages } from '@allingo/i18n';
import { CJK_FULL_TESTS, HSKK_FULL_TESTS } from '@allingo/schemas/content';
import { pickText, type CmsBlock, type CmsPage, type FaqBlock, type FeaturesBlock, type HeroBlock } from '@/lib/cms/types';
import type { PublicFlags } from '@/lib/flags';
import { fallbackPage } from './fallback';
import { HSK_CONTENT_LEVELS, HSKK_CONTENT_LEVELS, JLPT_CONTENT_LEVELS, LANDING_PROGRAMS, hskFormat, ieltsBandScale, ieltsFormatRows, jlptFormatRows, jlptSectionFloors, marketingProgramOpen, programStartPath } from './program-landing-data';

/** v1.2 – R1: trang giới thiệu IELTS/JLPT/HSK – cờ ra mắt, thẻ định dạng (registry + quy tắc quy đổi), nội dung tĩnh i18n */

const LOCALES = ['vi', 'en', 'ja', 'ko', 'th'] as const;
const flags = (f: Record<string, boolean>): PublicFlags => ({ flags: f, ttlSec: 30, evaluatedAt: null });

function fallbackT(locale: (typeof LOCALES)[number], errors: string[] = []) {
  return createTranslator({ locale, messages: messages[locale], namespace: 'marketing.fallback', onError: (e) => errors.push(e.message) }) as never;
}
const block = <B extends CmsBlock>(p: CmsPage, type: B['blockType'], i = 0) => p.layout!.filter((b) => b.blockType === type)[i] as B;
const texts = (p: CmsPage): string[] =>
  JSON.stringify(p.layout)
    .match(/"vi":"((?:[^"\\]|\\.)*)"/g)!
    .map((s) => s.slice(6, -1));

describe('marketingProgramOpen – cờ ra mắt ff.catalog.program.<mã>', () => {
  it('bản 1.0: mở khi chưa tải được cờ / thiếu khoá / bật; chỉ tắt RÕ mới về "sắp ra mắt"', () => {
    for (const p of LANDING_PROGRAMS) {
      expect(marketingProgramOpen(null, p)).toBe(true);
      expect(marketingProgramOpen(flags({}), p)).toBe(true);
      expect(marketingProgramOpen(flags({ [`ff.catalog.program.${p}`]: true }), p)).toBe(true);
      expect(marketingProgramOpen(flags({ [`ff.catalog.program.${p}`]: false }), p)).toBe(false);
    }
    // cờ của chương trình khác không ảnh hưởng
    expect(marketingProgramOpen(flags({ 'ff.catalog.program.jlpt': false }), 'hsk')).toBe(true);
  });
});

describe('thẻ định dạng – số liệu từ registry/@allingo/scoring', () => {
  it('IELTS Academic máy tính: L 4 phần/40 câu/≈30′, R 3 bài/40 câu/60′, W 2 Task/60′, S 3 Part/11–14′; band 0–9 bước 0,5', () => {
    expect(ieltsFormatRows()).toEqual([
      { skill: 'listening', parts: 4, questions: 40, minutes: 30, minutesMax: null, approx: true },
      { skill: 'reading', parts: 3, questions: 40, minutes: 60, minutesMax: null, approx: false },
      { skill: 'writing', parts: 2, questions: null, minutes: 60, minutesMax: null, approx: false },
      { skill: 'speaking', parts: 3, questions: null, minutes: 11, minutesMax: 14, approx: false },
    ]);
    expect(ieltsBandScale()).toEqual({ min: 0, max: 9, step: 0.5 });
  });

  it('JLPT N5→N1: phần tính điểm, đỗ/180, điểm sàn; chỉ N3 có đề', () => {
    const rows = jlptFormatRows();
    expect(rows.map((r) => [r.level, r.pass, r.total, r.available])).toEqual([
      ['N5', 80, 180, false],
      ['N4', 90, 180, false],
      ['N3', 95, 180, true],
      ['N2', 90, 180, false],
      ['N1', 100, 180, false],
    ]);
    expect(rows.find((r) => r.level === 'N5')!.sections).toEqual(['language_reading', 'listening']);
    expect(rows.find((r) => r.level === 'N1')!.sections).toEqual(['language_knowledge', 'reading', 'listening']);
    expect(jlptSectionFloors()).toEqual({ min: 19, max: 60, minCombined: 38, maxCombined: 120 });
  });

  it('HSK 1–6 (2.0) + 7–9 chưa quy đổi; HSKK Sơ/Trung cấp theo đồng hồ phần thi; chỉ HSK 3 + 2 cấp HSKK có đề', () => {
    const f = hskFormat();
    expect(f.levels.map((r) => [r.level, r.sections.length, r.pass, r.total, r.available])).toEqual([
      ['1', 2, 120, 200, false],
      ['2', 2, 120, 200, false],
      ['3', 3, 180, 300, true],
      ['4', 3, 180, 300, false],
      ['5', 3, 180, 300, false],
      ['6', 3, 180, 300, false],
    ]);
    expect(f.unscored).toEqual(['7-9']);
    expect(f.hskk).toEqual([
      { level: 'hskk_beginner', sections: ['hskk_repeat', 'hskk_listen_answer', 'hskk_answer_question'], max: 100, pass: 60, available: true },
      { level: 'hskk_intermediate', sections: ['hskk_repeat', 'hskk_describe_picture', 'hskk_answer_question'], max: 100, pass: 60, available: true },
    ]);
  });

  it('cấp "Có đề trên Allingo" khớp nội dung đề đầy đủ tự biên soạn (không nhận vơ cấp chưa có)', () => {
    const levelsOf = (program: string) => [...new Set(CJK_FULL_TESTS.filter((x) => x.program === program).map((x) => x.level))].sort();
    expect([...JLPT_CONTENT_LEVELS].sort()).toEqual(levelsOf('jlpt'));
    expect([...HSK_CONTENT_LEVELS].sort()).toEqual(levelsOf('hsk'));
    expect([...HSKK_CONTENT_LEVELS].sort()).toEqual([...new Set(HSKK_FULL_TESTS.map((x) => x.level))].sort());
  });
});

describe('fallbackPage – trang chương trình (CMS lỗi/không chạy)', () => {
  it('đủ khoá ở 5 ngôn ngữ; hero → đăng ký vào khu học chương trình; 2 khối features (luyện gì + AI phản hồi); FAQ', () => {
    for (const locale of LOCALES) {
      for (const p of LANDING_PROGRAMS) {
        const errors: string[] = [];
        const page = fallbackPage(p, fallbackT(locale, errors), locale, { programName: p.toUpperCase(), launch: { date: null } });
        expect(errors, `${locale}/${p}`).toEqual([]);
        expect(page.slug).toBe(p);
        expect(page.layout!.map((b) => b.blockType)).toEqual(['hero', 'features', 'features', 'pricing', 'faq', 'cta']);
        const hero = block<HeroBlock>(page, 'hero');
        expect(hero.primaryCta?.href).toBe(`/register?next=${programStartPath(p)}`);
        expect(hero.secondaryCta?.href).toBe('/pricing');
        expect(block<FeaturesBlock>(page, 'features', 0).items).toHaveLength(4);
        expect(block<FeaturesBlock>(page, 'features', 1).items).toHaveLength(3);
        expect(block<FaqBlock>(page, 'faq').items).toHaveLength(4);
        expect(pickText(page.seo?.title, locale)).toMatch(/Allingo/);
        // không còn biến ICU chưa thay
        for (const s of texts(page)) expect(s, `${locale}/${p}`).not.toMatch(/\{\w+\}/);
      }
    }
  });

  it('câu hỏi "miễn phí đến khi nào?": chỉ trong năm ra mắt, đứng đầu; ngày từ API (không ghi cứng), chưa biết → trang Bảng giá', () => {
    const t = fallbackT('vi');
    const off = fallbackPage('ielts', t, 'vi', { programName: 'IELTS', launch: null });
    expect(block<FaqBlock>(off, 'faq').items).toHaveLength(3);
    expect(JSON.stringify(off.layout)).not.toContain('miễn phí đến khi nào');

    const noDate = block<FaqBlock>(fallbackPage('jlpt', t, 'vi', { programName: 'JLPT', launch: { date: null } }), 'faq').items![0]!;
    expect(pickText(noDate.question, 'vi')).toBe('Luyện JLPT trên Allingo miễn phí đến khi nào?');
    expect(pickText(noDate.answer, 'vi')).toContain('đến ngày kết thúc chung công bố trên trang Bảng giá');
    expect(pickText(noDate.answer, 'vi')).toContain('ít nhất 30 ngày');

    const dated = block<FaqBlock>(fallbackPage('hsk', t, 'vi', { programName: 'HSK', launch: { date: '30 tháng 11, 2027' } }), 'faq').items![0]!;
    expect(pickText(dated.answer, 'vi')).toContain('toàn bộ tính năng HSK đến 30 tháng 11, 2027.');
    // không ghi cứng năm/ngày kết thúc trong thông điệp của trang chương trình
    for (const locale of LOCALES) {
      const fb = (messages[locale] as unknown as { marketing: { fallback: Record<string, unknown> } }).marketing.fallback;
      expect(JSON.stringify([fb.launchFaq, ...LANDING_PROGRAMS.map((p) => fb[p])]), locale).not.toMatch(/20\d\d/);
    }
  });

  it('home/toeic giữ nguyên cấu trúc cũ (5 khối, chẩn đoán TOEIC, blog/pricing)', () => {
    const t = fallbackT('vi');
    const home = fallbackPage('home', t, 'vi');
    const toeic = fallbackPage('toeic', t, 'vi');
    for (const p of [home, toeic]) {
      expect(p.layout!.map((b) => b.blockType)).toEqual(['hero', 'features', 'pricing', 'faq', 'cta']);
      expect(block<HeroBlock>(p, 'hero').primaryCta?.href).toBe('/register?next=/toeic/diagnostic');
    }
    expect(block<HeroBlock>(home, 'hero').secondaryCta?.href).toBe('/pricing');
    expect(block<HeroBlock>(toeic, 'hero').secondaryCta?.href).toBe('/blog');
  });
});
