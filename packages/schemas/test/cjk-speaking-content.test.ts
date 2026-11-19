import { describe, expect, it } from 'vitest';
import { JLPT_SPEAKING_N3 } from '../src/content/cjk/jlpt-speaking.js';
import { CJK_SHADOWING_SETS } from '../src/content/cjk/shadowing-cjk.js';
import type { JlptSpeakingSource, JlptSpeakingTask } from '../src/content/cjk/speaking-types.js';
import { RUBY_RE, parseRuby, rubyToPlain } from '../src/question/ruby.js';

const HAN = /\p{Script=Han}/u;
const KANA = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;
const TONE_VOWEL = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/gu;
const PINYIN = /^[A-Za-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü ,.?!]+$/u;
const ZH_TEXT = /^[\p{Script=Han}，。？！、：；]+$/u;
/** Chữ phồn thể hay lọt vào – văn bản HSK phải là giản thể */
const TRADITIONAL = [...'們這說學書會時個對還讓開'];

const len = (s: string) => [...s].length;
const hanCount = (s: string) => [...s].filter((c) => HAN.test(c)).length;
const sentenceCount = (s: string) => s.split(/[。！？]/).filter((x) => x.trim()).length;

/**
 * Chuỗi tiếng Nhật có ruby: mọi nhóm `{gốc|đọc}` có kanji ở gốc và cách đọc chỉ gồm kana; bỏ ruby không còn ngoặc lẻ; bỏ các nhóm
 * ruby thì không còn kanji nào (mọi từ có kanji đều được chú âm). Trả về bản không ruby.
 */
function checkJa(s: string, label: string): string {
  for (const seg of parseRuby(s))
    if ('base' in seg) {
      expect(seg.base, `${label}: ${seg.base}`).toMatch(HAN);
      expect(seg.ruby, `${label}: ${seg.base}`).toMatch(KANA);
    }
  const plain = rubyToPlain(s);
  expect(plain, label).not.toMatch(/[{}|]/);
  const stray = [...s.replace(new RegExp(RUBY_RE.source, 'g'), '')].filter((c) => HAN.test(c));
  expect(stray, `${label}: kanji ngoài ruby`).toEqual([]);
  return plain;
}

const jaFields = (item: JlptSpeakingSource): Array<[string, string]> => [
  ['instruction', item.instruction],
  ['model_answer', item.model_answer],
  ...(item.reading_text ? [['reading_text', item.reading_text] as [string, string]] : []),
  ...(item.situation ? [['situation', item.situation] as [string, string]] : []),
  ...(item.listener ? [['listener', item.listener] as [string, string]] : []),
  ...(item.listen_text ? [['listen_text', item.listen_text] as [string, string]] : []),
  ...(item.points ?? []).map((p, i) => [`points[${i}]`, p] as [string, string]),
];

const TIMING: Record<JlptSpeakingTask, { prep: number; response: number; slug: string; count: number }> = {
  read_aloud: { prep: 30, response: 45, slug: 'read', count: 4 },
  self_intro: { prep: 30, response: 60, slug: 'intro', count: 2 },
  situational: { prep: 30, response: 45, slug: 'situation', count: 4 },
  retell: { prep: 20, response: 60, slug: 'retell', count: 2 },
};

