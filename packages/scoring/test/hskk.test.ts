import { describe, expect, it } from 'vitest';
import { HSKK_PART_WEIGHTS, HSKK_PASS_MARK, hskkRepeatCap, hskkScaled, type HskkScoreItem } from '../src/index.js';

const items = (section: string, n: number, max: number, score: number | null, status: HskkScoreItem['status'] = 'graded'): HskkScoreItem[] =>
  Array.from({ length: n }, () => ({ section_code: section, score, max_score: max, status }));

/** Đề Sơ cấp đầy đủ: nhắc lại 15 × 4, nghe trả lời 10 × 4, trả lời câu hỏi 2 × 10 */
const beginner = (repeat: number, listen: number, answer: number) => [...items('hskk_repeat', 15, 4, repeat), ...items('hskk_listen_answer', 10, 4, listen), ...items('hskk_answer_question', 2, 10, answer)];

describe('D8 – hskkScaled (HSKK 0–100, ước tính)', () => {
  it('trọng số: Sơ cấp 30/30/40, Trung cấp 30/35/35 – tổng 100', () => {
    expect(HSKK_PART_WEIGHTS.hskk_beginner).toEqual({ hskk_repeat: 30, hskk_listen_answer: 30, hskk_answer_question: 40 });
    expect(HSKK_PART_WEIGHTS.hskk_intermediate).toEqual({ hskk_repeat: 30, hskk_describe_picture: 35, hskk_answer_question: 35 });
    for (const w of Object.values(HSKK_PART_WEIGHTS)) expect(Object.values(w).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('điểm tối đa → 100, đạt; tất cả 0 → 0, chưa đạt; luôn ước tính', () => {
    const top = hskkScaled('hskk_beginner', beginner(4, 4, 10));
    expect(top).toMatchObject({ total: 100, passed: true, pass_mark: 60, scale_max: 100, estimated: true, ungraded: 0 });
    expect(top.parts.map((p) => [p.section_code, p.points])).toEqual([
      ['hskk_repeat', 30],
      ['hskk_listen_answer', 30],
      ['hskk_answer_question', 40],
    ]);
    expect(hskkScaled('hskk_beginner', beginner(0, 0, 0))).toMatchObject({ total: 0, passed: false });
  });

  it('ranh giới đạt 59/60 (làm tròn nửa lên)', () => {
    // nhắc lại đủ (30) + nghe trả lời đủ (30) + trả lời câu hỏi 0 = 60 → đạt
    expect(hskkScaled('hskk_beginner', beginner(4, 4, 0))).toMatchObject({ total: 60, passed: true });
    // nghe trả lời 38/40 → 28,5 ⇒ 58,5 → 59 → chưa đạt
    const its = beginner(4, 4, 0);
    its.filter((i) => i.section_code === 'hskk_listen_answer').slice(0, 2).forEach((i) => (i.score = 3));
    expect(hskkScaled('hskk_beginner', its)).toMatchObject({ total: 59, passed: false });
    expect(HSKK_PASS_MARK).toBe(60);
    // 59,5 → 60 (nhắc lại 59/60 = 29,5 + 30)
    const half = beginner(4, 4, 0);
    half[0]!.score = 3;
    expect(hskkScaled('hskk_beginner', half)).toMatchObject({ total: 60, passed: true });
  });

  it('câu bỏ trống / không chấm được → 0 điểm và đếm ungraded theo phần', () => {
    const its = [...items('hskk_repeat', 10, 4, 4), ...items('hskk_describe_picture', 1, 10, 8), ...items('hskk_describe_picture', 1, 10, null, 'failed'), ...items('hskk_answer_question', 1, 10, 6), ...items('hskk_answer_question', 1, 10, null, 'unanswered')];
    const r = hskkScaled('hskk_intermediate', its);
    // 30 + 35 × 8/20 + 35 × 6/20 = 30 + 14 + 10,5 = 54,5 → 55
    expect(r).toMatchObject({ total: 55, passed: false, ungraded: 2 });
    expect(r.parts.find((p) => p.section_code === 'hskk_describe_picture')).toMatchObject({ raw: 8, raw_max: 20, points: 14, graded: 1, ungraded: 1, total: 2 });
    // Điểm "failed" có số (không nên xảy ra) vẫn không được tính
    const odd = hskkScaled('hskk_intermediate', [...items('hskk_repeat', 10, 4, 4), ...items('hskk_describe_picture', 2, 10, 10, 'failed'), ...items('hskk_answer_question', 2, 10, 10)]);
    expect(odd.total).toBe(65);
  });

  it('điểm câu vượt thang bị kẹp; phần lạ bỏ qua; đề thiếu phần chuẩn hoá theo trọng số có mặt', () => {
    expect(hskkScaled('hskk_beginner', [...beginner(9, 4, 10), ...items('reading', 3, 1, 1)]).total).toBe(100);
    // Chỉ có phần nhắc lại (đề rút gọn): 2/4 mỗi câu → 50
    expect(hskkScaled('hskk_beginner', items('hskk_repeat', 15, 4, 2)).total).toBe(50);
    expect(hskkScaled('hskk_beginner', [])).toMatchObject({ total: 0, passed: false, parts: [] });
  });
});

describe('D8 – trần câu nghe nhắc lại theo completeness của PA', () => {
  it('completeness < 50 → tối đa 2/4; ≥ 50 hoặc không có PA → giữ nguyên', () => {
    expect(hskkRepeatCap(4, 49)).toEqual({ score: 2, capped: true });
    expect(hskkRepeatCap(3, 10)).toEqual({ score: 2, capped: true });
    expect(hskkRepeatCap(2, 10)).toEqual({ score: 2, capped: false });
    expect(hskkRepeatCap(1, 0)).toEqual({ score: 1, capped: false });
    expect(hskkRepeatCap(4, 50)).toEqual({ score: 4, capped: false });
    expect(hskkRepeatCap(4, null)).toEqual({ score: 4, capped: false });
    expect(hskkRepeatCap(4, Number.NaN)).toEqual({ score: 4, capped: false });
  });
});
