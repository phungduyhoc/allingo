import { describe, expect, it } from 'vitest';
import type { PronunciationScore } from '@allingo/schemas/api/speech';
import { pronLanguage, suspectCount, toneCells } from './cjk-pron';

const word = (w: string, score: number, phonemes: Array<[string, number]>, error_type: string | null = null): PronunciationScore['words'][number] => ({ word: w, score, error_type, offset_ms: null, duration_ms: null, phonemes: phonemes.map(([p, s]) => ({ p, score: s })) });

describe('D8 – điểm phát âm CJK (web)', () => {
  it('ngôn ngữ hiển thị: theo đề/bộ câu, có tones → zh, mặc định en', () => {
    expect(pronLanguage({ tones: null }, 'ja')).toBe('ja');
    expect(pronLanguage({ tones: [{ syllable: 'ni', expected: 3, detected: null, score: 90 }] })).toBe('zh');
    expect(pronLanguage({ tones: null }, null)).toBe('en');
  });

  it('ghép âm tiết vào từng chữ Hán theo thứ tự từ, pinyin có dấu, nghi sai thanh khi < 75', () => {
    const score = {
      words: [word('我', 95, [['wo 3', 95]]), word('想', 90, [['xiang 3', 90]]), word('买', 68, [['mai 3', 68]]), word('书。', 88, [['shu 1', 88]])],
      tones: [
        { syllable: 'wo', expected: 3, detected: null, score: 95 },
        { syllable: 'xiang', expected: 3, detected: null, score: 90 },
        { syllable: 'mai', expected: 3, detected: null, score: 68 },
        { syllable: 'shu', expected: 1, detected: null, score: 88 },
      ],
    };
    const cells = toneCells(score)!;
    expect(cells.map((w) => w.map((c) => `${c.char}${c.tone ? `:${c.tone.pinyin}` : ''}`).join(''))).toEqual(['我:wǒ', '想:xiǎng', '买:mǎi', '书:shū。']);
    expect(cells[2]![0]!.tone).toMatchObject({ suspect: true, expected: 3, score: 68 });
    expect(suspectCount(cells)).toBe(1);
  });

  it('từ bị bỏ/thêm và từ kề bên không bị coi là sai thanh; không có tones → null', () => {
    const score = {
      words: [word('一', 60, [['yi 1', 60]]), word('本', 0, [['ben 3', 0]], 'Omission'), word('书', 70, [['shu 1', 70]]), word('好', 50, [['hao 3', 50]])],
      tones: [
        { syllable: 'yi', expected: 1, detected: null, score: 60 },
        { syllable: 'ben', expected: 3, detected: null, score: 0 },
        { syllable: 'shu', expected: 1, detected: null, score: 70 },
        { syllable: 'hao', expected: 3, detected: null, score: 50 },
      ],
    };
    const cells = toneCells(score)!;
    expect(cells.map((w) => w[0]!.tone!.suspect)).toEqual([false, false, false, true]);
    expect(toneCells({ words: score.words, tones: null })).toBeNull();
    expect(toneCells({ words: score.words, tones: [] })).toBeNull();
  });
});
