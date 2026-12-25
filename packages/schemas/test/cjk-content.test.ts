import { describe, expect, it } from 'vitest';
import {
  CJK_FULL_TESTS,
  CJK_TESTS,
  HSK3_FULL_01,
  JLPT_N3_FULL_01,
  cjkCountBySection,
  grade,
  keyAnswerOf,
  questionContentSchema,
  skillOfSection,
  type CjkTest,
} from '../src/index.js';

const partCounts = (t: CjkTest) => {
  const out: Record<string, number> = {};
  for (const g of t.groups) out[g.part] = (out[g.part] ?? 0) + g.questions.length;
  return out;
};

describe('Đợt 4 – đề JLPT N3 / HSK 3 tự biên soạn', () => {
  it('mọi câu hợp lệ theo schema, khoá duy nhất, đáp án của khoá chấm được 100 %', () => {
    for (const t of CJK_FULL_TESTS) {
      const keys = t.groups.flatMap((g) => g.questions.map((q) => q.key));
      expect(new Set(keys).size, t.code).toBe(keys.length);
      for (const g of t.groups)
        for (const q of g.questions) {
          const c = questionContentSchema.parse(q.content);
          const key = keyAnswerOf(c);
          expect(key, q.key).not.toBeNull();
          expect(grade(c, key).is_correct, q.key).toBe(true);
        }
    }
  });

  it('JLPT N3: 102 câu đúng cấu trúc mondai; phần thi thuộc registry', () => {
    expect(cjkCountBySection(JLPT_N3_FULL_01)).toEqual({ vocab: 35, grammar: 23, reading: 16, listening: 28 });
    expect(partCounts(JLPT_N3_FULL_01)).toEqual({
      'jlpt.vocab.m1': 8,
      'jlpt.vocab.m2': 6,
      'jlpt.vocab.m3': 11,
      'jlpt.vocab.m4': 5,
      'jlpt.vocab.m5': 5,
      'jlpt.grammar.m1': 13,
      'jlpt.grammar.m2': 5,
      'jlpt.grammar.m3': 5,
      'jlpt.reading.m4': 4,
      'jlpt.reading.m5': 6,
      'jlpt.reading.m6': 4,
      'jlpt.reading.m7': 2,
      'jlpt.listening.m1': 6,
      'jlpt.listening.m2': 6,
      'jlpt.listening.m3': 3,
      'jlpt.listening.m4': 4,
      'jlpt.listening.m5': 9,
    });
    for (const g of JLPT_N3_FULL_01.groups) expect(skillOfSection('jlpt', g.section_code), g.group_key).not.toBeNull();
  });

  it('HSK 3: 80 câu (听力 40 · 阅读 30 · 书写 10); 书写 gồm sắp xếp câu + viết chữ', () => {
    expect(cjkCountBySection(HSK3_FULL_01)).toEqual({ listening: 40, reading: 30, writing: 10 });
    expect(partCounts(HSK3_FULL_01)).toMatchObject({
      'hsk.listening.p1': 10,
      'hsk.listening.p2': 10,
      'hsk.listening.p3': 10,
      'hsk.listening.p4': 10,
      'hsk.reading.p1': 10,
      'hsk.reading.p2': 10,
      'hsk.reading.p3': 10,
      'hsk.writing.p1': 5,
      'hsk.writing.p2': 5,
    });
    const writing = HSK3_FULL_01.groups
      .filter((g) => g.section_code === 'writing')
      .flatMap((g) => g.questions.map((q) => q.content.type));
    expect(writing).toEqual([...Array(5).fill('ordering'), ...Array(5).fill('handwriting')]);
  });

  it('nghe: mỗi câu một lời thoại TTS, nghe một lần ở Exam Mode; đáp án không dồn một vị trí', () => {
    for (const t of CJK_FULL_TESTS) {
      const counts: Record<string, number> = {};
      for (const g of t.groups) {
        if (g.section_code === 'listening') {
          expect(g.passage?.kind, g.group_key).toBe('audio_script');
          for (const q of g.questions)
            expect((q.content as { media?: { listen_policy?: string } }).media?.listen_policy).toBe('once');
        }
        for (const q of g.questions)
          if (q.content.type === 'mcq_single')
            counts[q.content.answer_key.correct] = (counts[q.content.answer_key.correct] ?? 0) + 1;
      }
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      for (const k of ['A', 'B', 'C']) expect(counts[k] ?? 0, `${t.code}:${k}`).toBeGreaterThan(total * 0.15);
    }
  });

  it('đề mini giữ nguyên nhóm của đề đầy đủ và có đủ phần tính điểm', () => {
    for (const t of CJK_TESTS.filter((x) => x.kind === 'mini')) {
      const full = CJK_FULL_TESTS.find((f) => f.program === t.program)!;
      for (const g of t.groups) expect(full.groups).toContain(g);
      const skills = new Set(t.groups.map((g) => skillOfSection(t.program, g.section_code)));
      expect([...skills].sort(), t.code).toEqual(
        t.program === 'jlpt' ? ['language_knowledge', 'listening', 'reading'] : ['listening', 'reading', 'writing'],
      );
    }
  });
});
