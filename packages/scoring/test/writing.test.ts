import { describe, expect, it } from 'vitest';
import {
  applyIeltsWritingCaps,
  ieltsWritingBand,
  toeicWritingQuestionScore,
  weakestIeltsCriterion,
  writingConfidence,
  writingWarnings,
  hskWritingQuestionScore,
} from '../src/index.js';

const none = { off_topic: false, too_short: false };

describe('C4 – band IELTS Writing (server tính lại)', () => {
  it.each([
    [{ task: 6, coherence_cohesion: 6, lexical_resource: 6.5, grammatical_range_accuracy: 5.5 }, 6],
    [{ task: 6, coherence_cohesion: 6, lexical_resource: 6.5, grammatical_range_accuracy: 6 }, 6], // 6.125 → 6
    [{ task: 6.5, coherence_cohesion: 6, lexical_resource: 6.5, grammatical_range_accuracy: 6 }, 6.5], // 6.25 → 6.5
    [{ task: 7, coherence_cohesion: 7, lexical_resource: 7.5, grammatical_range_accuracy: 7.5 }, 7.5], // 7.25 → 7.5
    [{ task: 7, coherence_cohesion: 7.5, lexical_resource: 7.5, grammatical_range_accuracy: 7.5 }, 7.5], // 7.375 → 7.5
    [{ task: 7.5, coherence_cohesion: 7.5, lexical_resource: 8, grammatical_range_accuracy: 8 }, 8], // 7.75 → 8
  ])('%j → %d', (criteria, overall) => {
    expect(ieltsWritingBand(criteria, none).overall).toBe(overall);
  });

  it('trần TR/TA: too_short ≤ 5, off_topic ≤ 4; band làm tròn về bước 0,5 trong [0, 9]', () => {
    const c = { task: 7, coherence_cohesion: 6.3, lexical_resource: 9.4, grammatical_range_accuracy: -1 };
    expect(applyIeltsWritingCaps(c, { off_topic: false, too_short: true })).toEqual({
      task: 5,
      coherence_cohesion: 6.5,
      lexical_resource: 9,
      grammatical_range_accuracy: 0,
    });
    expect(applyIeltsWritingCaps(c, { off_topic: true, too_short: true }).task).toBe(4);
    expect(
      ieltsWritingBand(
        { task: 7, coherence_cohesion: 7, lexical_resource: 7, grammatical_range_accuracy: 7 },
        { off_topic: false, too_short: true },
      ).overall,
    ).toBe(6.5);
  });

  it('tiêu chí yếu nhất (hoà → theo thứ tự TR, CC, LR, GRA)', () => {
    expect(
      weakestIeltsCriterion({ task: 6, coherence_cohesion: 5.5, lexical_resource: 5.5, grammatical_range_accuracy: 6 }),
    ).toBe('coherence_cohesion');
    expect(
      weakestIeltsCriterion({ task: 6, coherence_cohesion: 6, lexical_resource: 6, grammatical_range_accuracy: 6 }),
    ).toBe('task');
  });
});

describe('C4 – confidence & cảnh báo', () => {
  it('too_short | off_topic | language_mismatch → low; còn lại giữ của model', () => {
    expect(writingConfidence('high', { too_short: true })).toBe('low');
    expect(writingConfidence('high', { language_mismatch: true })).toBe('low');
    expect(writingConfidence('high', { memorized_template: true })).toBe('high');
  });
  it('cảnh báo theo thứ tự ổn định + low_confidence', () => {
    expect(
      writingWarnings(
        {
          off_topic: false,
          too_short: true,
          memorized_template: true,
          language_mismatch: false,
          plagiarism_suspected: false,
        },
        'low',
      ),
    ).toEqual(['too_short', 'memorized_template', 'low_confidence']);
    expect(writingWarnings(null, 'normal')).toEqual([]);
  });
});

describe('C4 – điểm một câu TOEIC Writing', () => {
  it('nguyên trong [0, max]; Q8 trần theo số từ (< 150 → 2; 150–299 → 4)', () => {
    expect(toeicWritingQuestionScore(3.6, 3, { questionType: 'q1_5_picture', wordCount: 9 })).toBe(3);
    expect(toeicWritingQuestionScore(-1, 4, { questionType: 'q6_7_email', wordCount: 80 })).toBe(0);
    expect(toeicWritingQuestionScore(5, 5, { questionType: 'q8_essay', wordCount: 120 })).toBe(2);
    expect(toeicWritingQuestionScore(5, 5, { questionType: 'q8_essay', wordCount: 250 })).toBe(4);
    expect(toeicWritingQuestionScore(5, 5, { questionType: 'q8_essay', wordCount: 320 })).toBe(5);
  });
});

describe('Đợt 4 – hskWritingQuestionScore', () => {
  it('kẹp thang; đoạn văn HSK 5 có trần theo số chữ, câu HSK 4 không', () => {
    expect(hskWritingQuestionScore(3.4, 3, { taskType: 'sentence', charCount: 6 })).toBe(3);
    expect(hskWritingQuestionScore(7, 5, { taskType: 'short_essay', charCount: 82 })).toBe(5);
    expect(hskWritingQuestionScore(5, 5, { taskType: 'short_essay', charCount: 55 })).toBe(4);
    expect(hskWritingQuestionScore(4, 5, { taskType: 'short_essay', charCount: 30 })).toBe(2);
    expect(hskWritingQuestionScore(-1, 3, { taskType: 'sentence', charCount: 0 })).toBe(0);
  });
});
