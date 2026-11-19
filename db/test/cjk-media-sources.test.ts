import { describe, expect, it } from 'vitest';
import { HSK3_FULL_01, JLPT_N3_FULL_01, hasRuby, rubyToPlain } from '@allingo/schemas';
import { cjkMediaSources } from '../seed/index.js';

/**
 * D8 – nguồn TTS lời thoại JLPT/HSK cho `seed:media`: TTS chỉ nhận văn bản thường (khoá cache TTS như trước khi thêm furigana),
 * bản chú âm đi kèm ở `ruby` để ghi vào transcript có mốc thời gian.
 */
describe('cjkMediaSources (D8 – furigana JLPT)', () => {
  const sources = cjkMediaSources();
  const tts = (key: string) => {
    const s = sources.get(key);
    if (s?.type !== 'tts') throw new Error(`thiếu nguồn TTS ${key}`);
    return s;
  };

  it('JLPT: TTS đọc văn bản thường; đoạn có chữ Hán mang bản chú âm khớp đúng văn bản thường', () => {
    const groups = JLPT_N3_FULL_01.groups.filter((g) => g.passage?.kind === 'audio_script');
    expect(groups.length).toBe(28);
    let withRuby = 0;
    for (const g of groups) {
      const src = tts(`jlpt:${g.group_key}:audio`);
      expect(src.locale).toBe('ja-JP');
      for (const seg of src.segments) {
        expect(hasRuby(seg.text), seg.text).toBe(false);
        if (seg.ruby) {
          withRuby++;
          expect(rubyToPlain(seg.ruby)).toBe(seg.text);
        } else {
          expect(/\p{Script=Han}/u.test(seg.text), seg.text).toBe(false);
        }
      }
    }
    expect(withRuby).toBeGreaterThan(100);
  });

  it('HSK: nguồn TTS giữ nguyên cấu trúc cũ (không có `ruby`) – hash nguồn không đổi, không phải sinh lại audio', () => {
    for (const g of HSK3_FULL_01.groups.filter((x) => x.passage?.kind === 'audio_script'))
      for (const seg of tts(`hsk:${g.group_key}:audio`).segments)
        expect(Object.keys(seg)).toEqual(['speaker', 'accent', 'text']);
  });
});
