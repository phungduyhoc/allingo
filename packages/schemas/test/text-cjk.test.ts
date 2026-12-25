import { describe, expect, it } from 'vitest';
import {
  CJK_TOKEN_RE,
  cjkTokens,
  isCjk,
  joinSpoken,
  kataToHira,
  normalizeKana,
  pronunciationScoreSchema,
  speechLocaleOf,
  speechLocaleOfLanguage,
  spokenUnits,
  unitCount,
} from '../src/index.js';

describe('D8 – văn bản tiếng Nhật/Trung (text/cjk)', () => {
  it('isCjk: chữ Hán/kana; dấu câu CJK đứng riêng không tính', () => {
    expect(isCjk('我想买一本书')).toBe(true);
    expect(isCjk('カタカナ')).toBe(true);
    expect(isCjk('ひらがな')).toBe(true);
    expect(isCjk('Hello, world.')).toBe(false);
    expect(isCjk('。、「」')).toBe(false);
    expect(isCjk('')).toBe(false);
    expect(isCjk(null)).toBe(false);
  });

  it('cjkTokens / CJK_TOKEN_RE: mỗi chữ một token, cụm Latin/số giữ nguyên (như chép chính tả Đợt 4)', () => {
    expect(cjkTokens('私はOK3回')).toEqual(['私', 'は', 'OK3', '回']);
    expect(cjkTokens('コーヒー々')).toEqual(['コ', 'ー', 'ヒ', 'ー', '々']);
    expect('我 爱 你'.match(CJK_TOKEN_RE)).toEqual(['我', '爱', '你']);
  });

  it('spokenUnits / unitCount: CJK theo chữ, chữ viết khác theo từ, bỏ dấu câu', () => {
    expect(spokenUnits('我想买一本书。')).toEqual(['我', '想', '买', '一', '本', '书']);
    expect(spokenUnits('えーと、私は学生です。')).toEqual(['え', 'ー', 'と', '私', 'は', '学', '生', 'で', 'す']);
    expect(spokenUnits('我买了3本书，OK！')).toEqual(['我', '买', '了', '3', '本', '书', 'OK']);
    // Tiếng Anh: số đơn vị = số từ (như split theo khoảng trắng), bỏ dấu câu hai đầu
    expect(spokenUnits('Well, I think — it is good.')).toEqual(['Well', 'I', 'think', 'it', 'is', 'good']);
    expect(unitCount('Well, um, I think, uh, it is erm good. Hmm.')).toBe(
      'Well, um, I think, uh, it is erm good. Hmm.'.split(/\s+/).filter(Boolean).length,
    );
    expect(unitCount('雨が降っています')).toBe(8);
    // NFKC: số/Latin toàn độ rộng, katakana nửa độ rộng
    expect(spokenUnits('ＴＯＥＩＣ　９９０')).toEqual(['TOEIC', '990']);
    expect(spokenUnits('ｶﾞｯｺｳ')).toEqual(['ガ', 'ッ', 'コ', 'ウ']);
    expect(unitCount('')).toBe(0);
    expect(unitCount(undefined)).toBe(0);
    expect(unitCount(' 。、！ ')).toBe(0);
  });

  it('joinSpoken: CJK ghép liền, tiếng Anh nối khoảng trắng, bỏ đoạn rỗng', () => {
    expect(joinSpoken(['我想买一本书。', '然后去学校。'])).toBe('我想买一本书。然后去学校。');
    expect(joinSpoken(['Hello there.', '', 'How are you?'])).toBe('Hello there. How are you?');
    expect(joinSpoken([])).toBe('');
  });

  it('kataToHira / normalizeKana', () => {
    expect(kataToHira('カタカナ・ヴァイオリン')).toBe('かたかな・ゔぁいおりん');
    expect(kataToHira('コーヒー')).toBe('こーひー');
    expect(kataToHira('ヽヾ ABC 漢字')).toBe('ゝゞ ABC 漢字');
    expect(normalizeKana('ｶﾞｯｺｳ、 です。')).toBe('がっこうです');
    expect(normalizeKana('「アメ」が　ふる！')).toBe('あめがふる');
    expect(normalizeKana('コーヒー')).toBe('こーひー');
  });
});

describe('D8 – locale giọng nói theo chương trình', () => {
  it('speechLocaleOf theo registry target_language; mã lạ → en-US', () => {
    expect(speechLocaleOf('toeic')).toBe('en-US');
    expect(speechLocaleOf('ielts')).toBe('en-US');
    expect(speechLocaleOf('jlpt')).toBe('ja-JP');
    expect(speechLocaleOf('hsk')).toBe('zh-CN');
    expect(speechLocaleOf('unknown')).toBe('en-US');
    expect(speechLocaleOf(null)).toBe('en-US');
  });
  it('speechLocaleOfLanguage: en/ja/zh (catalog.videos.language); lạ → null', () => {
    expect(speechLocaleOfLanguage('ja')).toBe('ja-JP');
    expect(speechLocaleOfLanguage('zh')).toBe('zh-CN');
    expect(speechLocaleOfLanguage('en')).toBe('en-US');
    expect(speechLocaleOfLanguage('ko')).toBeNull();
    expect(speechLocaleOfLanguage(null)).toBeNull();
  });
  it('PronunciationScore.tones: mảng âm tiết (detected null) hoặc null', () => {
    const base = {
      accuracy: 91,
      fluency: 100,
      prosody: null,
      completeness: 100,
      overall: 94.6,
      words: [],
      pitch_contour: null,
      transcript: '我想买一本书',
      band: null,
      provider: 'azure',
    };
    expect(
      pronunciationScoreSchema.safeParse({
        ...base,
        tones: [{ syllable: 'mai', expected: 3, detected: null, score: 68 }],
      }).success,
    ).toBe(true);
    expect(pronunciationScoreSchema.safeParse({ ...base, tones: null }).success).toBe(true);
    expect(
      pronunciationScoreSchema.safeParse({
        ...base,
        tones: [{ syllable: 'mai', expected: 3.5, detected: null, score: 68 }],
      }).success,
    ).toBe(false);
  });
});
