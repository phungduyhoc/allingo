import { z } from 'zod';
import { isoDateTimeSchema, localizedTextSchema, programCodeSchema, uuidSchema, type ProgramCode } from '../common.js';
import { pronunciationScoreSchema, speakingTaskSchema } from './speech.js';

/**
 * C4 – Writing: cấu hình nhiệm vụ, tiện ích văn bản (đếm từ, định vị lỗi) và DTO của Submission/GradingResult/phrasing-fix.
 * Dùng chung API (chấm, lưu) và web (trình soạn đếm từ cùng quy tắc với server). Bám docs/spec/allingo-openapi.yaml
 * (SubmissionCreate, Submission, GradingResult, ErrorSpan, WritingTask – v1.1) và prompt grade_writing_* / upgrade_phrasing.
 */

// ----------------------------------------------------------------------------- Nhiệm vụ Writing
export const WRITING_TASK_TYPES = [
  'ielts_task1_academic',
  'ielts_task1_general',
  'ielts_task2',
  'toeic_w_q1_5',
  'toeic_w_q6_7',
  'toeic_w_q8',
  'hsk_w_sentence',
  'hsk_w_essay',
] as const;
export type WritingTaskType = (typeof WRITING_TASK_TYPES)[number];
export const writingTaskTypeSchema = z.enum(WRITING_TASK_TYPES);

/** Bí danh task_type cũ trong nội dung (fixture S1: `ielts_task1` = Academic) */
const TASK_TYPE_ALIASES: Record<string, WritingTaskType> = { ielts_task1: 'ielts_task1_academic' };

export interface WritingTaskDef {
  type: WritingTaskType;
  program: ProgramCode;
  /** Phần thi trong catalog (registry chương trình) */
  section_code: string;
  /** Tác vụ AI chấm (ai.prompt_templates.code) */
  ai_task: 'grade_writing_ielts' | 'grade_writing_toeic' | 'grade_writing_hsk';
  /** Biến `task_type` (IELTS/HSK) hoặc `question_type` (TOEIC) của prompt */
  prompt_type:
    | 'task1_academic'
    | 'task1_general'
    | 'task2'
    | 'q1_5_picture'
    | 'q6_7_email'
    | 'q8_essay'
    | 'sentence'
    | 'short_essay';
  /** Đợt 4: đơn vị độ dài – `chars` (HSK: số chữ Hán) thay cho từ; min/max/accept_min_words tính theo đơn vị này */
  length_unit?: 'words' | 'chars';
  /** Đợt 4: cấp đề của nhiệm vụ (HSK 4 / 5) – phần thi theo cấp */
  level?: string;
  /** Mã rubric lưu ở learn.grading_results.rubric_code */
  rubric_code: string;
  /** Số từ tối thiểu theo đề thi (gợi ý + cờ too_short); nội dung có thể ghi đè bằng word_limit.min */
  min_words: number;
  /** Giới hạn từ trên (TOEIC Q1–5 một câu); null = không giới hạn */
  max_words: number | null;
  /** Thời gian khuyến nghị (giây) khi nội dung không đặt time_limit_sec */
  time_sec: number;
  /** Thang điểm: band IELTS 0–9 bước 0,5; points = điểm thô TOEIC 0–max_score */
  scale: 'band' | 'points';
  max_score: number;
  /** Số từ tối thiểu để NHẬN chấm (dưới mức → 400 text_too_short, không tiêu credit/quota) */
  accept_min_words: number;
  /** Credit cho một lần chấm; null = theo ai.model_routes.credits_cost của tác vụ. TOEIC: 40 credit cho cả bài 8 câu chia đều (prompt) */
  credits: number | null;
}

