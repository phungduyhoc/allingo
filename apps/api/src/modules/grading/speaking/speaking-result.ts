import { locateQuote, unitCount, type CriterionFeedback, type GradeSpeakingIeltsOutput, type GradeSpeakingToeicOutput, type PronunciationScore, type SpeakingTaskDef, type ToneScore } from '@allingo/schemas';
import { countFillers, ieltsSpeakingBand, speakingConfidence, speechRate, toeicSpeakingQuestionScore, type SpeechLang } from '@allingo/scoring';
import { toneIssues, toneScores } from '../../speech/index.js';
import type { NormalizedResult, StoredError } from '../writing/writing-result.js';

/**
 * C5 – ánh xạ thuần cho chấm Speaking: phân tích giọng nói (STT + PA) → biến prompt → đầu ra AI đã validate → hàng
 * grading_results/pronunciation_scores. Transcript (lời người học) chỉ nằm trong <user_input>; band Pronunciation do server đặt
 * từ PA (prompt: model chép lại), band tổng tính lại.
 */

export interface SpeakingPrompt {
  stem: string;
  questions?: string[];
  cue_points?: string[];
  reading_text?: string;
  info_text?: string;
  image_description?: string;
  prep_seconds?: number;
  response_seconds?: number;
  /** C7 – số câu trong đề TOEIC Speaking đầy đủ (thiếu → số đại diện của dạng câu) */
  question_number?: number;
}

/** Kết quả phân tích giọng nói tối thiểu cần cho chấm (SpeechAnalysis của module speech) */
export interface SpeechFacts {
  durationMs: number | null;
  transcript: string;
  sttConfidence: number | null;
  assessment: { accuracy: number; fluency: number; prosody: number | null; completeness: number; pronScore: number; words: Array<{ word: string; accuracy: number; errorType: string; offsetMs: number | null; durationMs: number | null; phonemes?: Array<{ phoneme: string; accuracy: number }> }> } | null;
  provider: string;
  /** D8: locale đã phân tích (en-US | ja-JP | zh-CN …); thiếu → en-US. zh-CN: có thanh điệu (tones, tone_issues) */
  locale?: string;
}

/** D8: ngôn ngữ bài nói theo locale – từ đệm và đơn vị tốc độ nói */
export function speechLangOf(locale: string | null | undefined): SpeechLang {
  return locale?.startsWith('ja') ? 'ja' : locale?.startsWith('zh') ? 'zh' : 'en';
}

/** 5 từ phát âm kém nhất (biến pa_summary.top_mispronounced) */
export function topMispronounced(facts: SpeechFacts, n = 5): Array<{ word: string; score: number }> {
  return (facts.assessment?.words ?? [])
    .filter((w) => w.word && (w.errorType === 'Mispronunciation' || w.accuracy < 70))
    .sort((a, b) => a.accuracy - b.accuracy)
    .slice(0, n)
    .map((w) => ({ word: w.word, score: w.accuracy }));
}

/** D8: tối đa số âm tiết nghi sai thanh gửi prompt (gọn) */
const TONE_ISSUES_MAX = 8;

/** pa_summary của prompt chấm nói; D8: zh-CN thêm `tone_issues` (âm tiết nghi sai thanh) – ngôn ngữ khác giữ nguyên các trường cũ */
export function paSummary(facts: SpeechFacts, pronunciationBand: number | null): Record<string, unknown> {
  const a = facts.assessment;
  const issues = a ? toneIssues(a.words, facts.locale) : null;
  return {
    accuracy: a?.accuracy ?? 0,
    fluency: a?.fluency ?? 0,
    prosody: a?.prosody ?? null,
    completeness: a?.completeness ?? 0,
    top_mispronounced: topMispronounced(facts),
    given_pronunciation_band: pronunciationBand,
    ...(issues ? { tone_issues: issues.slice(0, TONE_ISSUES_MAX).map((i) => ({ word: i.word, syllable: i.syllable, expected_tone: i.expected, score: i.score })) } : {}),
  };
}

