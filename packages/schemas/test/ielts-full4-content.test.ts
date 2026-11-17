import { describe, expect, it } from 'vitest';
import {
  IELTS_CBT,
  IELTS_FULL4_TESTS,
  IELTS_LISTENING_01,
  markCount,
  questionContentSchema,
  toPublicContent,
  validateTestSetStructure,
  writingTaskOf,
  speakingTaskOf,
  type SectionSpec,
} from '../src/index.js';

/** Đợt 2 – đề IELTS 4 kỹ năng: L/R dùng lại câu đề C3, W/S hợp lệ, đủ khung đề full, không lộ mô tả ảnh cho người học */

const SPECS: SectionSpec[] = [
  ...IELTS_CBT.listening_sections.map((code, i) => ({ code, skill: 'listening', question_count: 10, sort_order: i + 1 })),
  { code: 'reading_p1', skill: 'reading', question_count: 13, sort_order: 5 },
  { code: 'reading_p2', skill: 'reading', question_count: 13, sort_order: 6 },
  { code: 'reading_p3', skill: 'reading', question_count: 14, sort_order: 7 },
  { code: 'writing_task1', skill: 'writing', question_count: 1, sort_order: 8 },
  { code: 'writing_task2', skill: 'writing', question_count: 1, sort_order: 9 },
  { code: 'speaking_part1', skill: 'speaking', question_count: 1, sort_order: 10 },
  { code: 'speaking_part2', skill: 'speaking', question_count: 1, sort_order: 11 },
  { code: 'speaking_part3', skill: 'speaking', question_count: 1, sort_order: 12 },
];

describe.each(IELTS_FULL4_TESTS.map((t) => [t.code, t] as const))('%s', (_code, test) => {
  const lr = [test.listening, test.reading].flatMap((t) => t.sections.flatMap((s) => s.questions.map((q) => ({ key: q.key, section: s.section_code, group: s.group_key, content: questionContentSchema.parse(q.content) }))));
  const ws = test.ws_items.map((i) => ({ key: i.key, section: i.section, group: null, content: questionContentSchema.parse(i.content) }));

  it('đủ khung đề full 4 kỹ năng (L 40 + R 40 theo mục, Writing Task 1 + 2, Speaking Part 1–3), khoá câu không trùng', () => {
    const items = [...lr, ...ws];
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
    const report = validateTestSetStructure('full', SPECS, items.map((i, n) => ({ question_ref: i.key, section_code: i.section, sort_order: n + 1, group_key: i.group, marks: markCount(i.content) })), { marking: 'per_item' });
    expect(report.issues).toEqual([]);
    expect(test.listening.code).toBe(IELTS_LISTENING_01.code);
    expect(ws.map((i) => i.section)).toEqual(['writing_task1', 'writing_task2', 'speaking_part1', 'speaking_part2', 'speaking_part3']);
  });

  it('câu W/S là nhiệm vụ IELTS đúng phần thi; Task 1 có ảnh biểu đồ + mô tả cho AI (không trả người học)', () => {
    for (const i of ws) {
      const c = i.content;
      if (c.type === 'essay') expect(writingTaskOf(c.task_type)?.section_code, i.key).toBe(i.section);
      else if (c.type === 'speaking') expect(speakingTaskOf(c.task_type)?.section_code, i.key).toBe(i.section);
      else throw new Error(`dạng câu lạ ${c.type}`);
    }
    const t1 = ws[0]!.content;
    expect(t1.type === 'essay' && t1.image_asset_id).toBe(test.images[0]!.placeholder_id);
    expect(JSON.stringify(toPublicContent(t1))).not.toContain('image_description');
  });

  it('hạn chung đủ cho L + R + W + S', () => {
    expect(test.duration_sec).toBeGreaterThanOrEqual(test.listening.duration_sec + test.reading.duration_sec + 3600 + 8 * 60);
  });
});
