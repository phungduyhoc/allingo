import { describe, expect, it } from 'vitest';
import { CJK_FULL_TESTS, IELTS_FULL4_TESTS, IELTS_FULL_TESTS, TOEIC_SW_FULL_SETS } from '@allingo/schemas';
import { DEMO_PART2, DEMO_PART5 } from '../seed/demo/content.js';
import { ieltsDemoItems } from '../seed/demo/ielts-types-demo.seed.js';
import { hskWritingDemoItems, writingDemoItems } from '../seed/demo/writing-demo.seed.js';
import { jlptSpeakingDemoItems, speakingDemoItems } from '../seed/demo/speaking-demo.seed.js';

/**
 * D7 – mọi câu trong seed demo có giải thích của tác giả (content.explanation vi + en): người học thấy ở phản hồi luyện tập, Review
 * (ReviewItem.author_explanation) và trang kết quả bài viết/nói (Submission.author_explanation). Đề TOEIC L&R đầy đủ 01 đã có kiểm
 * riêng (toeic-reading-01 / toeic-listening-01.test.ts); thẻ Speaking ngẫu hứng dùng khung trả lời (impromptu.framework) thay cho
 * hướng dẫn. Giải thích JLPT/HSK chờ người duyệt bản ngữ (A360, A407).
 */

type Content = { type: string; explanation?: Record<string, string> };
interface Entry {
  key: string;
  content: Content;
}

const DUMMY = '00000000-0000-4000-8000-000000000001';
const PRODUCTIVE = new Set(['essay', 'speaking']);

const objective: Array<[string, Entry[]]> = [
  ['TOEIC demo Part 5 / Part 2', [...DEMO_PART5, ...DEMO_PART2]],
  ['IELTS bộ dạng câu (demo)', ieltsDemoItems({ map: DUMMY, diagram: DUMMY })],
  ['IELTS Reading/Listening đầy đủ', IELTS_FULL_TESTS.flatMap((t) => t.sections.flatMap((s) => s.questions))],
  ['JLPT N3 / HSK 3 đầy đủ', CJK_FULL_TESTS.flatMap((t) => t.groups.flatMap((g) => g.questions))],
];

const productive: Array<[string, Entry[]]> = [
  ['TOEIC Speaking & Writing đầy đủ', TOEIC_SW_FULL_SETS.flatMap((s) => s.items)],
  ['IELTS Writing/Speaking đề đầy đủ', IELTS_FULL4_TESTS.flatMap((t) => t.ws_items)],
  [
    'Đề viết demo (IELTS/TOEIC/HSK)',
    [...writingDemoItems({ chart: DUMMY, plant: DUMMY, delivery: DUMMY }), ...hskWritingDemoItems()],
  ],
  ['Đề nói demo (IELTS/TOEIC)', speakingDemoItems({ plant: DUMMY })],
  // D8 – luyện nói JLPT N3 (12 bài, ngân hàng luyện của phần thi `speaking` chỉ luyện tập)
  ['Luyện nói JLPT N3 (demo)', jlptSpeakingDemoItems()],
];

const len = (s: string | undefined) => (s ?? '').trim().length;

describe('D7 – giải thích của tác giả cho mọi câu seed', () => {
  it.each(objective)('%s: câu khách quan có giải thích vi ≥ 40 ký tự và en ≥ 20 ký tự', (_name, items) => {
    expect(items.length).toBeGreaterThan(0);
    const missing = items
      .filter((q) => !PRODUCTIVE.has(q.content.type))
      .filter((q) => len(q.content.explanation?.vi) < 40 || len(q.content.explanation?.en) < 20)
      .map((q) => q.key);
    expect(missing).toEqual([]);
  });

  it.each(productive)('%s: đề nói/viết có hướng dẫn làm bài (vi ≥ 200, en ≥ 120 ký tự)', (_name, items) => {
    expect(items.length).toBeGreaterThan(0);
    const missing = items
      .filter((q) => len(q.content.explanation?.vi) < 200 || len(q.content.explanation?.en) < 120)
      .map((q) => q.key);
    expect(missing).toEqual([]);
  });

  it('số câu khớp đợt rà soát D7 (TOEIC demo Part 5/Part 2 16, JLPT N3 102, HSK 3 80)', () => {
    expect(DEMO_PART5.length + DEMO_PART2.length).toBe(16);
    const cjk = Object.fromEntries(
      CJK_FULL_TESTS.map((t) => [t.program, t.groups.reduce((n, g) => n + g.questions.length, 0)]),
    );
    expect(cjk).toEqual({ jlpt: 102, hsk: 80 });
  });

  it('D8: luyện nói JLPT – 12 bài có bài mẫu (answer_key.model_answer), bài kể lại có đoạn nghe + audio khi đã seed media', () => {
    const items = jlptSpeakingDemoItems(new Map([['jlpt:jlpt-n3-speak-retell-01:audio', DUMMY]]));
    expect(items).toHaveLength(12);
    for (const it of items) {
      const c = it.content as Extract<typeof it.content, { type: 'speaking' }>;
      expect(c.type).toBe('speaking');
      expect(it.section).toBe('speaking');
      expect(len(c.answer_key.model_answer), it.key).toBeGreaterThan(20);
      expect(c.task_type.startsWith('jlpt_'), it.key).toBe(true);
    }
    const retell = items.filter((i) => (i.content as { task_type: string }).task_type === 'jlpt_retell');
    expect(retell.map((r) => !!(r.content as { listen_text?: string }).listen_text)).toEqual([true, true]);
    expect(retell.map((r) => (r.content as { media?: { audio_asset_id?: string } }).media?.audio_asset_id ?? null)).toEqual([DUMMY, null]);
  });
});
