import {
  locateQuote,
  type CriterionFeedback,
  type ErrorSpan,
  type GradeWritingIeltsOutput,
  type GradeWritingHskOutput,
  type GradeWritingToeicOutput,
  type GradingResult,
  type PhrasingVerdict,
  type WritingFlags,
  type WritingOutline,
  type WritingTaskDef,
} from '@allingo/schemas';
import {
  IELTS_SPEAKING_CRITERIA,
  hskWritingQuestionScore,
  ieltsWritingBand,
  toeicWritingQuestionScore,
  weakestIeltsCriterion,
  weakestSpeakingCriterion,
  writingConfidence,
  writingWarnings,
  type IeltsSpeakingCriteria,
  type WritingConfidence,
} from '@allingo/scoring';

/**
 * C4 – ánh xạ thuần cho chấm Writing (không I/O): biến prompt → đầu ra AI đã validate → hàng learn.grading_results → DTO.
 * Server tính lại band/điểm (không tin số tổng của model), áp trần theo cờ, định vị lỗi (quote, occurrence) → [start, end).
 */

/** Nội dung đề essay cần cho prompt (con của essayContentSchema) */
export interface EssayPrompt {
  stem: string;
  image_description?: string;
  keywords?: string[];
  request_text?: string;
  bullets?: string[];
  word_limit?: { min: number; max?: number };
  /** C7 – số câu trong đề TOEIC Writing đầy đủ (thiếu → số đại diện theo dạng câu) */
  question_number?: number;
}

/** Lỗi lưu ở learn.grading_results.errors (đủ để dựng ErrorSpan + chấm phrasing-fix) */
export interface StoredError {
  index: number;
  quote: string;
  occurrence: number;
  span: [number, number] | null;
  type: string;
  severity: 'minor' | 'moderate' | 'major';
  explanation: string;
  correction: string;
  grammar_topic_code: string | null;
}

/** learn.grading_results.feedback (jsonb) – nhận xét + siêu dữ liệu thang điểm */
export interface StoredFeedback {
  summary: string;
  by_criterion: Record<string, CriterionFeedback>;
  fix_first: string | null;
  requirements_met: Array<{ requirement: string; met: boolean }>;
  /** Writing: WritingFlags; Speaking (C5): too_short, off_topic, memorized_script, language_mismatch */
  flags: WritingFlags | Record<string, boolean> | null;
  warnings: string[];
  scale: 'band' | 'points';
  max_score: number;
  word_count: number;
  min_words: number;
  /** Band/điểm model tự đưa (trước khi server tính lại) – kiểm tra lệch trong eval */
  model_overall: number | null;
  /** C5 – Speaking IELTS: từ nối người học đã dùng */
  connectors_used?: string[];
  /** D8 – luyện nói JLPT / HSKK: nhận xét theo chiều (JLPT: pronunciation, fluency, grammar, vocabulary, register, content; HSKK: completeness, relevance, organisation, grammar, vocabulary, pronunciation_tones, fluency) */
  dimension_notes?: Record<string, string>;
}

export interface NormalizedResult {
  rubric_code: string;
  overall: number;
  criterion_scores: Record<string, number>;
  feedback: StoredFeedback;
  errors: StoredError[];
  model_answer: string | null;
  /** D8: `ruby` – bài nói cải thiện có chú âm `{漢字|かな}` (luyện nói JLPT); `pinyin` – pinyin có dấu thanh của bài nói cải thiện (HSKK) */
  model_answer_meta: { target_band: number | null; highlights: Array<{ phrase: string; function: string }>; ruby?: string | null; pinyin?: string | null } | null;
  confidence: WritingConfidence;
}

/** Số từ tối thiểu áp cho bài: word_limit.min của nội dung (nếu > 0) rồi mặc định của nhiệm vụ */
export function minWordsOf(def: WritingTaskDef, prompt: EssayPrompt): number {
  const m = prompt.word_limit?.min ?? 0;
  return m > 0 ? m : def.min_words;
}

/** Văn bản đề cho prompt (gộp bullet của thư GT) */
function promptText(prompt: EssayPrompt): string {
  const bullets = prompt.bullets?.length
    ? `\nIn your letter/response:\n${prompt.bullets.map((b) => `- ${b}`).join('\n')}`
    : '';
  return `${prompt.stem}${bullets}`;
}

