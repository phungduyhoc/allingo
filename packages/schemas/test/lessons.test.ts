import { describe, expect, it } from 'vitest';
import { gradeLessonCheck, nextLessonScore, normalizeLessonStepType, publicLessonStepContent } from '../src/api/lessons.js';

const check = {
  question: {
    type: 'mcq_single',
    stem: 'By next Monday, we ______ the report.',
    options: [
      { key: 'A', text: 'finish' },
      { key: 'B', text: 'will have finished' },
    ],
    answer_key: { correct: 'B' },
    explanation: { vi: 'Tương lai hoàn thành', en: 'Future perfect' },
  },
};

describe('Đợt 1 – bài học từng bước', () => {
  it('loại bước: text (cũ) → teach; loại lạ → teach; loại spec giữ nguyên', () => {
    expect(normalizeLessonStepType('text')).toBe('teach');
    expect(normalizeLessonStepType('check')).toBe('check');
    expect(normalizeLessonStepType('ai_grade')).toBe('ai_grade');
    expect(normalizeLessonStepType('video')).toBe('teach');
  });

  it('nội dung công khai: check bỏ answer_key/explanation; bài khoá → {}; check sai schema → {}', () => {
    const pub = publicLessonStepContent('check', check) as { question: Record<string, unknown> };
    expect(pub.question.stem).toContain('next Monday');
    expect(pub.question.answer_key).toBeUndefined();
    expect(pub.question.explanation).toBeUndefined();
    expect(publicLessonStepContent('teach', { vi: 'x' }, true)).toEqual({});
    expect(publicLessonStepContent('check', { question: { type: 'essay', stem: 'x' } })).toEqual({});
    expect(publicLessonStepContent('teach', { vi: 'Học', en: 'Learn' })).toEqual({ vi: 'Học', en: 'Learn' });
  });

  it('chấm bước check bằng grade(): đúng/sai + đáp án + giải thích; khác dạng câu → mismatch', () => {
    expect(gradeLessonCheck(check, { type: 'mcq_single', selected: 'B' })).toMatchObject({ correct: true, correct_answer: 'B', mismatch: false, explanation: { vi: 'Tương lai hoàn thành' } });
    expect(gradeLessonCheck(check, { type: 'mcq_single', selected: 'A' })).toMatchObject({ correct: false });
    expect(gradeLessonCheck(check, { type: 'mcq_multi', selected: ['B'] })).toMatchObject({ mismatch: true });
    expect(gradeLessonCheck({ question: { type: 'essay' } }, { type: 'mcq_single', selected: 'A' })).toBeNull();
  });

  it('% đúng lần đầu cập nhật dần theo số câu kiểm tra đã làm', () => {
    expect(nextLessonScore(null, 0, true)).toBe(100);
    expect(nextLessonScore(null, 0, false)).toBe(0);
    expect(nextLessonScore(0, 1, true)).toBe(50);
    expect(nextLessonScore(50, 2, true)).toBe(66.67);
    expect(nextLessonScore(66.67, 3, false)).toBe(50);
  });
});
