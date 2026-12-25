import { describe, expect, it } from 'vitest';
import { HSK_LEVEL_RULES, JLPT_LEVEL_RULES, pointsEstimate, pointsRuleFor, scoreByProgram } from '../src/index.js';

const jlptSkill = (code: string) =>
  code === 'vocab' || code === 'grammar'
    ? 'language_knowledge'
    : code === 'reading'
      ? 'reading'
      : code === 'listening'
        ? 'listening'
        : null;
const hskSkill = (code: string) => (['listening', 'reading', 'writing'].includes(code) ? code : null);
const m = (marks: number, max_marks: number) => ({ marks, max_marks });

describe('Đợt 4 – quy tắc cấp JLPT/HSK', () => {
  it('JLPT: N1–N3 ba phần × 60 sàn 19; N4–N5 gộp kiến thức + đọc 0–120 sàn 38; điểm đỗ theo cấp', () => {
    expect(JLPT_LEVEL_RULES.N3.sections.map((s) => [s.key, s.max, s.min_pass])).toEqual([
      ['language_knowledge', 60, 19],
      ['reading', 60, 19],
      ['listening', 60, 19],
    ]);
    expect(JLPT_LEVEL_RULES.N5.sections.map((s) => [s.key, s.max, s.min_pass])).toEqual([
      ['language_reading', 120, 38],
      ['listening', 60, 19],
    ]);
    expect(Object.values(JLPT_LEVEL_RULES).map((r) => [r.level, r.pass_mark])).toEqual([
      ['N1', 100],
      ['N2', 90],
      ['N3', 95],
      ['N4', 90],
      ['N5', 80],
    ]);
    for (const r of Object.values(JLPT_LEVEL_RULES)) expect(r.sections.reduce((x, y) => x + y.max, 0)).toBe(180);
  });

  it('HSK: cấp 1–2 tổng 200 (đỗ 120), cấp 3–6 tổng 300 (đỗ 180); 7–9 và cấp lạ chưa hỗ trợ', () => {
    expect(HSK_LEVEL_RULES['2']).toMatchObject({ total_max: 200, pass_mark: 120 });
    expect(HSK_LEVEL_RULES['3'].sections.map((s) => s.key)).toEqual(['listening', 'reading', 'writing']);
    for (const l of ['3', '4', '5', '6'] as const)
      expect(HSK_LEVEL_RULES[l]).toMatchObject({ total_max: 300, pass_mark: 180 });
    expect(pointsRuleFor('hsk', '7-9')).toBeNull();
    expect(pointsRuleFor('hsk', 'HSK3')?.level).toBe('3');
    expect(pointsRuleFor('jlpt', 'n3')?.level).toBe('N3');
    expect(pointsRuleFor('jlpt', null)).toBeNull();
    expect(pointsRuleFor('toeic', 'N3')).toBeNull();
  });

  it('điểm phần tuyến tính, làm tròn; đỗ cần tổng ≥ điểm đỗ VÀ mọi phần ≥ sàn', () => {
    const rule = JLPT_LEVEL_RULES.N3;
    const ok = pointsEstimate(
      rule,
      new Map([
        ['language_knowledge', m(40, 58)],
        ['reading', m(10, 16)],
        ['listening', m(20, 28)],
      ]),
    );
    expect(ok.sections.language_knowledge!.scaled).toBe(41);
    expect(ok.sections.reading!.scaled).toBe(38);
    expect(ok.sections.listening!.scaled).toBe(43);
    expect(ok).toMatchObject({ total: 122, passed: true, partial: false });
    // Tổng đủ điểm đỗ nhưng Đọc dưới sàn 19 → trượt
    const low = pointsEstimate(
      rule,
      new Map([
        ['language_knowledge', m(58, 58)],
        ['reading', m(4, 16)],
        ['listening', m(28, 28)],
      ]),
    );
    expect(low.sections.reading).toMatchObject({ scaled: 15, meets_min: false });
    expect(low).toMatchObject({ total: 135, passed: false });
    // Thiếu Nghe → không có tổng
    expect(pointsEstimate(rule, new Map([['language_knowledge', m(10, 20)]]))).toMatchObject({
      total: null,
      passed: null,
      partial: true,
    });
  });
});

describe('scoreByProgram – JLPT/HSK theo cấp đề', () => {
  it('JLPT N3 đủ phần: by_section gắn điểm phần, value = tổng, scale có đỗ/trượt', () => {
    const r = scoreByProgram({
      program: 'jlpt',
      kind: 'points',
      level: 'N3',
      skillOf: jlptSkill,
      bySection: { vocab: m(30, 35), grammar: m(15, 23), reading: m(12, 16), listening: m(21, 28) },
    });
    expect(r.sections).toEqual({ vocab: 47, grammar: 47, reading: 45, listening: 45 });
    expect(r.value).toBe(137);
    expect(r.scale).toMatchObject({
      program: 'jlpt',
      implemented: true,
      level: 'N3',
      total: 137,
      total_max: 180,
      max: 180,
      pass_mark: 95,
      passed: true,
      partial: false,
      estimated: true,
    });
    expect(r.skills).toEqual({
      language_knowledge: { scaled: 47, range: null },
      reading: { scaled: 45, range: null },
      listening: { scaled: 45, range: null },
    });
  });

  it('JLPT N5: phần gộp kiến thức + đọc không tách kỹ năng; đề một phần → value = điểm phần', () => {
    const r = scoreByProgram({
      program: 'jlpt',
      kind: 'points',
      level: 'N5',
      skillOf: jlptSkill,
      bySection: { vocab: m(10, 20), reading: m(5, 10), listening: m(12, 24) },
    });
    expect(r.scale).toMatchObject({
      sections: { language_reading: { scaled: 60, max: 120 }, listening: { scaled: 30 } },
      total: 90,
      passed: true,
    });
    expect(r.skills).toEqual({ listening: { scaled: 30, range: null } });
    const one = scoreByProgram({
      program: 'jlpt',
      kind: 'points',
      level: 'N3',
      skillOf: jlptSkill,
      bySection: { listening: m(14, 28) },
    });
    expect(one.value).toBe(30);
    expect(one.scale).toMatchObject({ total: null, partial: true });
  });

  it('HSK 3: ba phần × 100, HSK 2 không có Viết; không có cấp → chưa quy đổi', () => {
    const r = scoreByProgram({
      program: 'hsk',
      kind: 'points',
      level: '3',
      skillOf: hskSkill,
      bySection: { listening: m(30, 40), reading: m(21, 30), writing: m(4, 10) },
    });
    expect(r.sections).toEqual({ listening: 75, reading: 70, writing: 40 });
    expect(r.scale).toMatchObject({ total: 185, total_max: 300, pass_mark: 180, passed: true });
    const two = scoreByProgram({
      program: 'hsk',
      kind: 'points',
      level: '2',
      skillOf: hskSkill,
      bySection: { listening: m(20, 35), reading: m(15, 25) },
    });
    expect(two.scale).toMatchObject({ total: 117, total_max: 200, passed: false });
    const none = scoreByProgram({
      program: 'hsk',
      kind: 'points',
      skillOf: hskSkill,
      bySection: { listening: m(1, 2) },
    });
    expect(none.value).toBeNull();
    expect(none.scale).toMatchObject({ implemented: false });
  });
});
