import { z } from 'zod';
import { localizedTextSchema, uuidSchema } from '../common.js';
import {
  diagramLabellingContentSchema,
  flowChartCompletionContentSchema,
  formCompletionContentSchema,
  gapTokens,
  matchingFeaturesContentSchema,
  matchingHeadingsContentSchema,
  matchingInformationContentSchema,
  matchingSentenceEndingsContentSchema,
  noteCompletionContentSchema,
  planMapLabellingContentSchema,
  RL_QUESTION_TYPE_CODES,
  sentenceCompletionContentSchema,
  shortAnswerContentSchema,
  summaryCompletionContentSchema,
  summaryWordBankContentSchema,
  tableCompletionContentSchema,
} from './rl-types.js';
import {
  baseFields,
  DEFAULT_PARTIAL_SCORING,
  itemSchema,
  keySchema,
  optionSchema,
  PARTIAL_SCORING_MODES,
  partialScoringSchema,
  questionMediaSchema,
  type PartialScoringMode,
  type QuestionMedia,
  type QuestionOption,
} from './base.js';

/**
 * Nội dung câu hỏi lưu trong catalog.question_versions.content (JSONB).
 * Discriminated union theo `type` = catalog.question_types.code (12 dạng chung + 14 dạng IELTS Reading/Listening – C2, rl-types.ts).
 * `answer_key` KHÔNG BAO GIỜ trả cho client – xem toPublicContent().
 */

export const QUESTION_TYPE_CODES = [
  'mcq_single',
  'mcq_multi',
  'fill_blank',
  'matching',
  'drag_drop',
  'map_label',
  'tfng',
  'ordering',
  'dictation',
  'essay',
  'speaking',
  'handwriting',
  // C2 – IELTS Reading/Listening (rl-types.ts)
  'matching_headings',
  'matching_information',
  'matching_features',
  'matching_sentence_endings',
  'sentence_completion',
  'summary_completion',
  'note_completion',
  'table_completion',
  'flow_chart_completion',
  'form_completion',
  'short_answer',
  'diagram_labelling',
  'summary_word_bank',
  'plan_map_labelling',
] as const;
export type QuestionTypeCode = (typeof QUESTION_TYPE_CODES)[number];
export const questionTypeCodeSchema = z.enum(QUESTION_TYPE_CODES);

/** Dạng được chấm tự động bằng packages/schemas.grade() */
export const AUTO_GRADABLE_TYPES: ReadonlySet<QuestionTypeCode> = new Set([
  'mcq_single',
  'mcq_multi',
  'fill_blank',
  'matching',
  'drag_drop',
  'map_label',
  'tfng',
  'ordering',
  'dictation',
  // Đợt 4: viết chữ Hán/Kanji trả lời bằng bàn phím (bộ gõ) → so khớp chữ đích; bài nộp chỉ có nét vẽ vẫn chấm thủ công
  'handwriting',
  ...RL_QUESTION_TYPE_CODES,
]);

export {
  DEFAULT_PARTIAL_SCORING,
  PARTIAL_SCORING_MODES,
  questionMediaSchema,
  type PartialScoringMode,
  type QuestionMedia,
  type QuestionOption,
};

// ---------------------------------------------------------------------------
export const mcqSingleContentSchema = z.object({
  type: z.literal('mcq_single'),
  ...baseFields,
  options: z.array(optionSchema).min(2).max(8),
  answer_key: z.object({ correct: keySchema }),
});

export const mcqMultiContentSchema = z.object({
  type: z.literal('mcq_multi'),
  ...baseFields,
  options: z.array(optionSchema).min(2).max(10),
  /** C2 – IELTS "Choose TWO letters": số lựa chọn người học phải chọn (giao diện chặn chọn thêm); mỗi lựa chọn đúng = 1 câu hỏi */
  select_count: z.number().int().min(2).max(5).optional(),
  answer_key: z.object({
    correct: z.array(keySchema).min(1),
    /** all_or_nothing: đúng hết mới được điểm; partial: điểm theo tỷ lệ lựa chọn đúng */
    scoring: z.enum(['all_or_nothing', 'partial']).default('all_or_nothing'),
    /** Chỉ áp dụng khi scoring = partial: chọn thừa một lựa chọn sai → 0 điểm (IELTS "choose TWO"); mặc định true. false → chỉ đếm lựa chọn đúng */
    penalize_extra: z.boolean().optional(),
  }),
});

