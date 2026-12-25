import { describe, expect, it } from 'vitest';
import { ieltsSpeakingCriteriaOf, ieltsSpeakingTestBand, ieltsWritingTestBand, scoreByProgram } from '../src/index.js';

/** Đợt 2 – band đề IELTS 4 kỹ năng (A332): Writing Task 2 nặng gấp đôi, Speaking trung bình tiêu chí, overall theo .25/.75 */

describe('ieltsWritingTestBand', () => {
  it('Task 2 nặng gấp đôi Task 1, làm tròn .25 → .5 / .75 → lên', () => {
    expect(ieltsWritingTestBand(6, 7)).toBe(6.5); // 20/3 = 6.67 → 6.5
    expect(ieltsWritingTestBand(5, 7)).toBe(6.5); // 19/3 = 6.33 → 6.5
    expect(ieltsWritingTestBand(6.5, 6)).toBe(6); // 18.5/3 = 6.17 → 6
    expect(ieltsWritingTestBand(8, 7.5)).toBe(7.5); // 23/3 = 7.67 → 7.5
    expect(ieltsWritingTestBand(7, 8.5)).toBe(8); // 24/3 = 8
  });
  it('Task bỏ trống / lỗi tính 0', () => {
    expect(ieltsWritingTestBand(null, 6)).toBe(4); // 12/3
    expect(ieltsWritingTestBand(6, null)).toBe(2); // 6/3
    expect(ieltsWritingTestBand(null, null)).toBe(0);
  });
});

describe('ieltsSpeakingTestBand', () => {
  const c = (fc: number, lr: number, gra: number, p: number) => ({ fluency_coherence: fc, lexical_resource: lr, grammatical_range_accuracy: gra, pronunciation: p });
  it('trung bình từng tiêu chí qua các Part (làm tròn 0,5) rồi band theo .25/.75', () => {
    const r = ieltsSpeakingTestBand([c(6, 6, 5, 6), c(7, 6, 6, 6), c(6, 7, 6, 6)]);
    expect(r.criteria).toEqual({ fluency_coherence: 6.5, lexical_resource: 6.5, grammatical_range_accuracy: 5.5, pronunciation: 6 });
    expect(r.band).toBe(6); // 24.5 / 4 = 6.125 → 6
  });
  it('Part bỏ trống tính 0 mọi tiêu chí; không Part nào → 0', () => {
    expect(ieltsSpeakingTestBand([c(6, 6, 6, 6), null, c(6, 6, 6, 6)]).band).toBe(4);
    expect(ieltsSpeakingTestBand([]).band).toBe(0);
  });
  it('đọc tiêu chí từ criterion_scores (thiếu khoá → null)', () => {
    expect(ieltsSpeakingCriteriaOf({ fluency_coherence: 6, lexical_resource: 6.5, grammatical_range_accuracy: 6, pronunciation: 7 })).toEqual(c(6, 6.5, 6, 7));
    expect(ieltsSpeakingCriteriaOf({ fluency_coherence: 6 })).toBeNull();
    expect(ieltsSpeakingCriteriaOf(null)).toBeNull();
  });
});

describe('scoreByProgram – IELTS 4 kỹ năng (extra_bands)', () => {
  const skillOf = (code: string) => (code.startsWith('listening') ? 'listening' : code.startsWith('reading') ? 'reading' : null);
  const bySection = { listening_p1: { marks: 30, max_marks: 40 }, reading_p1: { marks: 33, max_marks: 40 } };
  it('L/R tự chấm + W/S từ AI → overall khi đủ 4 kỹ năng', () => {
    const r = scoreByProgram({ program: 'ielts', kind: 'band', bySection, skillOf, module: 'academic', extra_bands: { writing: 6.5, speaking: 6 } });
    expect(r.scale.bands).toEqual({ listening: 7, reading: 7.5, writing: 6.5, speaking: 6 });
    expect(r.value).toBe(7); // 27 / 4 = 6.75 → 7
    expect(r.scale.partial).toBe(false);
    expect(r.skills.writing).toEqual({ scaled: 6.5, range: null });
  });
  it('chưa có W/S → không có overall (partial)', () => {
    const r = scoreByProgram({ program: 'ielts', kind: 'band', bySection, skillOf, module: 'academic' });
    expect(r.value).toBeNull();
    expect(r.scale.partial).toBe(true);
  });
});
