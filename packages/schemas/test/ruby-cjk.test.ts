import { describe, expect, it } from 'vitest';
import {
  describeQuestion,
  emptyAnswer,
  grade,
  hasRuby,
  isAnswered,
  keyAnswerOf,
  parseRuby,
  questionContentSchema,
  rubyToParen,
  rubyToPlain,
} from '../src/index.js';

const parseQuestionContent = (x: unknown) => questionContentSchema.parse(x);

describe('Đợt 4 – chú âm {chữ|đọc}', () => {
  it('tách đoạn, bỏ chú âm, dạng ngoặc cho AI; không khớp chỗ trống {{id}}', () => {
    const s = '{図書館|としょかん}で{本|ほん}を読みます。';
    expect(hasRuby(s)).toBe(true);
    expect(parseRuby(s)).toEqual([
      { base: '図書館', ruby: 'としょかん' },
      { text: 'で' },
      { base: '本', ruby: 'ほん' },
      { text: 'を読みます。' },
    ]);
    expect(rubyToPlain(s)).toBe('図書館で本を読みます。');
    expect(rubyToParen(s)).toBe('図書館（としょかん）で本（ほん）を読みます。');
    expect(rubyToPlain('{我|wǒ}{是|shì}学生。')).toBe('我是学生。');
    expect(hasRuby('The library opens at {{g1}}.')).toBe(false);
    expect(parseRuby('không có chú âm')).toEqual([{ text: 'không có chú âm' }]);
  });

  it('describeQuestion đưa cách đọc vào ngoặc (stem + lựa chọn)', () => {
    const c = parseQuestionContent({
      type: 'mcq_single',
      stem: '{毎朝|まいあさ}、駅まで（　　）います。',
      options: [
        { key: 'A', text: '歩いて' },
        { key: 'B', text: '{走|はし}って' },
      ],
      answer_key: { correct: 'A' },
      tags: [],
    });
    const d = describeQuestion(c, { type: 'mcq_single', selected: 'B' });
    expect(d.stem).toBe('毎朝（まいあさ）、駅まで（　　）います。');
    expect(d.options[1]!.text).toBe('走（はし）って');
  });
});

describe('Đợt 4 – viết chữ Hán/Kanji bằng bộ gõ', () => {
  const hw = parseQuestionContent({
    type: 'handwriting',
    stem: '看拼音，写汉字：bàn',
    target: '半',
    script: 'hanzi',
    reading: 'bàn',
    answer_key: { accept: ['伴'] },
    tags: [],
  });

  it('gõ đúng chữ (NFKC, bỏ khoảng trắng) hoặc dị thể chấp nhận → đúng; sai/trống → 0 điểm tự chấm', () => {
    expect(grade(hw, { type: 'handwriting', text: ' 半 ' })).toMatchObject({ is_correct: true, score: 1, auto: true });
    expect(grade(hw, { type: 'handwriting', text: '伴' })).toMatchObject({ is_correct: true, score: 1 });
    expect(grade(hw, { type: 'handwriting', text: '伞' })).toMatchObject({ is_correct: false, score: 0, auto: true });
    expect(grade(hw, emptyAnswer('handwriting'))).toMatchObject({ is_correct: false, score: 0 });
    expect(grade(hw, null)).toMatchObject({ is_correct: false, score: 0, auto: true });
    expect(isAnswered({ type: 'handwriting', text: '' })).toBe(false);
    expect(isAnswered({ type: 'handwriting', text: '半' })).toBe(true);
    expect(keyAnswerOf(hw)).toEqual({ type: 'handwriting', text: '半' });
  });

  it('chỉ có nét vẽ → vẫn chấm thủ công', () => {
    const r = grade(hw, {
      type: 'handwriting',
      strokes: [
        [
          [0, 0],
          [1, 1],
        ],
      ],
    });
    expect(r).toMatchObject({ is_correct: null, score: null, needs_manual: true });
  });
});

describe('Đợt 4 – chép chính tả tiếng Nhật/Trung theo ký tự', () => {
  const media = { audio_asset_id: '00000000-0000-4000-8000-000000000001' };
  const zh = parseQuestionContent({
    type: 'dictation',
    stem: '听写',
    media,
    answer_key: { text: '我们明天去图书馆。' },
    tags: [],
  });
  const ja = parseQuestionContent({
    type: 'dictation',
    stem: '書き取り',
    media,
    answer_key: { text: '明日は雨です。' },
    tags: [],
  });

  it('đúng hết → 1; sai một chữ không được bù bằng dung sai Levenshtein', () => {
    expect(grade(zh, { type: 'dictation', text: '我们明天去图书馆' })).toMatchObject({ is_correct: true, score: 1 });
    const one = grade(zh, { type: 'dictation', text: '我们今天去图书馆。' });
    expect(one.score).toBeCloseTo(7 / 8, 2);
    expect(one.is_correct).toBe(false);
    expect(grade(ja, { type: 'dictation', text: '明日は雨です' }).score).toBe(1);
    expect(grade(ja, { type: 'dictation', text: '明日は雪です' }).score).toBeCloseTo(5 / 6, 2);
  });

  it('chép có chú âm của người học vẫn so chữ gốc', () => {
    expect(grade(ja, { type: 'dictation', text: '{明日|あした}は{雨|あめ}です' }).score).toBe(1);
  });
});