export const fillBlankContentSchema = z.object({
  type: z.literal('fill_blank'),
  ...baseFields,
  /** Đề bài dùng {{b1}}, {{b2}} đánh dấu chỗ trống */
  blanks: z
    .array(
      z.object({
        id: keySchema,
        /** Các đáp án chấp nhận (đã chuẩn hoá khi chấm: trim, gộp khoảng trắng, so không phân biệt hoa thường trừ khi case_sensitive) */
        accepted: z.array(z.string().min(1).max(200)).min(1),
        case_sensitive: z.boolean().default(false),
        /** Bỏ qua dấu câu/ký hiệu khi so khớp ("U.S.A." = "u s a"); mặc định false */
        ignore_punctuation: z.boolean().optional(),
        /** Giới hạn số từ (IELTS "NO MORE THAN TWO WORDS") */
        max_words: z.number().int().min(1).max(10).optional(),
        /** Tuỳ chọn hiện gợi ý chữ cái đầu / số ký tự */
        hint: z.string().max(100).optional(),
      }),
    )
    .min(1)
    .max(20),
  answer_key: z
    .object({
      /** false: các ô có thể điền theo thứ tự bất kỳ (IELTS "in any order") */
      ordered: z.boolean().default(true),
      scoring: partialScoringSchema,
    })
    .default({ ordered: true }),
});

export const matchingContentSchema = z.object({
  type: z.literal('matching'),
  ...baseFields,
  left: z.array(itemSchema).min(2).max(15),
  right: z.array(itemSchema).min(2).max(15),
  /** Một mục bên phải có thể được dùng nhiều lần (IELTS matching headings/features) */
  allow_reuse: z.boolean().default(false),
  answer_key: z.object({ pairs: z.record(keySchema, keySchema), scoring: partialScoringSchema }),
});

export const dragDropContentSchema = z.object({
  type: z.literal('drag_drop'),
  ...baseFields,
  items: z.array(itemSchema).min(2).max(20),
  slots: z
    .array(z.object({ key: keySchema, label: z.string().max(300) }))
    .min(1)
    .max(20),
  answer_key: z.object({ placements: z.record(keySchema, keySchema), scoring: partialScoringSchema }),
});

export const mapLabelContentSchema = z.object({
  type: z.literal('map_label'),
  ...baseFields,
  image_asset_id: uuidSchema,
  labels: z.array(itemSchema).min(2).max(15),
  /** Vị trí trên ảnh (toạ độ % 0–100) */
  positions: z
    .array(z.object({ key: keySchema, x: z.number().min(0).max(100), y: z.number().min(0).max(100) }))
    .min(1)
    .max(15),
  answer_key: z.object({ positions: z.record(keySchema, keySchema), scoring: partialScoringSchema }),
});

export const tfngContentSchema = z.object({
  type: z.literal('tfng'),
  ...baseFields,
  /** tfng = True/False/Not Given; ynng = Yes/No/Not Given */
  variant: z.enum(['tfng', 'ynng']).default('tfng'),
  statements: z.array(itemSchema).min(1).max(15),
  answer_key: z.object({
    values: z.record(keySchema, z.enum(['true', 'false', 'not_given'])),
    scoring: partialScoringSchema,
  }),
});

export const orderingContentSchema = z.object({
  type: z.literal('ordering'),
  ...baseFields,
  items: z.array(itemSchema).min(2).max(15),
  answer_key: z.object({
    order: z.array(keySchema).min(2),
    /** exact: đúng toàn bộ; partial: tỷ lệ phần tử đúng vị trí; adjacent_pairs: tỷ lệ cặp kề đúng */
    scoring: z.enum(['exact', 'partial', 'adjacent_pairs']).default('exact'),
  }),
});

export const dictationContentSchema = z.object({
  type: z.literal('dictation'),
  ...baseFields,
  media: questionMediaSchema,
  answer_key: z.object({
    text: z.string().min(1).max(2000),
    /** Dung sai: số ký tự sai cho phép mỗi token (Levenshtein) */
    max_edit_distance_per_token: z.number().int().min(0).max(3).default(1),
    ignore_punctuation: z.boolean().default(true),
    /** Ngưỡng đạt: tỷ lệ token đúng tối thiểu để is_correct = true (score luôn là tỷ lệ) */
    pass_ratio: z.number().min(0).max(1).default(0.9),
  }),
});

