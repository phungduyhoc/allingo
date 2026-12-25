import { describe, expect, it } from 'vitest';
import { HSKK_BEGINNER_01 } from '../src/content/hskk/beginner-01.js';
import { HSKK_IMAGES } from '../src/content/hskk/images.js';
import { HSKK_INTERMEDIATE_01 } from '../src/content/hskk/intermediate-01.js';
import { HSKK_PRACTICE } from '../src/content/hskk/practice.js';
import type { HskkItemSource, HskkPart } from '../src/content/hskk/types.js';

const TESTS = [HSKK_BEGINNER_01, HSKK_INTERMEDIATE_01];
const ALL: HskkItemSource[] = [...HSKK_BEGINNER_01.items, ...HSKK_INTERMEDIATE_01.items, ...HSKK_PRACTICE];

const hanziCount = (s: string) => s.match(/[一-鿿]/gu)?.length ?? 0;
/** Chỉ chữ Hán + dấu câu tiếng Trung – không khoảng trắng, chữ Latin, số Ả Rập */
const ZH_ONLY = /^[一-鿿，。？！、：；“”]+$/u;
/** Một số chữ CHỈ có ở dạng phồn thể (bản giản thể khác chữ) */
const TRADITIONAL = [...'們這說學書會時個對還讓開買賣來過後裡見長電話語讀寫飯館醫錢點鐘麼歡車門問間東號歲爺媽現從給視樂師筆'];
const TONE_MARK = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜĀÁǍÀĒÉĚÈŌÓǑÒ]/u;
/**
 * Số âm tiết pinyin = tổng số cụm nguyên âm của từng từ (y/w là phụ âm; dấu cách, dấu câu, gạch nối, dấu ' tách từ).
 * Nội dung không dùng 儿化 nên mỗi chữ Hán ứng với đúng một âm tiết.
 */
const syllableCount = (pinyin: string) =>
  pinyin
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .reduce((n, w) => n + (w.match(/[aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+/giu)?.length ?? 0), 0);
/** Câu (tách theo 。？！), bỏ câu rất ngắn dùng chung như 为什么 */
const sentences = (s: string) => s.split(/[。？！]/u).filter((x) => hanziCount(x) >= 6);
const vlen = (s: string) => [...s].length;

const partSequence = (items: HskkItemSource[]) => {
  const out: Array<[HskkPart, number]> = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (last && last[0] === it.part) last[1] += 1;
    else out.push([it.part, 1]);
  }
  return out;
};