describe('D8 – luyện nói JLPT N3 tự biên soạn', () => {
  it('12 bài: 音読 4 · 自己紹介 2 · 場面 4 · 聞いて話す 2; khoá duy nhất theo mẫu', () => {
    expect(JLPT_SPEAKING_N3).toHaveLength(12);
    const counts: Record<string, number> = {};
    for (const item of JLPT_SPEAKING_N3) counts[item.task] = (counts[item.task] ?? 0) + 1;
    expect(counts).toEqual({ read_aloud: 4, self_intro: 2, situational: 4, retell: 2 });
    const keys = JLPT_SPEAKING_N3.map((x) => x.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const item of JLPT_SPEAKING_N3) {
      expect(item.key).toMatch(new RegExp(`^jlpt-n3-speak-${TIMING[item.task].slug}-\\d{2}$`));
      expect(item.level).toBe('N3');
      expect(item.topic, item.key).toMatch(/^[a-z0-9-]+$/);
      expect(item.title.vi.length, item.key).toBeGreaterThan(0);
      expect(item.title.en.length, item.key).toBeGreaterThan(0);
    }
  });

  it('thời gian chuẩn bị / trả lời theo dạng bài', () => {
    for (const item of JLPT_SPEAKING_N3) {
      expect(item.prep_sec, item.key).toBe(TIMING[item.task].prep);
      expect(item.response_sec, item.key).toBe(TIMING[item.task].response);
      expect(item.prep_sec).toBeGreaterThanOrEqual(10);
      expect(item.response_sec).toBeLessThanOrEqual(90);
    }
  });

  it('mọi chuỗi tiếng Nhật: ruby hợp lệ, mọi kanji đều được chú âm', () => {
    for (const item of JLPT_SPEAKING_N3) for (const [f, s] of jaFields(item)) checkJa(s, `${item.key}.${f}`);
  });

  it('trường theo dạng bài và độ dài', () => {
    for (const item of JLPT_SPEAKING_N3) {
      const instruction = rubyToPlain(item.instruction);
      expect(len(instruction), item.key).toBeLessThanOrEqual(50);
      const model = rubyToPlain(item.model_answer);
      expect(len(model), item.key).toBeGreaterThanOrEqual(40);
      // ~5 chữ/giây là trần cho người học N3 nói kịp trong thời gian trả lời
      expect(len(model), item.key).toBeLessThanOrEqual(item.response_sec * 5);
      switch (item.task) {
        case 'read_aloud': {
          const text = rubyToPlain(item.reading_text ?? '');
          expect(len(text), item.key).toBeGreaterThanOrEqual(60);
          expect(len(text), item.key).toBeLessThanOrEqual(120);
          expect(sentenceCount(text), item.key).toBeGreaterThanOrEqual(2);
          expect(sentenceCount(text), item.key).toBeLessThanOrEqual(4);
          expect(item.model_answer).toBe(item.reading_text);
          expect(item.points ?? item.situation ?? item.listen_text).toBeUndefined();
          break;
        }
        case 'self_intro':
          expect(item.points?.length, item.key).toBeGreaterThanOrEqual(4);
          expect(item.points?.length, item.key).toBeLessThanOrEqual(5);
          expect(item.reading_text ?? item.situation ?? item.listen_text).toBeUndefined();
          break;
        case 'situational':
          expect(len(rubyToPlain(item.situation ?? '')), item.key).toBeGreaterThan(20);
          expect(len(rubyToPlain(item.listener ?? '')), item.key).toBeGreaterThan(0);
          expect(item.reading_text ?? item.points ?? item.listen_text).toBeUndefined();
          break;
        case 'retell': {
          const text = rubyToPlain(item.listen_text ?? '');
          expect(len(text), item.key).toBeGreaterThanOrEqual(80);
          expect(len(text), item.key).toBeLessThanOrEqual(160);
          expect(item.reading_text ?? item.points ?? item.situation).toBeUndefined();
          break;
        }
      }
    }
  });

  it('cách đọc theo ngữ cảnh: 一日 ついたち (ngày) / いちにち (một ngày); 今日 きょう', () => {
    const all = JLPT_SPEAKING_N3.flatMap(jaFields).map(([, s]) => s);
    const readings = (base: string) =>
      new Set(all.flatMap((s) => parseRuby(s).flatMap((x) => ('base' in x && x.base === base ? [x.ruby] : []))));
    expect(readings('一日')).toEqual(new Set(['ついたち', 'いちにち']));
    expect(readings('今日')).toEqual(new Set(['きょう']));
    expect(readings('十日')).toEqual(new Set(['とおか']));
  });

  it('hướng dẫn: vi ≥ 40 ký tự, en ≥ 20', () => {
    for (const item of JLPT_SPEAKING_N3) {
      expect(item.explanation.vi.length, item.key).toBeGreaterThanOrEqual(40);
      expect(item.explanation.en.length, item.key).toBeGreaterThanOrEqual(20);
    }
  });
});