export const essayContentSchema = z.object({
  type: z.literal('essay'),
  ...baseFields,
  /**
   * Loại nhiệm vụ: ielts_task1_academic | ielts_task1_general | ielts_task2 | toeic_w_q1_5 | toeic_w_q6_7 | toeic_w_q8 | generic
   * (`ielts_task1` cũ = Academic). Cấu hình chấm theo loại: WRITING_TASKS (api/writing.ts – C4).
   */
  task_type: z.string().max(40),
  word_limit: z.object({ min: z.number().int().min(0), max: z.number().int().min(1).optional() }).default({ min: 0 }),
  time_limit_sec: z.number().int().min(60).max(7200).optional(),
  /** Mã rubric trong allingo-prompts.yaml (grade_writing_ielts / grade_writing_toeic) */
  rubric_code: z.string().max(60),
  /** Ảnh/biểu đồ cho Task 1 hoặc TOEIC Q1–5 */
  image_asset_id: uuidSchema.optional(),
  /**
   * C4: mô tả số liệu/biểu đồ/tranh bằng chữ cho AI chấm (IELTS Task 1 Academic: nguồn số liệu DUY NHẤT – prompt
   * grade_writing_ielts; TOEIC Q1–5: picture_description). Không phải đáp án; người học xem ảnh, không xem mô tả.
   */
  image_description: z.string().max(3000).optional(),
  /** C4 – TOEIC Q1–5: hai từ bắt buộc dùng trong câu */
  // TOEIC Q1–5: 2 từ; Đợt 4 – HSK 5 短文: 5 từ bắt buộc
  keywords: z.array(z.string().min(1).max(40)).max(5).optional(),
  /** C4 – TOEIC Q6–7: e-mail/yêu cầu cần trả lời (hiển thị cho người học) */
  request_text: z.string().max(4000).optional(),
  /** C4 – IELTS Task 1 General (gạch đầu dòng của thư) / TOEIC Q6–7 (việc cần làm trong thư trả lời) */
  bullets: z.array(z.string().min(1).max(240)).max(5).optional(),
  /** C7 – số câu trong đề TOEIC Speaking/Writing đầy đủ (biến prompt `question_number`; thiếu → theo SPEAKING_TASKS/WRITING_TASKS) */
  question_number: z.number().int().min(1).max(11).optional(),
  answer_key: z
    .object({ model_answer: z.string().max(6000).optional(), notes: z.string().max(2000).optional() })
    .default({}),
});

/** Đợt 1 – nhóm chủ đề của đề Speaking ngẫu hứng (POST /impromptu/draw) */
export const IMPROMPTU_TOPIC_GROUPS = [
  'people',
  'places',
  'objects',
  'experiences',
  'work_study',
  'leisure',
  'technology',
  'society',
] as const;
export type ImpromptuTopicGroup = (typeof IMPROMPTU_TOPIC_GROUPS)[number];

/** Đợt 1 – đề ngẫu hứng: câu `speaking` có khối này (không vào danh sách đề luyện thường) + khung gợi ý hiển thị khi chuẩn bị */
export const impromptuMetaSchema = z.object({
  topic_group: z.enum(IMPROMPTU_TOPIC_GROUPS),
  /** Khung trả lời (vd PPF, ARE, OREO) + gợi ý từng bước */
  framework: z
    .object({ name: z.string().min(1).max(40), hints: z.array(z.string().min(1).max(200)).max(8).default([]) })
    .optional(),
  useful_phrases: z.array(z.string().min(1).max(160)).max(12).default([]),
  connectors: z.array(z.string().min(1).max(60)).max(12).default([]),
});
export type ImpromptuMeta = z.infer<typeof impromptuMetaSchema>;

