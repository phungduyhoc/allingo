import { ieltsOverall } from './index.js';

/**
 * C4 – hợp nhất kết quả chấm Writing ở SERVER (không tin số tổng của model): prompt grade_writing_ielts bước 4 +
 * scoring_rules.confidence_downgrade trong docs/spec/allingo-prompts.yaml. Thuần, dùng chung API (lưu) và test.
 */

export interface IeltsWritingCriteria {
  task: number;
  coherence_cohesion: number;
  lexical_resource: number;
  grammatical_range_accuracy: number;
}

export interface WritingFlagSet {
  off_topic: boolean;
  too_short: boolean;
  memorized_template: boolean;
  language_mismatch: boolean;
  plagiarism_suspected: boolean;
}

export type WritingConfidence = 'low' | 'normal' | 'high';

const clampBand = (b: number): number => Math.min(9, Math.max(0, Math.round(b * 2) / 2));

/**
 * Trần band TR/TA theo cờ (prompt bước 4): too_short → ≤ 5.0; off_topic → ≤ 4.0. `too_short` còn được server đặt khi
 * word_count < min_words (không chờ model tự nhận ra). Band các tiêu chí làm tròn về bước 0,5 trong [0, 9].
 */
export function applyIeltsWritingCaps(
  criteria: IeltsWritingCriteria,
  flags: Pick<WritingFlagSet, 'off_topic' | 'too_short'>,
): IeltsWritingCriteria {
  let task = clampBand(criteria.task);
  if (flags.too_short) task = Math.min(task, 5);
  if (flags.off_topic) task = Math.min(task, 4);
  return {
    task,
    coherence_cohesion: clampBand(criteria.coherence_cohesion),
    lexical_resource: clampBand(criteria.lexical_resource),
    grammatical_range_accuracy: clampBand(criteria.grammatical_range_accuracy),
  };
}

/** Tiêu chí yếu nhất (band thấp nhất; bằng nhau → theo thứ tự TR/TA, CC, LR, GRA) */
export function weakestIeltsCriterion(criteria: IeltsWritingCriteria): keyof IeltsWritingCriteria {
  const order: Array<keyof IeltsWritingCriteria> = [
    'task',
    'coherence_cohesion',
    'lexical_resource',
    'grammatical_range_accuracy',
  ];
  return order.reduce((min, k) => (criteria[k] < criteria[min] ? k : min), order[0]!);
}

/** Band tổng IELTS Writing sau trần (trung bình 4 tiêu chí, .25 → .5, .75 → lên) */
export function ieltsWritingBand(
  criteria: IeltsWritingCriteria,
  flags: Pick<WritingFlagSet, 'off_topic' | 'too_short'>,
): { criteria: IeltsWritingCriteria; overall: number } {
  const capped = applyIeltsWritingCaps(criteria, flags);
  return { criteria: capped, overall: ieltsOverall(capped) };
}

/** confidence_downgrade: too_short | off_topic | language_mismatch → low; còn lại giữ của model */
export function writingConfidence(model: WritingConfidence, flags: Partial<WritingFlagSet>): WritingConfidence {
  if (flags.too_short || flags.off_topic || flags.language_mismatch) return 'low';
  return model;
}

/** Cảnh báo hiển thị cho người học (thứ tự ổn định) – cờ đang bật + `low_confidence` */
export function writingWarnings(flags: Partial<WritingFlagSet> | null, confidence: WritingConfidence): string[] {
  const keys: Array<keyof WritingFlagSet> = [
    'off_topic',
    'too_short',
    'language_mismatch',
    'memorized_template',
    'plagiarism_suspected',
  ];
  const out: string[] = flags ? keys.filter((k) => flags[k]) : [];
  if (confidence === 'low') out.push('low_confidence');
  return out;
}

/**
 * TOEIC Writing (một câu): điểm thô nguyên trong [0, max_score]; trần theo số từ của Q8 (prompt: < 150 từ → ≤ 2; 150–299 → ≤ 4).
 */
/**
 * Đợt 4 – điểm một câu HSK Writing (ước tính): làm tròn + kẹp thang; đoạn văn HSK 5 (~80 chữ) có trần theo số chữ: < 40 chữ → tối đa
 * 2, 40–69 chữ → tối đa 4 (A363). Câu HSK 4 không có trần độ dài.
 */
export function hskWritingQuestionScore(
  score: number,
  maxScore: number,
  opts: { taskType: 'sentence' | 'short_essay'; charCount: number },
): number {
  let s = Math.max(0, Math.min(maxScore, Math.round(score)));
  if (opts.taskType === 'short_essay') {
    if (opts.charCount < 40) s = Math.min(s, 2);
    else if (opts.charCount < 70) s = Math.min(s, 4);
  }
  return s;
}

export function toeicWritingQuestionScore(
  score: number,
  maxScore: number,
  opts: { questionType: 'q1_5_picture' | 'q6_7_email' | 'q8_essay'; wordCount: number },
): number {
  let s = Math.max(0, Math.min(maxScore, Math.round(score)));
  if (opts.questionType === 'q8_essay') {
    if (opts.wordCount < 150) s = Math.min(s, 2);
    else if (opts.wordCount < 300) s = Math.min(s, 4);
  }
  return s;
}