/**
 * Đợt 1 – dàn ý của tôi → văn bản thô cho <user_input> thứ hai của prompt chấm (bỏ thẻ prompt người học tự chèn – §5.4).
 * Rỗng → '' (template bỏ cả khối).
 */
export function outlineText(outline: WritingOutline | null | undefined): string {
  if (!outline) return '';
  const clean = (s: string) => s.replace(/<\/?(user_input|data)>/gi, '').trim();
  const lines = [
    outline.thesis ? `Thesis: ${clean(outline.thesis)}` : null,
    ...(outline.main_points ?? []).map((p, i) => `Point ${i + 1}: ${clean(p)}`),
    outline.conclusion ? `Conclusion: ${clean(outline.conclusion)}` : null,
  ].filter((x): x is string => !!x && !/:\s*$/.test(x));
  return lines.join('\n');
}

/**
 * Biến Handlebars cho grade_writing_ielts / grade_writing_toeic. Bài viết + dàn ý CHỈ nằm trong biến được template đặt trong
 * <user_input> (essay_text / response_text / outline_text – CLAUDE.md §5.4); không có họ tên/email/user_id.
 */
export function gradingVariables(
  def: WritingTaskDef,
  prompt: EssayPrompt,
  text: string,
  wordCount: number,
  opts: { targetBand: number | null; outline?: WritingOutline | null },
): Record<string, unknown> {
  const outline_text = outlineText(opts.outline);
  if (def.ai_task === 'grade_writing_ielts') {
    return {
      task_type: def.prompt_type,
      min_words: minWordsOf(def, prompt),
      word_count: wordCount,
      target_band: opts.targetBand ?? 'unknown',
      prompt_text: promptText(prompt),
      image_description: prompt.image_description ?? '',
      anchors: null,
      essay_text: text,
      outline_text,
    };
  }
  if (def.ai_task === 'grade_writing_hsk') {
    // Đợt 4: HSK – độ dài theo chữ Hán (countEssayWords đếm mỗi chữ một đơn vị)
    return {
      task_type: def.prompt_type,
      char_count: wordCount,
      min_chars: def.prompt_type === 'short_essay' ? minWordsOf(def, prompt) : 0,
      required_words: prompt.keywords?.length ? prompt.keywords : null,
      picture_description: prompt.image_description ?? '',
      prompt_text: promptText({ stem: prompt.stem, bullets: prompt.bullets }),
      response_text: text,
      outline_text,
    };
  }
  const n =
    prompt.question_number ?? (def.prompt_type === 'q1_5_picture' ? 1 : def.prompt_type === 'q6_7_email' ? 6 : 8);
  return {
    question_number: n,
    question_type: def.prompt_type,
    word_count: wordCount,
    picture_description: def.prompt_type === 'q1_5_picture' ? (prompt.image_description ?? '') : '',
    keywords: def.prompt_type === 'q1_5_picture' && prompt.keywords?.length ? prompt.keywords : null,
    request_text: def.prompt_type === 'q6_7_email' ? (prompt.request_text ?? '') : '',
    directions:
      def.prompt_type === 'q6_7_email' ? promptText({ stem: prompt.stem, bullets: prompt.bullets }) : prompt.stem,
    essay_prompt: def.prompt_type === 'q8_essay' ? prompt.stem : '',
    response_text: text,
    outline_text,
  };
}

function locateErrors(
  text: string,
  errors: Array<{
    quote: string;
    occurrence: number;
    type: string;
    explanation: string;
    correction: string;
    severity: 'minor' | 'moderate' | 'major';
    grammar_topic_code?: string | null;
  }>,
): StoredError[] {
  return errors.map((e, index) => ({
    index,
    quote: e.quote,
    occurrence: e.occurrence,
    span: locateQuote(text, e.quote, e.occurrence),
    type: e.type,
    severity: e.severity,
    explanation: e.explanation,
    correction: e.correction,
    grammar_topic_code: e.grammar_topic_code ?? null,
  }));
}