export const WRITING_TASKS: Readonly<Record<WritingTaskType, WritingTaskDef>> = {
  ielts_task1_academic: {
    type: 'ielts_task1_academic',
    program: 'ielts',
    section_code: 'writing_task1',
    ai_task: 'grade_writing_ielts',
    prompt_type: 'task1_academic',
    rubric_code: 'ielts_writing_t1_academic',
    min_words: 150,
    max_words: null,
    time_sec: 1200,
    scale: 'band',
    max_score: 9,
    accept_min_words: 20,
    credits: null,
  },
  ielts_task1_general: {
    type: 'ielts_task1_general',
    program: 'ielts',
    section_code: 'writing_task1',
    ai_task: 'grade_writing_ielts',
    prompt_type: 'task1_general',
    rubric_code: 'ielts_writing_t1_general',
    min_words: 150,
    max_words: null,
    time_sec: 1200,
    scale: 'band',
    max_score: 9,
    accept_min_words: 20,
    credits: null,
  },
  ielts_task2: {
    type: 'ielts_task2',
    program: 'ielts',
    section_code: 'writing_task2',
    ai_task: 'grade_writing_ielts',
    prompt_type: 'task2',
    rubric_code: 'ielts_writing_t2',
    min_words: 250,
    max_words: null,
    time_sec: 2400,
    scale: 'band',
    max_score: 9,
    accept_min_words: 20,
    credits: null,
  },
  toeic_w_q1_5: {
    type: 'toeic_w_q1_5',
    program: 'toeic',
    section_code: 'writing_q1_5',
    ai_task: 'grade_writing_toeic',
    prompt_type: 'q1_5_picture',
    rubric_code: 'toeic_writing_q1_5',
    min_words: 0,
    max_words: 60,
    time_sec: 96,
    scale: 'points',
    max_score: 3,
    accept_min_words: 3,
    credits: 5,
  },
  toeic_w_q6_7: {
    type: 'toeic_w_q6_7',
    program: 'toeic',
    section_code: 'writing_q6_7',
    ai_task: 'grade_writing_toeic',
    prompt_type: 'q6_7_email',
    rubric_code: 'toeic_writing_q6_7',
    min_words: 0,
    max_words: null,
    time_sec: 600,
    scale: 'points',
    max_score: 4,
    accept_min_words: 10,
    credits: 5,
  },
  toeic_w_q8: {
    type: 'toeic_w_q8',
    program: 'toeic',
    section_code: 'writing_q8',
    ai_task: 'grade_writing_toeic',
    prompt_type: 'q8_essay',
    rubric_code: 'toeic_writing_q8',
    min_words: 300,
    max_words: null,
    time_sec: 1800,
    scale: 'points',
    max_score: 5,
    accept_min_words: 20,
    credits: 5,
  },
  // Đợt 4 – HSK (chữ Hán): HSK 4 用词造句 một câu 0–3; HSK 5 短文 ~80 chữ 0–5 (ước tính – A363)
  hsk_w_sentence: {
    type: 'hsk_w_sentence',
    program: 'hsk',
    section_code: 'writing',
    ai_task: 'grade_writing_hsk',
    prompt_type: 'sentence',
    rubric_code: 'hsk_writing_sentence',
    min_words: 0,
    max_words: 40,
    time_sec: 120,
    scale: 'points',
    max_score: 3,
    accept_min_words: 4,
    credits: 5,
    length_unit: 'chars',
    level: '4',
  },
  hsk_w_essay: {
    type: 'hsk_w_essay',
    program: 'hsk',
    section_code: 'writing',
    ai_task: 'grade_writing_hsk',
    prompt_type: 'short_essay',
    rubric_code: 'hsk_writing_essay',
    min_words: 80,
    max_words: null,
    time_sec: 900,
    scale: 'points',
    max_score: 5,
    accept_min_words: 10,
    credits: 5,
    length_unit: 'chars',
    level: '5',
  },
};

/** Cấu hình nhiệm vụ từ task_type của nội dung essay (chấp nhận bí danh cũ); mã lạ → null */
export function writingTaskOf(taskType: string | null | undefined): WritingTaskDef | null {
  if (!taskType) return null;
  const code = (TASK_TYPE_ALIASES[taskType] ?? taskType) as WritingTaskType;
  return WRITING_TASKS[code] ?? null;
}

/** Nhiệm vụ Writing của một chương trình (thứ tự hiển thị) */
export function writingTasksOf(program: string): WritingTaskDef[] {
  return WRITING_TASK_TYPES.map((t) => WRITING_TASKS[t]).filter((d) => d.program === program);
}

/** Giới hạn độ dài bài nộp (ký tự) – trùng essayAnswerSchema */
export const WRITING_TEXT_MAX = 20_000;

// ----------------------------------------------------------------------------- Văn bản
const CJK_CHAR = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}]';
const NON_CJK = `(?:(?!${CJK_CHAR})[\\p{L}\\p{N}])`;
const WORD_RE = new RegExp(`${CJK_CHAR}|${NON_CJK}+(?:['’\\-.]${NON_CJK}+)*`, 'gu');

