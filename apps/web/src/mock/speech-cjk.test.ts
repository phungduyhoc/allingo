import { describe, expect, it } from 'vitest';
import { speakingTaskSchema } from '@allingo/schemas/api/speech';
import { CJK_SHADOWING_SETS } from '@allingo/schemas/content/cjk/index';
import { toneCells } from '@/features/speech/cjk-pron';
import { MOCK_JLPT_SPEAKING, mockPronunciation, mockSpeakingResult, pinyinSyllables, speakingTaskDto } from './speech';

/** D8 – "máy chủ" giả: luyện nói JLPT + chấm phát âm CJK (để E2E mock chạy như API) */
describe('mock D8 – luyện nói JLPT và phát âm CJK', () => {
  it('tách pinyin có dấu thành âm tiết + thanh (n/ng/r cuối, thanh nhẹ = 5)', () => {
    expect(pinyinSyllables('Nǐ jīntiān zǎoshang jǐ diǎn qǐchuáng de?').map((s) => `${s.base}${s.tone}`)).toEqual(['ni3', 'jin1', 'tian1', 'zao3', 'shang5', 'ji3', 'dian3', 'qi3', 'chuang2', 'de5']);
    expect(pinyinSyllables('Zhōngguó érzi nǚ').map((s) => `${s.base}${s.tone}`)).toEqual(['zhong1', 'guo2', 'er2', 'zi5', 'nü3']);
    // Mọi câu mẫu tiếng Trung: số âm tiết = số chữ Hán (儿 nhi hoá – 哪儿 nǎr – gộp vào âm tiết trước)
    for (const set of CJK_SHADOWING_SETS.filter((s) => s.language === 'zh'))
      for (const s of set.sentences) expect(pinyinSyllables(s.reading).length, s.text).toBe([...s.text].filter((c, i, all) => /\p{Script=Han}/u.test(c) && !(c === '儿' && i > 0 && /\p{Script=Han}/u.test(all[i - 1]!))).length);
    // Chấm giả: 儿 nhi hoá không nhận âm tiết riêng – các chữ sau vẫn khớp đúng âm tiết
    const z = mockPronunciation('你想去哪儿玩？', 'r', { language: 'zh', reading: 'Nǐ xiǎng qù nǎr wán?' });
    expect(z.words.map((w) => `${w.word}${w.phonemes[0]?.p ?? ''}`)).toEqual(['你ni 3', '想xiang 3', '去qu 4', '哪nar 3', '儿', '玩wan 2']);
  });

  it('chấm phát âm giả: zh mỗi chữ một từ + tones, đúng một âm tiết nghi sai thanh; ja không âm vị, không tones; không band/prosody', () => {
    const zh = CJK_SHADOWING_SETS.find((s) => s.language === 'zh')!.sentences[0]!;
    const z = mockPronunciation(zh.text, 'rec-1', { language: 'zh', reading: zh.reading });
    expect(z).toMatchObject({ band: null, prosody: null });
    expect(z.words.every((w) => [...w.word].length === 1)).toBe(true);
    expect(z.tones!.length).toBeGreaterThan(3);
    const cells = toneCells(z)!;
    expect(cells.flat().filter((c) => c.tone?.suspect)).toHaveLength(1);
    const j = mockPronunciation('今日はいい天気ですね。', 'rec-2', { language: 'ja' });
    expect(j.tones).toBeNull();
    expect(j.words.map((w) => w.word).join('')).toBe('今日はいい天気ですね');
    expect(j.words.every((w) => w.phonemes.length === 0)).toBe(true);
    // Tiếng Anh giữ hành vi cũ
    expect(mockPronunciation('Good morning', 'x').band).not.toBeNull();
  });

  it('đề JLPT: DTO hợp lệ, ngôn ngữ ja, bài kể lại chỉ có audio (không văn bản đoạn nghe, không bài mẫu)', () => {
    expect(MOCK_JLPT_SPEAKING).toHaveLength(12);
    for (const t of MOCK_JLPT_SPEAKING) {
      const dto = speakingTaskSchema.parse({ ...speakingTaskDto(t), my_last: null });
      expect(dto).toMatchObject({ program: 'jlpt', language: 'ja', max_score: 5, scale: 'points', section_code: 'speaking' });
      expect(JSON.stringify(dto)).not.toContain('model_answer');
      expect(dto.audio !== null).toBe(dto.task_type === 'jlpt_retell');
    }
  });

  it('kết quả chấm giả JLPT: 0–5, nhận xét theo chiều, bài mẫu có chú âm', () => {
    const read = MOCK_JLPT_SPEAKING.find((t) => t.task_type === 'jlpt_read_aloud')!;
    const r = mockSpeakingResult('00000000-0000-4000-8000-000000000abc', read, null).result;
    expect(r).toMatchObject({ scale: 'points', max_score: 5, overall_score: 4 });
    expect(Object.keys(r.feedback.dimension_notes ?? {})).toContain('pronunciation');
    expect(r.model_answer_meta?.ruby).toMatch(/\{[^|]+\|[^}]+\}/);
    expect(r.pronunciation?.tones).toBeNull();
  });
});
