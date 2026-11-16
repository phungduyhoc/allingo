import { z } from 'zod';
import { cursorQuerySchema, isoDateTimeSchema, localizedTextSchema, programCodeSchema, uuidSchema, type LocalizedText } from '../common.js';
import { answerInputSchema, type AnswerInput } from '../question/answer.js';
import { AUTO_GRADABLE_TYPES, questionContentSchema } from '../question/content.js';
import { grade } from '../question/grade.js';
import { toPublicContent } from '../question/public.js';

/**
 * Đợt 1 – Bài học từng bước (GET /lessons, GET /lessons/{id}, POST /lessons/{id}/steps/{n}/complete).
 *
 * Loại bước theo spec: `teach` (đọc nội dung markdown {vi,en}), `check` (một câu tự chấm – đáp án chỉ trả sau khi trả lời),
 * `drill`/`practice` (luyện câu trong ngân hàng – `question_keys`), `ai_grade` (bài viết/nói chấm AI – tự báo xong ở bản này).
 * Dữ liệu cũ (seed demo/CMS Sprint 0) dùng `text` → hiển thị là `teach`.
 */
export const LESSON_STEP_TYPES = ['teach', 'check', 'drill', 'practice', 'ai_grade'] as const;
export type LessonStepType = (typeof LESSON_STEP_TYPES)[number];
export const lessonStepTypeSchema = z.enum(LESSON_STEP_TYPES);

const LEGACY_STEP_TYPES: Readonly<Record<string, LessonStepType>> = { text: 'teach' };

export function normalizeLessonStepType(raw: string): LessonStepType {
  if ((LESSON_STEP_TYPES as readonly string[]).includes(raw)) return raw as LessonStepType;
  return LEGACY_STEP_TYPES[raw] ?? 'teach';
}

/** Nội dung bước `check`: một câu tự chấm (mcq/điền từ/ghép…) theo đúng schema câu hỏi – có answer_key + explanation */
export const lessonCheckContentSchema = z.object({
  question: questionContentSchema.refine((q) => AUTO_GRADABLE_TYPES.has(q.type), { message: 'check step needs an auto-gradable question' }),
});
export type LessonCheckContent = z.infer<typeof lessonCheckContentSchema>;

/**
 * Nội dung bước trả client: bước `check` bỏ đáp án/giải thích (toPublicContent); bài khoá → `{}`.
 * Nội dung `check` sai schema → `{}` (biên tập sửa ở CMS; server không lộ dữ liệu thô).
 */
export function publicLessonStepContent(stepType: LessonStepType, content: unknown, locked = false): Record<string, unknown> {
  if (locked) return {};
  if (stepType === 'check') {
    const parsed = lessonCheckContentSchema.safeParse(content);
    return parsed.success ? { question: toPublicContent(parsed.data.question) } : {};
  }
  return content && typeof content === 'object' && !Array.isArray(content) ? (content as Record<string, unknown>) : {};
}

export interface LessonCheckResult {
  correct: boolean;
  correct_answer: unknown;
  explanation: LocalizedText | null;
  /** Câu trả lời khác dạng câu hỏi (lỗi client) – server trả 400 thay vì chấm sai */
  mismatch: boolean;
}

/** Chấm bước `check` bằng `grade()` dùng chung với đề thi; null khi nội dung bước sai schema */
export function gradeLessonCheck(content: unknown, answer: AnswerInput): LessonCheckResult | null {
  const parsed = lessonCheckContentSchema.safeParse(content);
  if (!parsed.success) return null;
  const q = parsed.data.question;
  const g = grade(q, answer);
  return { correct: g.is_correct === true, correct_answer: g.correct_answer, explanation: q.explanation ?? null, mismatch: g.error === 'answer_type_mismatch' };
}

/**
 * % câu kiểm tra đúng ở lần trả lời đầu, cập nhật dần khi làm tuần tự: `prevScore` là % trên `prevChecks` câu trước đó.
 * Không có bước check nào → null.
 */
export function nextLessonScore(prevScore: number | null, prevChecks: number, correct: boolean): number {
  const prevCorrect = prevChecks > 0 && prevScore !== null ? Math.round((prevScore / 100) * prevChecks) : 0;
  return Math.round(((prevCorrect + (correct ? 1 : 0)) / (prevChecks + 1)) * 10000) / 100;
}

// ----------------------------------------------------------------------------- DTO
export const lessonListQuerySchema = cursorQuerySchema.extend({
  program: programCodeSchema.default('toeic'),
  kind: z.enum(['lesson', 'grammar', 'pronunciation', 'strategy']).optional(),
  skill: z.string().max(32).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const lessonProgressSchema = z.object({
  status: z.enum(['in_progress', 'completed']),
  current_step: z.number().int(),
  completed_at: isoDateTimeSchema.nullable(),
  score: z.number().nullable(),
});
export type LessonProgress = z.infer<typeof lessonProgressSchema>;

export const lessonSummarySchema = z.object({
  id: uuidSchema,
  program: z.string(),
  kind: z.string(),
  title: localizedTextSchema,
  summary: localizedTextSchema.nullable(),
  skill: z.string().nullable(),
  level: z.string().nullable(),
  est_minutes: z.number().int().nullable(),
  is_free: z.boolean(),
  locked: z.boolean(),
  progress: lessonProgressSchema.nullable(),
  step_count: z.number().int(),
});
export type LessonSummary = z.infer<typeof lessonSummarySchema>;

export const lessonStepSchema = z.object({
  step_no: z.number().int(),
  step_type: lessonStepTypeSchema,
  content: z.record(z.string(), z.unknown()),
  done: z.boolean(),
});
export type LessonStep = z.infer<typeof lessonStepSchema>;

export const lessonDetailSchema = lessonSummarySchema.extend({
  steps: z.array(lessonStepSchema),
  thread_id: uuidSchema.nullable(),
  related: z.object({ grammar_topic_id: uuidSchema.nullable(), practice_refs: z.array(z.record(z.string(), z.unknown())) }),
});
export type LessonDetail = z.infer<typeof lessonDetailSchema>;

export const lessonStepCompleteSchema = z.object({ answer: answerInputSchema.optional() }).default({});
export type LessonStepCompleteInput = z.infer<typeof lessonStepCompleteSchema>;

export const lessonStepResultSchema = z.object({
  lesson_id: uuidSchema,
  step_no: z.number().int(),
  done: z.boolean(),
  result: z.object({ correct: z.boolean(), correct_answer: z.unknown(), explanation: localizedTextSchema.nullable() }).nullable(),
  progress: lessonProgressSchema,
  next_step: z.number().int().nullable(),
  lesson_completed: z.boolean(),
  xp_earned: z.number().int(),
});
export type LessonStepResult = z.infer<typeof lessonStepResultSchema>;