/** Biến Handlebars cho grade_speaking_ielts / grade_speaking_toeic (không PII; transcript trong <user_input>) */
export function speakingVariables(def: SpeakingTaskDef, prompt: SpeakingPrompt, facts: SpeechFacts, opts: { targetBand: number | null; pronunciationBand: number | null }): Record<string, unknown> {
  const durationSec = facts.durationMs !== null ? Math.round(facts.durationMs / 100) / 10 : 0;
  if (def.ai_task === 'grade_speaking_ielts') {
    const questions = prompt.questions?.length ? prompt.questions : [prompt.stem, ...(prompt.cue_points ?? []).map((c) => `You should say: ${c}`)];
    // D8: từ đệm/tốc độ theo ngôn ngữ bài nói – tiếng Anh: từ/phút (speech_rate_wpm như trước); tiếng Nhật/Trung: chữ/phút
    const lang = speechLangOf(facts.locale);
    const rate = speechRate(facts.transcript, facts.durationMs, lang);
    return {
      part: def.prompt_type,
      duration_sec: durationSec,
      ...(rate.unit === 'wpm' ? { speech_rate_wpm: rate.value } : { speech_rate_cpm: rate.value }),
      filler_count: countFillers(facts.transcript, lang),
      target_band: opts.targetBand ?? 'unknown',
      questions,
      pa_summary: paSummary(facts, opts.pronunciationBand),
      anchors: null,
      transcript: facts.transcript,
    };
  }
  const material: Record<string, unknown> = { instructions: prompt.stem };
  if (prompt.reading_text) material.text_to_read = prompt.reading_text;
  if (prompt.image_description) material.picture_description = prompt.image_description;
  if (prompt.questions?.length) material.questions = prompt.questions;
  if (prompt.info_text) material.provided_information = prompt.info_text;
  return {
    question_number: prompt.question_number ?? def.question_number,
    question_type: def.prompt_type,
    time_limit_sec: prompt.response_seconds ?? def.response_sec,
    duration_sec: durationSec,
    prompt_material: material,
    pa_summary: paSummary(facts, null),
    transcript: facts.transcript,
  };
}

function locate(transcript: string, errors: Array<{ quote: string; occurrence: number; type: string; explanation?: string; correction: string }>): StoredError[] {
  return errors.map((e, index) => ({ index, quote: e.quote, occurrence: e.occurrence, span: locateQuote(transcript, e.quote, e.occurrence), type: e.type, severity: 'moderate', explanation: e.explanation ?? '', correction: e.correction, grammar_topic_code: null }));
}

/** IELTS: pronunciation = band PA; trần không có trong prompt – cờ too_short do server đặt theo thời lượng; confidence theo STT */
export function normalizeIeltsSpeaking(def: SpeakingTaskDef, out: GradeSpeakingIeltsOutput, facts: SpeechFacts, pronunciationBand: number | null): NormalizedResult & { connectors_used: string[] } {
  const flags = { ...out.flags, too_short: out.flags.too_short || (facts.durationMs !== null && facts.durationMs < def.short_ms) };
  const { criteria, overall } = ieltsSpeakingBand(out.criterion_scores, pronunciationBand);
  const confidence = speakingConfidence(out.confidence, flags, facts.sttConfidence);
  const byCriterion = Object.fromEntries(
    (Object.keys(criteria) as Array<keyof typeof criteria>).map((k) => {
      const f = out.feedback.by_criterion[k];
      return [k, { band: criteria[k], strengths: f?.strengths ?? [], issues: f?.issues ?? [], how_to_improve: f?.how_to_improve ?? [] } satisfies CriterionFeedback];
    }),
  );
  const warnings = [...(['off_topic', 'too_short', 'language_mismatch', 'memorized_script'] as const).filter((k) => flags[k]), ...(confidence === 'low' ? ['low_confidence'] : [])];
  return {
    rubric_code: def.rubric_code,
    overall,
    criterion_scores: { ...criteria },
    feedback: { summary: out.feedback.summary, by_criterion: byCriterion, fix_first: out.feedback.fix_first, requirements_met: [], flags, warnings, scale: 'band', max_score: 9, word_count: unitCount(facts.transcript), min_words: 0, model_overall: out.overall },
    errors: locate(facts.transcript, out.errors),
    model_answer: out.model_answer.text,
    model_answer_meta: { target_band: out.model_answer.target_band, highlights: out.model_answer.highlights },
    confidence,
    connectors_used: out.connectors_used,
  };
}