describe('D8 – bộ shadowing tiếng Nhật / tiếng Trung', () => {
  it('4 bộ × 8 câu; khoá duy nhất; chương trình ↔ ngôn ngữ ↔ giọng', () => {
    expect(CJK_SHADOWING_SETS).toHaveLength(4);
    const keys = CJK_SHADOWING_SETS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(CJK_SHADOWING_SETS.filter((s) => s.language === 'ja')).toHaveLength(2);
    expect(CJK_SHADOWING_SETS.filter((s) => s.language === 'zh')).toHaveLength(2);
    for (const s of CJK_SHADOWING_SETS) {
      expect(s.sentences, s.key).toHaveLength(8);
      expect(s.key).toMatch(new RegExp(`^cjk-shadow-${s.language}-[a-z0-9-]+$`));
      expect(s.program).toBe(s.language === 'ja' ? 'jlpt' : 'hsk');
      expect(s.level).toBe(s.language === 'ja' ? 'N3' : '3');
      expect(s.voice, s.key).toMatch(s.language === 'ja' ? /^ja-JP-[A-Za-z]+Neural$/ : /^zh-CN-[A-Za-z]+Neural$/);
      expect(s.category).toMatch(/^[a-z-]+$/);
      expect(s.title.vi.length).toBeGreaterThan(0);
      expect(s.title.en.length).toBeGreaterThan(0);
      for (const x of s.sentences) expect(x.vi.length, x.text).toBeGreaterThan(0);
    }
    expect(new Set(CJK_SHADOWING_SETS.map((s) => s.voice))).toEqual(
      new Set(['ja-JP-NanamiNeural', 'ja-JP-KeitaNeural', 'zh-CN-XiaoxiaoNeural', 'zh-CN-YunxiNeural']),
    );
    const texts = CJK_SHADOWING_SETS.flatMap((s) => s.sentences.map((x) => x.text));
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('ja: câu 10–30 ký tự, reading có ruby trên mọi kanji và bỏ ruby đúng bằng text', () => {
    for (const s of CJK_SHADOWING_SETS.filter((x) => x.language === 'ja'))
      for (const x of s.sentences) {
        expect(x.text, x.text).not.toMatch(/[{}|]/);
        expect(len(x.text), x.text).toBeGreaterThanOrEqual(10);
        expect(len(x.text), x.text).toBeLessThanOrEqual(30);
        expect(checkJa(x.reading, `${s.key}: ${x.text}`)).toBe(x.text);
      }
  });

  it('zh: giản thể, 8–20 chữ Hán, pinyin có dấu thanh', () => {
    for (const s of CJK_SHADOWING_SETS.filter((x) => x.language === 'zh'))
      for (const x of s.sentences) {
        expect(x.text, x.text).toMatch(ZH_TEXT);
        expect(hanCount(x.text), x.text).toBeGreaterThanOrEqual(8);
        expect(hanCount(x.text), x.text).toBeLessThanOrEqual(20);
        expect(
          [...x.text].filter((c) => TRADITIONAL.includes(c)),
          x.text,
        ).toEqual([]);
        expect(x.reading, x.text).toMatch(PINYIN);
        expect(x.reading, x.text).not.toMatch(HAN);
        // mỗi âm tiết không khinh thanh có đúng một dấu thanh → số dấu ≤ số chữ Hán và không quá ít
        const tones = x.reading.match(TONE_VOWEL)?.length ?? 0;
        expect(tones, x.text).toBeGreaterThan(0);
        expect(tones, x.text).toBeLessThanOrEqual(hanCount(x.text));
        expect(tones, x.text).toBeGreaterThanOrEqual(Math.ceil(hanCount(x.text) / 2));
      }
  });
});
