import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HSK3_FULL_01, JLPT_N3_FULL_01, hasRuby, parseRuby, rubyToPlain, type CjkGroup } from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
/** Ảnh chụp văn bản thường của lời thoại 聴解 TRƯỚC khi thêm furigana (D8 – G2): khoá cache TTS / thân passage không đổi */
const PLAIN_BEFORE = JSON.parse(
  fs.readFileSync(path.join(here, 'fixtures/jlpt-n3-01-listening-plain.json'), 'utf8'),
) as Record<string, string[]>;

const HAN_RE = /[\p{Script=Han}々]/u;
const KANA_RE = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;

const audioGroups = (groups: readonly CjkGroup[]) =>
  groups.filter((g) => g.section_code === 'listening' && g.passage?.kind === 'audio_script');
const segmentsOf = (g: CjkGroup) => (g.passage?.kind === 'audio_script' ? g.passage.segments : []);

describe('D8 – furigana trong lời thoại 聴解 JLPT N3', () => {
  const groups = audioGroups(JLPT_N3_FULL_01.groups);

  it('bản thường (rubyToPlain) của từng lời thoại giữ nguyên như trước D8', () => {
    expect(groups.map((g) => g.group_key)).toEqual(Object.keys(PLAIN_BEFORE));
    for (const g of groups)
      expect(
        segmentsOf(g).map((s) => rubyToPlain(s.text)),
        g.group_key,
      ).toEqual(PLAIN_BEFORE[g.group_key]);
  });

  it('mọi từ có chữ Hán đều có chú âm: không còn chữ Hán ngoài nhóm {漢字|かな}; cách đọc chỉ gồm kana; gốc có chữ Hán', () => {
    let rubyGroups = 0;
    for (const g of groups)
      for (const s of segmentsOf(g))
        for (const part of parseRuby(s.text)) {
          if ('base' in part) {
            rubyGroups++;
            expect(HAN_RE.test(part.base), `${g.group_key}: ${part.base}`).toBe(true);
            expect(part.ruby, `${g.group_key}: ${part.base}`).toMatch(KANA_RE);
          } else {
            expect(HAN_RE.test(part.text), `${g.group_key}: "${part.text}" còn chữ Hán chưa chú âm`).toBe(false);
          }
        }
    expect(rubyGroups).toBeGreaterThan(500);
  });

  it('một số cách đọc theo ngữ cảnh (熟字訓, số đếm)', () => {
    const all = groups.flatMap((g) => segmentsOf(g).map((s) => s.text)).join('\n');
    for (const r of [
      '{今日|きょう}',
      '{二人|ふたり}',
      '{一人|ひとり}',
      '{大丈夫|だいじょうぶ}',
      '{6時|ろくじ}',
      '{十分|じゅっぷん}',
      '{何|なん}と',
      '{昨日|きのう}',
    ])
      expect(all, r).toContain(r);
  });

  it('câu hỏi và lựa chọn của phần nghe giữ văn bản thường (nội dung câu không đổi)', () => {
    for (const g of groups)
      for (const q of g.questions) {
        const c = q.content as { stem?: string; options?: Array<{ text: string }> };
        expect(hasRuby(c.stem), q.key).toBe(false);
        for (const o of c.options ?? []) expect(hasRuby(o.text), q.key).toBe(false);
      }
  });

  it('HSK 3: lời thoại chưa có pinyin ở giai đoạn này', () => {
    for (const g of audioGroups(HSK3_FULL_01.groups))
      for (const s of segmentsOf(g)) expect(hasRuby(s.text), g.group_key).toBe(false);
  });
});