/** IELTS: trần theo cờ (too_short cũng do server đặt khi word_count < min_words), band tổng tính lại, confidence hạ khi có cờ */
export function normalizeIeltsOutput(
  def: WritingTaskDef,
  out: GradeWritingIeltsOutput,
  ctx: { text: string; wordCount: number; minWords: number },
): NormalizedResult {
  const flags: WritingFlags = { ...out.flags, too_short: out.flags.too_short || ctx.wordCount < ctx.minWords };
  const { criteria, overall } = ieltsWritingBand(out.criterion_scores, flags);
  const confidence = writingConfidence(out.confidence, flags);
  const byCriterion = Object.fromEntries(
    (Object.keys(criteria) as Array<keyof typeof criteria>).map((k) => {
      const f = out.feedback.by_criterion[k];
      return [
        k,
        {
          band: criteria[k],
          strengths: f?.strengths ?? [],
          issues: f?.issues ?? [],
          how_to_improve: f?.how_to_improve ?? [],
        } satisfies CriterionFeedback,
      ];
    }),
  );
  return {
    rubric_code: def.rubric_code,
    overall,
    criterion_scores: { ...criteria },
    feedback: {
      summary: out.feedback.summary,
      by_criterion: byCriterion,
      fix_first: out.feedback.fix_first,
      requirements_met: [],
      flags,
      warnings: writingWarnings(flags, confidence),
      scale: 'band',
      max_score: 9,
      word_count: ctx.wordCount,
      min_words: ctx.minWords,
      model_overall: out.overall,
    },
    errors: locateErrors(ctx.text, out.errors),
    model_answer: out.model_answer.text,
    model_answer_meta: { target_band: out.model_answer.target_band, highlights: out.model_answer.highlights },
    confidence,
  };
}

/** TOEIC (một câu): điểm thô nguyên theo thang câu, trần số từ Q8; không có cờ → confidence hạ khi quá ngắn */
export function normalizeToeicOutput(
  def: WritingTaskDef,
  out: GradeWritingToeicOutput,
  ctx: { text: string; wordCount: number; minWords: number },
): NormalizedResult {
  const questionType = def.prompt_type as 'q1_5_picture' | 'q6_7_email' | 'q8_essay';
  const score = toeicWritingQuestionScore(out.score, def.max_score, { questionType, wordCount: ctx.wordCount });
  const tooShort = ctx.minWords > 0 && ctx.wordCount < ctx.minWords;
  const flags: WritingFlags = {
    off_topic: false,
    too_short: tooShort,
    memorized_template: false,
    language_mismatch: false,
    plagiarism_suspected: false,
  };
  const confidence = writingConfidence(out.confidence, flags);
  return {
    rubric_code: def.rubric_code,
    overall: score,
    criterion_scores: { score },
    feedback: {
      summary: out.rationale,
      by_criterion: {},
      fix_first: null,
      requirements_met: out.requirements_met.map((r) => ({ requirement: r.requirement, met: r.met })),
      flags,
      warnings: writingWarnings(flags, confidence),
      scale: 'points',
      max_score: def.max_score,
      word_count: ctx.wordCount,
      min_words: ctx.minWords,
      model_overall: out.score,
    },
    errors: locateErrors(
      ctx.text,
      out.errors.map((e) => ({ ...e, grammar_topic_code: null })),
    ),
    model_answer: out.improved_version,
    model_answer_meta: { target_band: null, highlights: [] },
    confidence,
  };
}

/** Đợt 4 – HSK (một câu / đoạn ngắn): điểm thô theo thang câu, trần số chữ của đoạn văn HSK 5 */
export function normalizeHskOutput(
  def: WritingTaskDef,
  out: GradeWritingHskOutput,
  ctx: { text: string; wordCount: number; minWords: number },
): NormalizedResult {
  const taskType = def.prompt_type === 'short_essay' ? 'short_essay' : 'sentence';
  const score = hskWritingQuestionScore(out.score, def.max_score, { taskType, charCount: ctx.wordCount });
  const tooShort = ctx.minWords > 0 && ctx.wordCount < ctx.minWords;
  const flags: WritingFlags = {
    off_topic: false,
    too_short: tooShort,
    memorized_template: false,
    language_mismatch: false,
    plagiarism_suspected: false,
  };
  const confidence = writingConfidence(out.confidence, flags);
  return {
    rubric_code: def.rubric_code,
    overall: score,
    criterion_scores: { score },
    feedback: {
      summary: out.rationale,
      by_criterion: {},
      fix_first: null,
      requirements_met: out.requirements_met.map((r) => ({ requirement: r.requirement, met: r.met })),
      flags,
      warnings: writingWarnings(flags, confidence),
      scale: 'points',
      max_score: def.max_score,
      word_count: ctx.wordCount,
      min_words: ctx.minWords,
      model_overall: out.score,
    },
    errors: locateErrors(
      ctx.text,
      out.errors.map((e) => ({ ...e, grammar_topic_code: null })),
    ),
    model_answer: out.improved_version,
    model_answer_meta: { target_band: null, highlights: [] },
    confidence,
  };
}

