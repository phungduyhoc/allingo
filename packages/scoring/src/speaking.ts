import { ieltsOverall } from './index.js';

/**
 * C5 – hợp nhất kết quả chấm Speaking ở SERVER: band Pronunciation lấy từ Pronunciation Assessment (prompt: model chép lại
 * `given_pronunciation_band`), band tổng tính lại, chỉ số thời gian (tốc độ nói, từ đệm) do server đo; scoring_rules.confidence_downgrade.
 */

export interface IeltsSpeakingCriteria {
  fluency_coherence: number;
  lexical_resource: number;
  grammatical_range_accuracy: number;
  pronunciation: number;
}

export const IELTS_SPEAKING_CRITERIA = ['fluency_coherence', 'lexical_resource', 'grammatical_range_accuracy', 'pronunciation'] as const;

const clampBand = (b: number): number => Math.min(9, Math.max(0, Math.round(b * 2) / 2));

/** Band tổng IELTS Speaking: pronunciation = band từ PA (bỏ qua số model trả), trung bình 4 tiêu chí theo quy tắc .25/.75 */
export function ieltsSpeakingBand(criteria: IeltsSpeakingCriteria, givenPronunciationBand: number | null): { criteria: IeltsSpeakingCriteria; overall: number } {
  const c: IeltsSpeakingCriteria = {
    fluency_coherence: clampBand(criteria.fluency_coherence),
    lexical_resource: clampBand(criteria.lexical_resource),
    grammatical_range_accuracy: clampBand(criteria.grammatical_range_accuracy),
    pronunciation: clampBand(givenPronunciationBand ?? criteria.pronunciation),
  };
  // ieltsOverall nhận khoá Writing – ánh xạ 4 tiêu chí (trung bình không phụ thuộc tên)
  const overall = ieltsOverall({ task: c.fluency_coherence, coherence_cohesion: c.lexical_resource, lexical_resource: c.grammatical_range_accuracy, grammatical_range_accuracy: c.pronunciation });
  return { criteria: c, overall };
}

export function weakestSpeakingCriterion(c: IeltsSpeakingCriteria): (typeof IELTS_SPEAKING_CRITERIA)[number] {
  return IELTS_SPEAKING_CRITERIA.reduce((min, k) => (c[k] < c[min] ? k : min), IELTS_SPEAKING_CRITERIA[0]);
}

const FILLER_RE = /\b(?:um+|uh+|uhm|erm|er|ah+|hmm+|mm+)\b/gi;

/** Số từ đệm (um, uh, er, erm, ah, hmm) trong transcript – biến `filler_count` của prompt */
export function countFillers(transcript: string): number {
  return transcript.match(FILLER_RE)?.length ?? 0;
}

/** Tốc độ nói (từ/phút) theo transcript và thời lượng ghi âm – biến `speech_rate_wpm`; thiếu thời lượng → 0 */
export function speechRateWpm(transcript: string, durationMs: number | null): number {
  if (!durationMs || durationMs <= 0) return 0;
  const words = transcript.match(/[\p{L}\p{N}']+/gu)?.length ?? 0;
  return Math.round((words / (durationMs / 60_000)) * 10) / 10;
}

/** confidence_downgrade: cờ too_short/off_topic/language_mismatch hoặc stt_confidence < 0,5 → low */
export function speakingConfidence(model: 'low' | 'normal' | 'high', flags: Partial<Record<'too_short' | 'off_topic' | 'language_mismatch' | 'memorized_script', boolean>>, sttConfidence: number | null): 'low' | 'normal' | 'high' {
  if (flags.too_short || flags.off_topic || flags.language_mismatch) return 'low';
  if (sttConfidence !== null && sttConfidence < 0.5) return 'low';
  return model;
}

/** Điểm một câu TOEIC Speaking: số nguyên trong [0, max]; không có lời nói → 0 */
export function toeicSpeakingQuestionScore(score: number, maxScore: number, opts: { hasSpeech: boolean }): number {
  if (!opts.hasSpeech) return 0;
  return Math.max(0, Math.min(maxScore, Math.round(score)));
}
