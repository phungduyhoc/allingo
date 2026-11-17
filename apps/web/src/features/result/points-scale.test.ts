import { describe, expect, it } from 'vitest';
import { scoreByProgram } from '@allingo/scoring';
import { levelLabel, parsePointsScale } from './points-scale';

const jlptSkill = (c: string) => (c === 'vocab' || c === 'grammar' ? 'language_knowledge' : c);

describe('Đợt 4 – parsePointsScale (JLPT/HSK)', () => {
  it('đọc scale của scoreByProgram: tổng, đỗ, từng phần + sàn', () => {
    const r = scoreByProgram({
      program: 'jlpt',
      kind: 'points',
      level: 'N3',
      skillOf: jlptSkill,
      bySection: {
        vocab: { marks: 30, max_marks: 35 },
        grammar: { marks: 15, max_marks: 23 },
        reading: { marks: 4, max_marks: 16 },
        listening: { marks: 21, max_marks: 28 },
      },
    });
    const v = parsePointsScale(r.scale)!;
    expect(v).toMatchObject({ program: 'jlpt', level: 'N3', totalMax: 180, passMark: 95, partial: false });
    expect(v.sections.map((s) => [s.key, s.scaled, s.meetsMin])).toEqual([
      ['language_knowledge', 47, true],
      ['reading', 15, false],
      ['listening', 45, true],
    ]);
    expect(v.passed).toBe(false);
    expect(levelLabel(v)).toBe('JLPT N3');
  });

  it('thang khác hoặc chưa quy đổi → null', () => {
    expect(parsePointsScale({ unit: 'band', bands: {} })).toBeNull();
    expect(parsePointsScale({ program: 'hsk', unit: 'points', implemented: false })).toBeNull();
    const hsk = scoreByProgram({
      program: 'hsk',
      kind: 'points',
      level: '3',
      skillOf: (c) => c,
      bySection: { listening: { marks: 1, max_marks: 2 } },
    });
    expect(parsePointsScale(hsk.scale)).toMatchObject({ total: null, partial: true, passed: null, totalMax: 300 });
    expect(levelLabel({ program: 'hsk', level: '3' })).toBe('HSK 3');
  });
});