export const speakingContentSchema = z.object({
  type: z.literal('speaking'),
  ...baseFields,
  /** ielts_part1 | ielts_part2 | ielts_part3 | toeic_s_q1_2 | ... */
  task_type: z.string().max(40),
  prep_seconds: z.number().int().min(0).max(120).default(0),
  response_seconds: z.number().int().min(10).max(600),
  rubric_code: z.string().max(60),
  /** Cue card (IELTS Part 2) */
  cue_points: z.array(z.string().max(300)).max(6).default([]),
  image_asset_id: uuidSchema.optional(),
  /** C5 – IELTS Part 1/3, TOEIC Q5–7/Q8–10: các câu hỏi trả lời liên tiếp trong một ghi âm */
  questions: z.array(z.string().min(1).max(400)).max(8).optional(),
  /**
   * C5 – TOEIC Q1–2: đoạn đọc to (văn bản mẫu của đánh giá phát âm). D8 – JLPT đọc to: có chú âm `{漢字|かな}`; văn bản mẫu chấm
   * phát âm và prompt dùng bản bỏ chú âm (rubyToPlain). Đề (stem), cue_points, situation, listener tiếng Nhật cũng có thể có chú âm.
   */
  reading_text: z.string().max(2000).optional(),
  /** C5 – TOEIC Q8–10: lịch/thông tin người học dựa vào để trả lời */
  info_text: z.string().max(3000).optional(),
  /** D8 – JLPT ứng xử tình huống: mô tả tình huống + người nghe (上司, 友だち, 店員…) – quyết định kính ngữ cần dùng */
  situation: z.string().max(1000).optional(),
  listener: z.string().max(120).optional(),
  /**
   * D8 – JLPT nghe rồi kể lại: văn bản đoạn nghe (có chú âm) – BÍ MẬT trước khi nộp (SECRET_FIELDS); người học chỉ nghe audio
   * `media.audio_asset_id` (TTS ja-JP từ bản bỏ chú âm); AI chấm nhận `heard_text` (bỏ chú âm) để đối chiếu nội dung kể lại.
   */
  listen_text: z.string().max(2000).optional(),
  /**
   * D8 – HSKK nghe nhắc lại / nghe trả lời: thời gian pha NGHE của bước (giây) khi đề muốn đặt cứng; thiếu → thời lượng audio
   * `media.audio_asset_id` (+ 1 s), audio chưa sinh → ước tính theo độ dài `listen_text` (hskkPlan).
   */
  listen_seconds: z.number().int().min(1).max(120).optional(),
  /** D8 – HSKK 回答问题: pinyin có dấu thanh của từng câu trong `questions` (cùng thứ tự) – hiển thị được trước khi nộp */
  questions_pinyin: z.array(z.string().min(1).max(1200)).max(8).optional(),
  /** Đợt 1 – đề Speaking ngẫu hứng (POST /impromptu/draw) */
  impromptu: impromptuMetaSchema.optional(),
  /** C5 – TOEIC Q3–4: mô tả tranh cho AI chấm (không hiển thị); D8 – HSKK 看图说话: những gì tranh vẽ (`picture_description` của prompt) */
  image_description: z.string().max(3000).optional(),
  /**
   * C7 – số câu trong đề TOEIC Speaking/Writing đầy đủ (biến prompt `question_number`; thiếu → theo SPEAKING_TASKS/WRITING_TASKS).
   * D8: tối đa 30 (HSKK Sơ cấp 27 câu).
   */
  question_number: z.number().int().min(1).max(30).optional(),
  answer_key: z
    .object({
      model_answer: z.string().max(6000).optional(),
      notes: z.string().max(2000).optional(),
      /** D8 – HSKK: pinyin có dấu thanh của bài mẫu (bí mật như answer_key – trả sau khi nộp qua Submission.author_meta) */
      model_answer_pinyin: z.string().max(8000).optional(),
      /** D8 – HSKK: pinyin của câu nghe `listen_text` (bí mật trước khi nộp) */
      listen_pinyin: z.string().max(4000).optional(),
    })
    .default({}),
});

export const handwritingContentSchema = z.object({
  type: z.literal('handwriting'),
  ...baseFields,
  /** Ký tự Hán/Kanji cần viết */
  target: z.string().min(1).max(8),
  script: z.enum(['hanzi', 'kanji']),
  reading: z.string().max(60).optional(),
  meaning: localizedTextSchema.optional(),
  answer_key: z
    .object({
      stroke_count: z.number().int().min(1).max(64).optional(),
      /** Đợt 4: cách viết khác cũng chấp nhận (dị thể) khi trả lời bằng bàn phím */
      accept: z.array(z.string().min(1).max(8)).max(5).optional(),
    })
    .default({}),
});

