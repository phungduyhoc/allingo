import { describe, expect, it } from 'vitest';
import { HSK3_FULL_01, HSKK_FULL_TESTS, HSKK_IMAGES, HSKK_PRACTICE, JLPT_N3_FULL_01, JLPT_SPEAKING_N3, hasRuby, hskkAudioKey, jlptRetellAudioKey, rubyToPlain } from '@allingo/schemas';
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

  it('D8 – luyện nói JLPT "nghe rồi kể lại": đoạn nghe một lượt người dẫn ja-JP, TTS đọc bản bỏ chú âm', () => {
    const retell = JLPT_SPEAKING_N3.filter((s) => s.task === 'retell');
    expect(retell).toHaveLength(2);
    for (const s of retell) {
      const src = tts(jlptRetellAudioKey(s));
      expect(src.locale).toBe('ja-JP');
      expect(src.segments).toHaveLength(1);
      expect(src.segments[0]).toMatchObject({ speaker: 'N', accent: 'ja', text: rubyToPlain(s.listen_text!), ruby: s.listen_text });
    }
    // Bài không phải kể lại → không có audio
    for (const s of JLPT_SPEAKING_N3.filter((x) => x.task !== 'retell')) expect(sources.has(jlptRetellAudioKey(s))).toBe(false);
  });

  it('D8 – HSKK: mỗi câu nghe một lượt TTS zh-CN (Xiaoxiao/Yunxi xen kẽ), văn bản đúng listen_text; 4 tranh SVG', () => {
    const all = [...HSKK_FULL_TESTS.flatMap((t) => t.items), ...HSKK_PRACTICE];
    const listen = all.filter((s) => s.listen_text);
    expect(listen.length).toBe(15 + 10 + 10 + 10 + 6);
    for (const s of listen) {
      const src = tts(hskkAudioKey(s));
      expect(src.locale).toBe('zh-CN');
      expect(src.segments).toEqual([{ speaker: s.question_number % 2 === 1 ? 'N' : 'M1', accent: 'zh', text: s.listen_text }]);
    }
    for (const s of all.filter((x) => !x.listen_text)) expect(sources.has(hskkAudioKey(s))).toBe(false);
    for (const key of Object.keys(HSKK_IMAGES)) expect(sources.get(key)?.type).toBe('svg');
  });
});