/** TOEIC (một câu): điểm nguyên trong thang câu; không có lời nói → 0; cờ too_short theo thời lượng */
export function normalizeToeicSpeaking(def: SpeakingTaskDef, out: GradeSpeakingToeicOutput, facts: SpeechFacts): NormalizedResult & { connectors_used: string[] } {
  const hasSpeech = facts.transcript.trim().length > 0;
  const score = toeicSpeakingQuestionScore(out.score, def.max_score, { hasSpeech });
  const tooShort = facts.durationMs !== null && facts.durationMs < def.short_ms;
  const confidence = speakingConfidence(out.confidence, { too_short: tooShort }, facts.sttConfidence);
  const flags = { too_short: tooShort, off_topic: false, memorized_script: false, language_mismatch: false };
  return {
    rubric_code: def.rubric_code,
    overall: score,
    criterion_scores: { score },
    feedback: {
      summary: out.rationale,
      by_criterion: {},
      fix_first: null,
      requirements_met: Object.entries(out.dimension_notes).map(([k, v]) => ({ requirement: `${k}: ${v}`.slice(0, 200), met: true })),
      flags,
      warnings: [...(tooShort ? ['too_short'] : []), ...(confidence === 'low' ? ['low_confidence'] : [])],
      scale: 'points',
      max_score: def.max_score,
      // D8: tiếng Nhật/Trung đếm theo chữ (unitCount), tiếng Anh theo từ
      word_count: unitCount(facts.transcript),
      min_words: 0,
      model_overall: out.score,
    },
    errors: locate(facts.transcript, out.errors),
    model_answer: out.improved_response,
    model_answer_meta: { target_band: null, highlights: [] },
    confidence,
    connectors_used: [],
  };
}

/** Hàng learn.pronunciation_scores từ phân tích (thang 0–100); D8: `tones` theo âm tiết pinyin khi zh-CN, ngôn ngữ khác null */
export function pronunciationRow(facts: SpeechFacts): { accuracy: string; fluency: string; prosody: string | null; completeness: string; overall: string; words: unknown[]; tones: ToneScore[] | null; provider: string } | null {
  const a = facts.assessment;
  if (!a) return null;
  return {
    accuracy: String(a.accuracy),
    fluency: String(a.fluency),
    prosody: a.prosody === null ? null : String(a.prosody),
    completeness: String(a.completeness),
    overall: String(a.pronScore),
    words: a.words.map((w) => ({ word: w.word, score: w.accuracy, error_type: w.errorType === 'None' ? null : w.errorType, offset_ms: w.offsetMs, duration_ms: w.durationMs, phonemes: (w.phonemes ?? []).map((p) => ({ p: p.phoneme, score: p.accuracy })) })),
    tones: toneScores(a.words, facts.locale),
    provider: facts.provider,
  };
}

/** Hàng learn.pronunciation_scores → DTO PronunciationScore */
export function toPronunciationDto(row: { accuracy: string | null; fluency: string | null; prosody: string | null; completeness: string | null; overall: string | null; words: unknown; tones?: unknown; provider: string }, transcript: string, band: number | null): PronunciationScore {
  const num = (v: string | null) => (v === null ? 0 : Number(v));
  const words = (Array.isArray(row.words) ? row.words : []) as PronunciationScore['words'];
  const tones = Array.isArray(row.tones) ? (row.tones as Array<Partial<ToneScore>>) : null;
  return {
    accuracy: num(row.accuracy),
    fluency: num(row.fluency),
    prosody: row.prosody === null ? null : Number(row.prosody),
    completeness: num(row.completeness),
    overall: num(row.overall),
    words: words.map((w) => ({ word: w.word, score: w.score, error_type: w.error_type ?? null, offset_ms: w.offset_ms ?? null, duration_ms: w.duration_ms ?? null, phonemes: w.phonemes ?? [] })),
    tones: tones ? tones.map((t) => ({ syllable: t.syllable ?? '', expected: t.expected ?? 0, detected: t.detected ?? null, score: t.score ?? 0 })) : null,
    pitch_contour: null,
    transcript,
    band,
    provider: row.provider,
  };
}