/** Lần tự sửa gần nhất của mỗi lỗi (đã sắp xếp cũ → mới) */
export interface FixSummary {
  verdict: PhrasingVerdict;
  attempts: number;
  last_rewrite: string | null;
  revealed: boolean;
}

/** Hàng learn.grading_results → DTO GradingResult. `summary = true` (danh sách lịch sử): bỏ lỗi và bài mẫu */
export function toGradingResultDto(
  row: {
    id: string;
    rubricCode: string;
    overallScore: string | null;
    criterionScores: unknown;
    feedback: unknown;
    errors: unknown;
    modelAnswer: string | null;
    modelAnswerMeta: unknown;
    confidence: string;
    gradedAt: Date;
  },
  opts: {
    fixes?: Map<number, FixSummary>;
    previousOverall?: number | null;
    summary?: boolean;
    pronunciation?: GradingResult['pronunciation'];
    revealSuggestions?: boolean;
  } = {},
): GradingResult {
  const fb = (row.feedback ?? {}) as Partial<StoredFeedback>;
  const errors = (Array.isArray(row.errors) ? row.errors : []) as StoredError[];
  const crit = (row.criterionScores ?? {}) as Record<string, number>;
  const meta = (row.modelAnswerMeta ?? null) as NormalizedResult['model_answer_meta'];
  const scale = fb.scale ?? 'band';
  const spans: ErrorSpan[] = opts.summary
    ? []
    : errors.map((e) => {
        const fix = opts.fixes?.get(e.index) ?? null;
        // C5: Speaking không có "Upgrade your phrasing" (lời nói không sửa lại được) → luôn hiện bản sửa
        const revealed = !!opts.revealSuggestions || (!!fix && (fix.verdict === 'fixed' || fix.revealed));
        return {
          index: e.index,
          span: e.span,
          quote: e.quote,
          type: e.type,
          severity: e.severity,
          explanation: e.explanation,
          suggestion_hidden: !revealed,
          suggestion: revealed ? e.correction : null,
          grammar_topic_id: null,
          lesson_id: null,
          fix: fix ? { verdict: fix.verdict, attempts: fix.attempts, last_rewrite: fix.last_rewrite } : null,
        };
      });
  const weakest =
    scale === 'band' && IELTS_SPEAKING_CRITERIA.every((k) => typeof crit[k] === 'number')
      ? weakestSpeakingCriterion(crit as unknown as IeltsSpeakingCriteria)
      : scale === 'band' &&
          ['task', 'coherence_cohesion', 'lexical_resource', 'grammatical_range_accuracy'].every(
            (k) => typeof crit[k] === 'number',
          )
        ? weakestIeltsCriterion(
            crit as {
              task: number;
              coherence_cohesion: number;
              lexical_resource: number;
              grammatical_range_accuracy: number;
            },
          )
        : null;
  return {
    id: row.id,
    rubric_code: row.rubricCode,
    overall_score: row.overallScore === null ? null : Number(row.overallScore),
    max_score: fb.max_score ?? 9,
    scale,
    criterion_scores: crit,
    weakest_criterion: weakest,
    feedback: {
      summary: fb.summary ?? '',
      by_criterion: fb.by_criterion ?? {},
      fix_first: fb.fix_first ?? null,
      requirements_met: fb.requirements_met ?? [],
      // D8: chỉ có với luyện nói JLPT (chấm khác giữ nguyên hình dạng cũ)
      ...(fb.dimension_notes && Object.keys(fb.dimension_notes).length ? { dimension_notes: fb.dimension_notes } : {}),
    },
    flags: fb.flags ?? null,
    warnings: fb.warnings ?? [],
    errors: spans,
    model_answer: opts.summary ? null : row.modelAnswer,
    model_answer_meta: opts.summary ? null : meta,
    pronunciation: opts.summary ? null : (opts.pronunciation ?? null),
    connectors_used: fb.connectors_used ?? [],
    confidence: (['low', 'normal', 'high'].includes(row.confidence)
      ? row.confidence
      : 'normal') as GradingResult['confidence'],
    is_estimate: true,
    previous_overall: opts.previousOverall ?? null,
    graded_at: row.gradedAt.toISOString(),
  };
}