export const questionContentSchema = z.discriminatedUnion('type', [
  mcqSingleContentSchema,
  mcqMultiContentSchema,
  fillBlankContentSchema,
  matchingContentSchema,
  dragDropContentSchema,
  mapLabelContentSchema,
  tfngContentSchema,
  orderingContentSchema,
  dictationContentSchema,
  essayContentSchema,
  speakingContentSchema,
  handwritingContentSchema,
  matchingHeadingsContentSchema,
  matchingInformationContentSchema,
  matchingFeaturesContentSchema,
  matchingSentenceEndingsContentSchema,
  sentenceCompletionContentSchema,
  summaryCompletionContentSchema,
  noteCompletionContentSchema,
  tableCompletionContentSchema,
  flowChartCompletionContentSchema,
  formCompletionContentSchema,
  shortAnswerContentSchema,
  diagramLabellingContentSchema,
  summaryWordBankContentSchema,
  planMapLabellingContentSchema,
]);
export type QuestionContent = z.infer<typeof questionContentSchema>;
/** Dạng đầu vào (trước khi áp default) – dùng khi soạn JSON ở CMS/seed/fixture */
export type QuestionContentInput = z.input<typeof questionContentSchema>;
export type QuestionContentOf<T extends QuestionTypeCode> = Extract<QuestionContent, { type: T }>;

export const questionContentSchemasByType = {
  mcq_single: mcqSingleContentSchema,
  mcq_multi: mcqMultiContentSchema,
  fill_blank: fillBlankContentSchema,
  matching: matchingContentSchema,
  drag_drop: dragDropContentSchema,
  map_label: mapLabelContentSchema,
  tfng: tfngContentSchema,
  ordering: orderingContentSchema,
  dictation: dictationContentSchema,
  essay: essayContentSchema,
  speaking: speakingContentSchema,
  handwriting: handwritingContentSchema,
  matching_headings: matchingHeadingsContentSchema,
  matching_information: matchingInformationContentSchema,
  matching_features: matchingFeaturesContentSchema,
  matching_sentence_endings: matchingSentenceEndingsContentSchema,
  sentence_completion: sentenceCompletionContentSchema,
  summary_completion: summaryCompletionContentSchema,
  note_completion: noteCompletionContentSchema,
  table_completion: tableCompletionContentSchema,
  flow_chart_completion: flowChartCompletionContentSchema,
  form_completion: formCompletionContentSchema,
  short_answer: shortAnswerContentSchema,
  diagram_labelling: diagramLabellingContentSchema,
  summary_word_bank: summaryWordBankContentSchema,
  plan_map_labelling: planMapLabellingContentSchema,
} as const satisfies Record<QuestionTypeCode, z.ZodTypeAny>;

/** Dạng gõ đáp án (C2): id chỗ trống theo thứ tự xuất hiện = thứ tự câu hỏi IELTS trong câu */
export type TypedGapContent = QuestionContentOf<
  | 'sentence_completion'
  | 'summary_completion'
  | 'note_completion'
  | 'table_completion'
  | 'flow_chart_completion'
  | 'form_completion'
  | 'short_answer'
  | 'diagram_labelling'
>;

export function isTypedGapContent(c: { type: string }): c is TypedGapContent {
  return (TYPED_GAP_TYPE_SET as ReadonlySet<string>).has(c.type);
}
const TYPED_GAP_TYPE_SET: ReadonlySet<QuestionTypeCode> = new Set([
  'sentence_completion',
  'summary_completion',
  'note_completion',
  'table_completion',
  'flow_chart_completion',
  'form_completion',
  'short_answer',
  'diagram_labelling',
]);

/** Id chỗ trống của câu gõ đáp án (C2) hoặc câu chọn từ ngân hàng – thứ tự xuất hiện */
export function gapIdsOf(c: TypedGapContent | QuestionContentOf<'summary_word_bank'>): string[];
export function gapIdsOf(c: { type: string } & Record<string, unknown>): string[];
export function gapIdsOf(c: { type: string } & Record<string, unknown>): string[] {
  const x = c as unknown as QuestionContent;
  switch (x.type) {
    case 'sentence_completion':
      return x.sentences.flatMap((s) => gapTokens(s.text));
    case 'summary_completion':
    case 'summary_word_bank':
      return gapTokens(x.text);
    case 'note_completion':
      return x.lines.flatMap((l) => gapTokens(l.text));
    case 'table_completion':
      return x.rows.flatMap((r) => r.flatMap(gapTokens));
    case 'flow_chart_completion':
      return x.steps.flatMap((s) => gapTokens(s.text));
    case 'form_completion':
      return x.fields.flatMap((f) => gapTokens(f.value));
    case 'short_answer':
      return x.questions.map((q) => q.id);
    case 'diagram_labelling':
      return x.labels.map((l) => l.id);
    default:
      return [];
  }
}
