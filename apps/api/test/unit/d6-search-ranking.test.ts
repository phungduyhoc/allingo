import { describe, expect, it } from 'vitest';
import { likeEscape, pgRegexEscape, PG_RANK_TIERS, QUESTION_INDEX_SETTINGS } from '../../src/modules/catalog/search/ranking.js';

describe('Đợt 6 – cấu hình xếp hạng (S140)', () => {
  it('Meilisearch: exactness trước typo; published_at:desc là luật cuối (không lấn độ liên quan)', () => {
    const rules = QUESTION_INDEX_SETTINGS.rankingRules;
    expect(rules.indexOf('exactness')).toBeLessThan(rules.indexOf('typo'));
    expect(rules.indexOf('words')).toBe(0);
    expect(rules.at(-1)).toBe('published_at:desc');
    expect(QUESTION_INDEX_SETTINGS.sortableAttributes).toContain('published_at');
    expect(QUESTION_INDEX_SETTINGS.searchableAttributes.slice(0, 2)).toEqual(['stem', 'options_text']);
    expect(QUESTION_INDEX_SETTINGS.typoTolerance.disableOnAttributes).toEqual(['tags']);
  });

  it('không có trường đáp án trong thuộc tính hiển thị/tìm kiếm', () => {
    const all = [...QUESTION_INDEX_SETTINGS.searchableAttributes, ...QUESTION_INDEX_SETTINGS.displayedAttributes];
    for (const k of ['answer_key', 'explanation', 'evidence', 'correct']) expect(all).not.toContain(k);
  });

  it('PostgreSQL: bậc đề nguyên từ > chuỗi con > lựa chọn > đoạn văn (cộng trigram ≤ 1 không vượt bậc)', () => {
    expect(PG_RANK_TIERS.stemWord - PG_RANK_TIERS.stemSubstring).toBeGreaterThanOrEqual(1);
    expect(PG_RANK_TIERS.stemSubstring).toBeGreaterThan(PG_RANK_TIERS.options);
    expect(PG_RANK_TIERS.options).toBeGreaterThan(PG_RANK_TIERS.passage);
  });

  it('thoát ký tự LIKE và regex', () => {
    expect(likeEscape('100%_a\\b')).toBe('100\\%\\_a\\\\b');
    expect(pgRegexEscape('a.b*(c)[d]{1}|e^$+?\\')).toBe('a\\.b\\*\\(c\\)\\[d\\]\\{1\\}\\|e\\^\\$\\+\\?\\\\');
  });
});