/**
 * Đếm từ kiểu giám khảo (web và server dùng CHUNG – prompt yêu cầu model không tự đếm): chuỗi chữ/số liền nhau là một từ;
 * nối bằng nháy (don't), gạch nối (well-known) hoặc dấu chấm giữa số (3.5) vẫn là MỘT từ; số (2010, 45%) tính là từ.
 * Đợt 4: mỗi chữ Hán / kana là MỘT đơn vị (HSK đếm theo chữ – "80字"; trước đây cả cụm chữ Hán liền nhau thành một từ).
 */
export function countEssayWords(text: string | null | undefined): number {
  if (!text) return 0;
  return text.normalize('NFKC').match(WORD_RE)?.length ?? 0;
}

const foldChar = (ch: string): string => {
  if (/[‘’ʼ′`]/.test(ch)) return "'";
  if (/[“”″]/.test(ch)) return '"';
  if (/[‐-―]/.test(ch)) return '-';
  return ch.toLowerCase();
};

/** Chuẩn hoá để so khớp lỏng: gộp khoảng trắng, nháy cong → thẳng, chữ thường; trả kèm bản đồ chỉ số về chuỗi gốc */
function folded(text: string): { s: string; map: number[] } {
  let s = '';
  const map: number[] = [];
  let prevSpace = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      if (prevSpace || s.length === 0) continue;
      prevSpace = true;
      s += ' ';
      map.push(i);
      continue;
    }
    prevSpace = false;
    s += foldChar(ch);
    map.push(i);
  }
  return { s: s.trimEnd(), map };
}

/**
 * Vị trí ký tự [start, end) của lỗi trong bài gốc từ (quote, occurrence) – scoring_rules.error_offsets: khớp chính xác trước,
 * sau đó khớp lỏng (khoảng trắng/nháy/hoa thường); `occurrence` > số lần xuất hiện → lần cuối; không thấy → null (giữ lỗi,
 * không tô sáng).
 */
export function locateQuote(text: string, quote: string, occurrence = 1): [number, number] | null {
  const q = quote.trim();
  if (!q || !text) return null;
  const nth = Math.max(1, Math.floor(occurrence) || 1);
  const exact: number[] = [];
  for (let from = 0; ;) {
    const i = text.indexOf(q, from);
    if (i < 0) break;
    exact.push(i);
    from = i + 1;
  }
  if (exact.length) {
    const i = exact[Math.min(nth, exact.length) - 1]!;
    return [i, i + q.length];
  }
  const t = folded(text);
  const fq = folded(q).s;
  if (!fq) return null;
  const hits: number[] = [];
  for (let from = 0; ;) {
    const i = t.s.indexOf(fq, from);
    if (i < 0) break;
    hits.push(i);
    from = i + 1;
  }
  if (!hits.length) return null;
  const i = hits[Math.min(nth, hits.length) - 1]!;
  const start = t.map[i]!;
  const end = t.map[i + fq.length - 1]! + 1;
  return [start, end];
}

/** Câu chứa đoạn [start, end) (ranh giới . ! ? hoặc xuống dòng), cắt tối đa `max` ký tự – biến original_sentence của upgrade_phrasing */
export function sentenceAround(text: string, span: readonly [number, number], max = 400): string {
  const [s, e] = span;
  let a = s;
  while (a > 0 && !/[.!?\n]/.test(text[a - 1]!)) a--;
  let b = e;
  while (b < text.length && !/[.!?\n]/.test(text[b]!)) b++;
  if (b < text.length && /[.!?]/.test(text[b]!)) b++;
  const out = text.slice(a, b).trim();
  if (out.length <= max) return out;
  const mid = Math.floor((s + e) / 2) - a;
  const from = Math.max(0, Math.min(out.length - max, mid - Math.floor(max / 2)));
  return out.slice(from, from + max).trim();
}

// ----------------------------------------------------------------------------- DTO
/** Ảnh đề (URL ký, hết hạn theo URL – CLAUDE.md §9 áp cho ảnh người học; ảnh đề là media catalog) */
export const writingImageSchema = z.object({ url: z.string(), expires_at: isoDateTimeSchema.nullable() });

/** Đề Writing cho người học (không chứa answer_key/model_answer/image_description) – GET /programs/{program}/writing-tasks */
export const writingTaskSchema = z.object({
  question_id: uuidSchema,
  question_version_id: uuidSchema,
  program: programCodeSchema,
  section_code: z.string(),
  task_type: writingTaskTypeSchema,
  stem: z.string(),
  image: writingImageSchema.nullable(),
  keywords: z.array(z.string()),
  request_text: z.string().nullable(),
  bullets: z.array(z.string()),
  word_limit: z.object({ min: z.number().int(), max: z.number().int().nullable() }),
  time_limit_sec: z.number().int(),
  scale: z.enum(['band', 'points']),
  max_score: z.number(),
  topic_code: z.string().nullable(),
  difficulty: z.string().nullable(),
  /** Lần nộp gần nhất của người học cho đề này (mọi phiên bản) */
  my_last: z
    .object({
      submission_id: uuidSchema,
      status: z.string(),
      overall_score: z.number().nullable(),
      created_at: isoDateTimeSchema,
    })
    .nullable(),
});
export type WritingTask = z.infer<typeof writingTaskSchema>;

export const writingTasksQuerySchema = z.object({
  task_type: writingTaskTypeSchema.optional(),
  cursor: z.string().max(512).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type WritingTasksQuery = z.infer<typeof writingTasksQuerySchema>;

export const SUBMISSION_KINDS = [
  'writing',
  'speaking',
  'impromptu',
  'shadowing_sentence',
  'pronunciation',
  'grammar_sentence',
  'handwriting',
] as const;
export const SUBMISSION_STATUSES = ['queued', 'processing', 'graded', 'failed', 'cancelled'] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

/**
 * Đợt 1 – "Dàn ý của tôi" (S176): luận điểm, các ý chính, kết luận người học viết trước khi viết bài. Lưu ở
 * learn.submissions.outline; prompt chấm nhận trong <user_input> riêng để AI nhận xét bài có bám dàn ý không (không chấm dàn ý).
 */
export const writingOutlineDataSchema = z
  .object({
    thesis: z.string().trim().max(300).optional(),
    main_points: z.array(z.string().trim().min(1).max(300)).max(6).default([]),
    conclusion: z.string().trim().max(300).optional(),
  })
  .strict();
export const writingOutlineSchema = writingOutlineDataSchema.refine(
  (o) => !!o.thesis || o.main_points.length > 0 || !!o.conclusion,
  { message: 'outline is empty' },
);
export type WritingOutline = z.infer<typeof writingOutlineDataSchema>;

/** Dàn ý rỗng (mọi ô trống) → undefined: web gửi được biểu mẫu chưa điền mà không bị 400 */
export function compactOutline(
  o: { thesis?: string | null; main_points?: string[] | null; conclusion?: string | null } | null | undefined,
): WritingOutline | undefined {
  if (!o) return undefined;
  const thesis = o.thesis?.trim() || undefined;
  const conclusion = o.conclusion?.trim() || undefined;
  const main_points = (o.main_points ?? []).map((p) => p.trim()).filter(Boolean);
  return thesis || conclusion || main_points.length
    ? { ...(thesis ? { thesis } : {}), main_points, ...(conclusion ? { conclusion } : {}) }
    : undefined;
}

/**
 * POST /submissions (SubmissionCreate). C4 chỉ nhận `kind = writing` + `prompt_ref_type = question` (prompt_ref_id =
 * question_version_id – nội dung có phiên bản, CLAUDE.md §5.9); dạng khác → 400 cho tới C5/C6. Đợt 1: `outline` (Writing) lưu
 * vào learn.submissions.outline; `time_spent_sec` (v1.1) → learn.submissions.duration_ms.
 */
export const submissionCreateSchema = z
  .object({
    program: programCodeSchema,
    kind: z.enum(SUBMISSION_KINDS),
    prompt_ref_type: z.enum(['question', 'video_sentence', 'exercise', 'impromptu_prompt', 'lesson_step']),
    prompt_ref_id: uuidSchema.optional(),
    attempt_id: uuidSchema.optional(),
    text_body: z.string().max(WRITING_TEXT_MAX).optional(),
    recording_id: uuidSchema.optional(),
    attachment_id: uuidSchema.optional(),
    outline: writingOutlineSchema.optional(),
    time_spent_sec: z.number().int().min(0).max(7200).optional(),
  })
  .strict();
export type SubmissionCreate = z.infer<typeof submissionCreateSchema>;

/** POST /submissions/{id}/redo – bài mới cho cùng đề (cùng phiên bản đề của bài gốc): Writing gửi `text_body`, Speaking gửi `recording_id` (C5) */
export const submissionRedoSchema = z
  .object({
    text_body: z.string().max(WRITING_TEXT_MAX).optional(),
    recording_id: uuidSchema.optional(),
    outline: writingOutlineSchema.optional(),
    time_spent_sec: z.number().int().min(0).max(7200).optional(),
  })
  .strip();
export type SubmissionRedo = z.infer<typeof submissionRedoSchema>;

export const mySubmissionsQuerySchema = z.object({
  program: programCodeSchema.optional(),
  kind: z.enum(SUBMISSION_KINDS).optional(),
  task_type: writingTaskTypeSchema.optional(),
  /** Lọc theo đề (question_id) – lịch sử band của một đề */
  question_id: uuidSchema.optional(),
  cursor: z.string().max(512).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type MySubmissionsQuery = z.infer<typeof mySubmissionsQuerySchema>;

export const PHRASING_VERDICTS = ['fixed', 'partly', 'not_yet'] as const;
export type PhrasingVerdict = (typeof PHRASING_VERDICTS)[number];

/** Lỗi trong bài (ErrorSpan) – `suggestion` (bản sửa) ẩn tới khi người học sửa đạt "fixed" hoặc AI cho phép lộ gợi ý */
export const errorSpanSchema = z.object({
  index: z.number().int(),
  /** [start, end) ký tự trong text_body; null = không định vị được (vẫn hiển thị trong danh sách lỗi) */
  span: z.tuple([z.number().int(), z.number().int()]).nullable(),
  quote: z.string(),
  type: z.string(),
  severity: z.enum(['minor', 'moderate', 'major']),
  explanation: z.string(),
  suggestion_hidden: z.boolean(),
  suggestion: z.string().nullable(),
  grammar_topic_id: uuidSchema.nullable(),
  lesson_id: uuidSchema.nullable(),
  /** Lần tự sửa gần nhất (Upgrade your phrasing) */
  fix: z
    .object({ verdict: z.enum(PHRASING_VERDICTS), attempts: z.number().int(), last_rewrite: z.string().nullable() })
    .nullable(),
});
export type ErrorSpan = z.infer<typeof errorSpanSchema>;

export const criterionFeedbackSchema = z.object({
  band: z.number().nullable(),
  strengths: z.array(z.string()),
  issues: z.array(z.string()),
  how_to_improve: z.array(z.string()),
});
export type CriterionFeedback = z.infer<typeof criterionFeedbackSchema>;

export const writingFlagsSchema = z.object({
  off_topic: z.boolean(),
  too_short: z.boolean(),
  memorized_template: z.boolean(),
  language_mismatch: z.boolean(),
  plagiarism_suspected: z.boolean(),
});
export type WritingFlags = z.infer<typeof writingFlagsSchema>;

export const gradingResultSchema = z.object({
  id: uuidSchema,
  rubric_code: z.string(),
  /** IELTS: band tổng (server tính lại từ 4 tiêu chí); TOEIC: điểm thô của câu */
  overall_score: z.number().nullable(),
  max_score: z.number(),
  scale: z.enum(['band', 'points']),
  /** IELTS: task, coherence_cohesion, lexical_resource, grammatical_range_accuracy; TOEIC: { score } */
  criterion_scores: z.record(z.string(), z.number()),
  weakest_criterion: z.string().nullable(),
  feedback: z.object({
    summary: z.string(),
    by_criterion: z.record(z.string(), criterionFeedbackSchema),
    fix_first: z.string().nullable(),
    requirements_met: z.array(z.object({ requirement: z.string(), met: z.boolean() })),
    /** D8: luyện nói JLPT – nhận xét theo chiều (pronunciation, fluency, grammar, vocabulary, register, content – chỉ chiều áp dụng) */
    dimension_notes: z.record(z.string(), z.string()).optional(),
  }),
  /** Writing: writingFlagsSchema; Speaking (C5): too_short, off_topic, memorized_script, language_mismatch */
  flags: z.record(z.string(), z.boolean()).nullable(),
  /** Mã cảnh báo hiển thị (too_short, off_topic, language_mismatch, memorized_template|script, plagiarism_suspected, low_confidence, no_speech) */
  warnings: z.array(z.string()),
  /** Lỗi trong bài (Writing: span theo text_body; Speaking: span theo transcript) */
  errors: z.array(errorSpanSchema),
  model_answer: z.string().nullable(),
  model_answer_meta: z
    .object({
      target_band: z.number().nullable(),
      highlights: z.array(z.object({ phrase: z.string(), function: z.string() })),
      /** D8: luyện nói JLPT – bài nói cải thiện có chú âm `{漢字|かな}` (model_answer là bản không chú âm) */
      ruby: z.string().nullable().optional(),
      /** D8: HSKK – pinyin có dấu thanh của bài nói cải thiện (`model_answer` là chữ Hán giản thể) */
      pinyin: z.string().nullable().optional(),
    })
    .nullable(),
  /** C5: Speaking – đánh giá phát âm (PA) + transcript; Writing: null */
  pronunciation: pronunciationScoreSchema.nullable(),
  /** C5: Speaking – từ nối người học đã dùng (IELTS) */
  connectors_used: z.array(z.string()),
  confidence: z.enum(['low', 'normal', 'high']),
  is_estimate: z.literal(true),
  previous_overall: z.number().nullable(),
  graded_at: isoDateTimeSchema,
});
export type GradingResult = z.infer<typeof gradingResultSchema>;

export const submissionSchema = z.object({
  id: uuidSchema,
  program: programCodeSchema,
  kind: z.enum(SUBMISSION_KINDS),
  status: z.enum(SUBMISSION_STATUSES),
  /** Đề đã làm (phiên bản đã nộp) – WritingTask hoặc SpeakingTask (C5), phân biệt theo `task_type` */
  prompt: z.union([writingTaskSchema.omit({ my_last: true }), speakingTaskSchema.omit({ my_last: true })]).nullable(),
  text_body: z.string().nullable(),
  /** Đợt 1 – dàn ý của tôi (Writing) */
  outline: writingOutlineDataSchema.nullable(),
  recording_url: z.string().nullable(),
  word_count: z.number().int().nullable(),
  duration_ms: z.number().int().nullable(),
  parent_submission_id: uuidSchema.nullable(),
  result: gradingResultSchema.nullable(),
  credits_charged: z.number().int().nullable(),
  /** Lý do thất bại: ai_failed | ai_timeout | insufficient_credits | not_configured | internal */
  error_code: z.string().nullable(),
  /** D7: hướng dẫn làm bài của tác giả (content.explanation) – null khi người dùng đang có đề Exam Mode chưa nộp */
  author_explanation: localizedTextSchema.nullable().optional(),
  /** D7: bài mẫu của tác giả (answer_key.model_answer) nếu đề có – cùng quy tắc ẩn khi đang thi */
  author_model_answer: z.string().nullable().optional(),
  /**
   * D8: phần BÍ MẬT của đề chỉ mở sau khi nộp (cùng quy tắc ẩn khi đang thi): câu nghe (`listen_text` – HSKK nghe nhắc lại/nghe trả
   * lời, JLPT nghe rồi kể lại – có thể có chú âm) + pinyin của câu nghe và của bài mẫu (HSKK). null khi đề không có trường nào.
   */
  author_meta: z
    .object({
      listen_text: z.string().nullable(),
      listen_pinyin: z.string().nullable(),
      model_answer_pinyin: z.string().nullable(),
    })
    .nullable()
    .optional(),
  created_at: isoDateTimeSchema,
  graded_at: isoDateTimeSchema.nullable(),
});
export type Submission = z.infer<typeof submissionSchema>;

export const phrasingFixInputSchema = z
  .object({ error_index: z.number().int().min(0).max(100), user_rewrite: z.string().trim().min(1).max(600) })
  .strict();
export type PhrasingFixInput = z.infer<typeof phrasingFixInputSchema>;

export const phrasingFixOutputSchema = z.object({
  verdict: z.enum(PHRASING_VERDICTS),
  note: z.string(),
  remaining_issue: z.string().nullable(),
  /** Bản sửa gợi ý – chỉ trả khi fixed hoặc AI cho lộ (not_yet sau ≥ 2 lần) */
  suggestion: z.string().nullable(),
  attempts: z.number().int(),
  /** Lượt còn lại hôm nay (null = không giới hạn) */
  remaining_today: z.number().int().nullable(),
});
export type PhrasingFixOutput = z.infer<typeof phrasingFixOutputSchema>;

/** Payload Socket.IO `submission.graded` (cả khi failed – client dừng chờ); `attempt_id` (v1.1 – C7): bài chấm thuộc đề TOEIC Speaking/Writing đầy đủ */
export const submissionGradedEventSchema = z.object({
  submission_id: uuidSchema,
  status: z.enum(SUBMISSION_STATUSES),
  overall_score: z.number().nullable(),
  error_code: z.string().nullable(),
  attempt_id: uuidSchema.nullable().optional(),
  /** Đợt 3: phiên bản đề của bài (khớp bài giao B2B) */ question_version_id: uuidSchema.nullable().optional(),
});
export type SubmissionGradedEvent = z.infer<typeof submissionGradedEventSchema>;