describe('D8 – nội dung HSKK tự biên soạn', () => {
  it('Sơ cấp 01: 27 câu – 听后重复 ×15 → 听后回答 ×10 → 回答问题 ×2, số câu 1..27 liên tục', () => {
    const t = HSKK_BEGINNER_01;
    expect(t.code).toBe('hskk-beginner-01');
    expect(t.items).toHaveLength(27);
    expect(partSequence(t.items)).toEqual([
      ['repeat', 15],
      ['listen_answer', 10],
      ['answer_question', 2],
    ]);
    expect(t.items.map((i) => i.question_number)).toEqual(Array.from({ length: 27 }, (_, i) => i + 1));
    expect(t.items.every((i) => i.level === 'hskk_beginner')).toBe(true);
    expect(t.items.every((i, n) => i.key === `hskk-b01-q${String(n + 1).padStart(2, '0')}`)).toBe(true);
  });

  it('Trung cấp 01: 14 câu – 听后重复 ×10 → 看图说话 ×2 → 回答问题 ×2, số câu 1..14 liên tục', () => {
    const t = HSKK_INTERMEDIATE_01;
    expect(t.code).toBe('hskk-intermediate-01');
    expect(t.items).toHaveLength(14);
    expect(partSequence(t.items)).toEqual([
      ['repeat', 10],
      ['describe_picture', 2],
      ['answer_question', 2],
    ]);
    expect(t.items.map((i) => i.question_number)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(t.items.every((i) => i.level === 'hskk_intermediate')).toBe(true);
    expect(t.items.every((i, n) => i.key === `hskk-i01-q${String(n + 1).padStart(2, '0')}`)).toBe(true);
  });

  it('ngân hàng luyện tập: 22 câu đúng số lượng theo dạng/cấp độ, số câu 1..n trong từng dạng + cấp độ', () => {
    expect(HSKK_PRACTICE).toHaveLength(22);
    const groups = new Map<string, number[]>();
    for (const it of HSKK_PRACTICE) {
      const g = `${it.part}:${it.level}`;
      groups.set(g, [...(groups.get(g) ?? []), it.question_number]);
      expect(it.key).toMatch(new RegExp(`^hskk-practice-${it.part.replace(/_/g, '-')}-\\d{2}$`));
    }
    expect(Object.fromEntries([...groups].map(([g, ns]) => [g, ns.length]))).toEqual({
      'repeat:hskk_beginner': 5,
      'repeat:hskk_intermediate': 5,
      'listen_answer:hskk_beginner': 6,
      'answer_question:hskk_beginner': 2,
      'answer_question:hskk_intermediate': 2,
      'describe_picture:hskk_intermediate': 2,
    });
    for (const [g, ns] of groups) expect(ns, g).toEqual(Array.from({ length: ns.length }, (_, i) => i + 1));
  });

  it('khoá duy nhất trên cả ba nguồn; chủ đề kebab-case', () => {
    const keys = ALL.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const it of ALL) expect(it.topic, it.key).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it('trường bắt buộc theo dạng: nghe (repeat/listen_answer), câu hỏi hiện (answer_question), tranh (describe_picture – chỉ Trung cấp)', () => {
    for (const it of ALL) {
      const hasListen = it.part === 'repeat' || it.part === 'listen_answer';
      expect(Boolean(it.listen_text && it.listen_pinyin), it.key).toBe(hasListen);
      expect(Boolean(it.question_text && it.question_pinyin), it.key).toBe(it.part === 'answer_question');
      expect(Boolean(it.picture), it.key).toBe(it.part === 'describe_picture');
      if (it.part === 'repeat') {
        expect(it.model_answer, it.key).toBe(it.listen_text);
        expect(it.model_answer_pinyin, it.key).toBe(it.listen_pinyin);
      }
      if (it.part === 'listen_answer') expect(it.level, it.key).toBe('hskk_beginner');
      if (it.part === 'describe_picture') expect(it.level, it.key).toBe('hskk_intermediate');
    }
  });

  it('chữ Hán giản thể + dấu câu tiếng Trung; không có chữ phồn thể ở bất kỳ trường nào', () => {
    for (const it of ALL) {
      for (const s of [it.listen_text, it.question_text, it.model_answer, it.picture?.description]) if (s !== undefined) expect(s, it.key).toMatch(ZH_ONLY);
      const all = JSON.stringify(it);
      for (const ch of TRADITIONAL) expect(all.includes(ch), `${it.key}: ${ch}`).toBe(false);
    }
  });

  it('độ dài: câu nghe Sơ cấp ≤ 12 chữ, Trung cấp 10–25 chữ; bài mẫu dài Sơ cấp 80–120, Trung cấp 150–200; trả lời nghe ≤ 30', () => {
    for (const it of ALL) {
      const beginner = it.level === 'hskk_beginner';
      if (it.listen_text) {
        const n = hanziCount(it.listen_text);
        if (beginner) expect(n, it.key).toBeLessThanOrEqual(12);
        else {
          expect(n, it.key).toBeGreaterThanOrEqual(10);
          expect(n, it.key).toBeLessThanOrEqual(25);
        }
      }
      const m = hanziCount(it.model_answer);
      if (it.part === 'answer_question' || it.part === 'describe_picture') {
        const [min, max] = beginner ? [80, 120] : [150, 200];
        expect(m, it.key).toBeGreaterThanOrEqual(min);
        expect(m, it.key).toBeLessThanOrEqual(max);
      }
      if (it.part === 'listen_answer') expect(m, it.key).toBeLessThanOrEqual(30);
    }
  });

  it('pinyin có dấu thanh (không số), số âm tiết khớp số chữ Hán', () => {
    for (const it of ALL) {
      const pairs: Array<[string | undefined, string | undefined]> = [
        [it.listen_text, it.listen_pinyin],
        [it.question_text, it.question_pinyin],
        [it.model_answer, it.model_answer_pinyin],
      ];
      for (const [zh, py] of pairs) {
        if (zh === undefined) continue;
        expect(py, it.key).toBeTruthy();
        expect(py, it.key).toMatch(TONE_MARK);
        expect(py, it.key).not.toMatch(/\d/);
        expect(syllableCount(py!), `${it.key}: ${py}`).toBe(hanziCount(zh));
      }
    }
  });

  it('giải thích: vi ≥ 40 ký tự, en ≥ 20; câu nhắc lại vi ≤ 200', () => {
    for (const it of ALL) {
      expect(vlen(it.explanation.vi), it.key).toBeGreaterThanOrEqual(40);
      expect(vlen(it.explanation.en), it.key).toBeGreaterThanOrEqual(20);
      if (it.part === 'repeat') expect(vlen(it.explanation.vi), it.key).toBeLessThanOrEqual(200);
    }
  });

  it('tranh: khoá có trong HSKK_IMAGES; đề và luyện tập dùng 4 tranh khác nhau; SVG 480×320 role="img" + alt vi/en', () => {
    const used = (items: HskkItemSource[]) => items.flatMap((i) => (i.picture ? [i.picture.image] : []));
    const inTests = TESTS.flatMap((t) => used(t.items));
    const inPractice = used(HSKK_PRACTICE);
    for (const k of [...inTests, ...inPractice]) expect(HSKK_IMAGES[k], k).toBeDefined();
    expect(new Set([...inTests, ...inPractice]).size).toBe(inTests.length + inPractice.length);
    expect([...inTests, ...inPractice].sort()).toEqual(Object.keys(HSKK_IMAGES).sort());
    for (const [k, img] of Object.entries(HSKK_IMAGES)) {
      expect(img.svg.startsWith('<svg'), k).toBe(true);
      expect(img.svg, k).toContain('role="img"');
      expect(img.svg, k).toContain('viewBox="0 0 480 320"');
      expect(img.svg, k).toMatch(/aria-label="[^"]+"/);
      expect(img.svg.endsWith('</svg>'), k).toBe(true);
      expect(img.alt.vi.length, k).toBeGreaterThan(10);
      expect(img.alt.en.length, k).toBeGreaterThan(10);
    }
  });

  it('ngân hàng luyện tập không trùng câu nào với hai đề đầy đủ', () => {
    const fullSentences = new Set(TESTS.flatMap((t) => t.items.flatMap((i) => [i.listen_text, i.question_text, i.model_answer].flatMap((s) => (s ? sentences(s) : [])))));
    for (const it of HSKK_PRACTICE)
      for (const s of [it.listen_text, it.question_text, it.model_answer].flatMap((x) => (x ? sentences(x) : []))) expect(fullSentences.has(s), `${it.key}: ${s}`).toBe(false);
  });
});
