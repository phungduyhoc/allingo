import { z } from 'zod';
import { speakingTaskOf } from './speech.js';
import { toeicSwItemSchema, type ToeicSwStep } from './toeic-sw.js';

/**
 * Đợt 2 – đề IELTS đầy đủ 4 kỹ năng trong một lượt Exam Mode: Listening → Reading chạy đồng hồ theo kỹ năng của C3
 * (`exam_format`, `ielts_format`), sau đó Writing → Speaking chạy theo BƯỚC của C7 (`sw_format.kind = ielts_ws`):
 * - Writing: MỘT bước 60 phút cho Task 1 + Task 2 (người học tự chia thời gian như thi thật – khuyến nghị 20′/40′);
 * - Speaking: Part 1, Part 2 (1′ chuẩn bị + 2′ nói), Part 3 – mỗi Part một ghi âm (A283), được dừng sớm.
 * Bước đầu chỉ bắt đầu khi người học kết thúc Reading (sự kiện step_start) hoặc hết giờ Reading; từ đó Listening/Reading khoá.
 * Chấm: L/R tự chấm khi nộp; mỗi Task/Part là một bài chấm AI (grade_writing_ielts / grade_speaking_ielts, credit theo bài) →
 * band Writing / Speaking / overall (@allingo/scoring – ƯỚC TÍNH). Dùng chung server (apps/api test-engine) và web (giao diện + mock).
 */

export const IELTS_WS_SECTIONS = ['writing_task1', 'writing_task2', 'speaking_part1', 'speaking_part2', 'speaking_part3'] as const;
export type IeltsWsSection = (typeof IELTS_WS_SECTIONS)[number];
export const isIeltsWsSection = (code: string): code is IeltsWsSection => (IELTS_WS_SECTIONS as readonly string[]).includes(code);

/** Writing: một bước cho cả hai Task (60 phút) */
export const IELTS_WS_WRITING_SEC = 3600;
/** Dung sai sau hạn bước (tải ghi âm Speaking lên / lưu bài Writing lần cuối) */
export const IELTS_WS_GRACE_SEC = 45;

export interface IeltsWsPlanItem {
  question_id: string;
  section_code: string;
  content: { type: string; task_type?: string; prep_seconds?: number; response_seconds?: number };
}

/**
 * Kế hoạch bước Writing → Speaking của đề IELTS (null khi đề không có câu Writing/Speaking). Writing gộp mọi Task (thứ tự trong đề)
 * thành bước `w`; Speaking mỗi câu (Part) một bước `s<part>` (trùng Part → `s<part>_<n>`). Thời gian chuẩn bị/nói theo nội dung câu,
 * thiếu → theo SPEAKING_TASKS (Part 1: 0 + 120 s, Part 2: 60 + 120 s, Part 3: 0 + 180 s).
 */
export function ieltsWsPlan(items: readonly IeltsWsPlanItem[]): ToeicSwStep[] | null {
  const ws = items.filter((i) => isIeltsWsSection(i.section_code));
  if (!ws.length) return null;
  const steps: ToeicSwStep[] = [];
  const writing = ws.filter((i) => i.section_code.startsWith('writing_'));
  if (writing.length) {
    steps.push({
      key: 'w',
      skill: 'writing',
      section_code: writing[0]!.section_code,
      question_ids: writing.map((i) => i.question_id),
      numbers: writing.map((i) => (i.section_code === 'writing_task1' ? 1 : 2)),
      read_sec: 0,
      listen_sec: 0,
      prep_sec: 0,
      response_sec: IELTS_WS_WRITING_SEC,
    });
  }
  const seen = new Map<number, number>();
  for (const it of ws.filter((i) => i.section_code.startsWith('speaking_'))) {
    const part = Number(it.section_code.slice(-1));
    const n = (seen.get(part) ?? 0) + 1;
    seen.set(part, n);
    const def = speakingTaskOf(it.content.task_type ?? `ielts_part${part}`);
    const prep = it.content.prep_seconds && it.content.prep_seconds > 0 ? it.content.prep_seconds : (def?.prep_sec ?? 0);
    steps.push({
      key: n === 1 ? `s${part}` : `s${part}_${n}`,
      skill: 'speaking',
      section_code: it.section_code,
      question_ids: [it.question_id],
      numbers: [part],
      read_sec: 0,
      listen_sec: 0,
      prep_sec: prep,
      response_sec: it.content.response_seconds ?? def?.response_sec ?? 120,
    });
  }
  return steps;
}

export const ieltsSpeakingCriteriaSchema = z.object({
  fluency_coherence: z.number(),
  lexical_resource: z.number(),
  grammatical_range_accuracy: z.number(),
  pronunciation: z.number(),
});

const bandOrNull = z.number().nullable();

/** AttemptResult.ielts_ws – band 4 kỹ năng (ƯỚC TÍNH Allingo); items = Task/Part Writing/Speaking (score = band của bài) */
export const ieltsWsResultSchema = z.object({
  /** grading: còn Task/Part đang chấm (attempt `submitted`); graded: đã hợp nhất (attempt `graded`) */
  status: z.enum(['grading', 'graded']),
  items: z.array(toeicSwItemSchema),
  writing: z.object({ band: bandOrNull, task1: bandOrNull, task2: bandOrNull }),
  speaking: z.object({ band: bandOrNull, criteria: ieltsSpeakingCriteriaSchema.nullable() }),
  bands: z.object({ listening: bandOrNull, reading: bandOrNull, writing: bandOrNull, speaking: bandOrNull }),
  overall: bandOrNull,
  estimated: z.literal(true),
  graded_count: z.number().int(),
  total: z.number().int(),
  /** Đợt 1 (S190) áp dụng: số lần đã chấm lại Task/Part lỗi kỹ thuật */
  regrades: z.number().int().min(0).optional(),
});
export type IeltsWsResult = z.infer<typeof ieltsWsResultSchema>;
