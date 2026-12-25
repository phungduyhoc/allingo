import { hasRuby, hskkLevelOfTask, locateQuote, rubyToPlain, unitCount, type CriterionFeedback, type GradeSpeakingHskkOutput, type GradeSpeakingIeltsOutput, type GradeSpeakingJlptOutput, type GradeSpeakingToeicOutput, type PronunciationScore, type SpeakingTaskDef, type ToneScore } from '@allingo/schemas';
import { countFillers, hskkRepeatCap, ieltsSpeakingBand, speakingConfidence, speechRate, toeicSpeakingQuestionScore, type SpeechLang } from '@allingo/scoring';
import { toneIssues, toneScores } from '../../speech/index.js';
import type { NormalizedResult, StoredError } from '../writing/writing-result.js';

/**
 * C5 – ánh xạ thuần cho chấm Speaking: phân tích giọng nói (STT + PA) → biến prompt → đầu ra AI đã validate → hàng
 * grading_results/pronunciation_scores. Transcript (lời người học) chỉ nằm trong <user_input>; band Pronunciation do server đặt
 * từ PA (prompt: model chép lại), band tổng tính lại.
 * D8: luyện nói JLPT (grade_speaking_jlpt) – thang luyện tập 0–5 (KHÔNG band IELTS, không điểm JLPT); đề có chú âm `{漢字|かな}`
 * → mọi văn bản gửi model/PA đều bỏ chú âm (rubyToPlain).
 * D8: HSKK (grade_speaking_hskk) – một câu thang 0–4 / 0–10; nhắc lại dùng câu nghe làm văn bản mẫu PA zh-CN và bị trần 2/4 khi
 * completeness < 50 (server, sau chuẩn hoá); bài nói cải thiện có pinyin (`model_answer_meta.pinyin`).
 */

export interface SpeakingPrompt {
  stem: string;
  questions?: string[];
  cue_points?: string[];
  reading_text?: string;
  info_text?: string;
  /** D8 – JLPT ứng xử tình huống: tình huống + người nghe (có chú âm) */
  situation?: string;
  listener?: string;
  /** D8 – JLPT nghe rồi kể lại / HSKK nghe nhắc lại, nghe trả lời: văn bản đoạn/câu nghe (bí mật – chỉ vào prompt chấm, không trả client) */
  listen_text?: string;
  /** D8 – HSKK 回答问题: pinyin của câu hỏi (hiển thị) */
  questions_pinyin?: string[];
  image_description?: string;
  prep_seconds?: number;
  response_seconds?: number;
  /** C7 – số câu trong đề TOEIC Speaking đầy đủ (thiếu → số đại diện của dạng câu) */
  question_number?: number;
  /** D8 – cấp của đề (catalog.questions.difficulty_target: N5…N1) – biến `level` của grade_speaking_jlpt */
  level?: string | null;
}

/**
 * D8: văn bản mẫu của đánh giá phát âm cho bài có kịch bản (đọc to): đoạn đọc BỎ chú âm – Azure/STT không hiểu `{漢字|かな}`;
 * tiếng Anh không có chú âm nên giữ nguyên. HSKK nghe nhắc lại: câu nghe (`listen_text`) – completeness của PA đo phần câu đã
 * nhắc lại (trần điểm). Bài không kịch bản → null (PA không văn bản mẫu).
 */
export function pronunciationReference(def: Pick<SpeakingTaskDef, 'scripted'>, prompt: Pick<SpeakingPrompt, 'reading_text' | 'listen_text'>): string | null {
  const text = prompt.reading_text ?? prompt.listen_text;
  return def.scripted && text ? rubyToPlain(text) : null;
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
  /**
   * D8: true khi chấm phát âm theo văn bản mẫu có sẵn (đọc to, nhắc lại, shadowing, chấm phát âm có câu mẫu). Nói tự do (văn bản
   * mẫu = bản STT) → KHÔNG báo thanh điệu: chạy thật 19/11/2026 với audio TTS chuẩn, bài nhìn tranh vẫn bị gắn 14 âm tiết "nghi sai
   * thanh" (điểm âm tiết của câu dài nói tự do nhiễu) – A440
   */
  scripted?: boolean;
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
  const issues = a && facts.scripted ? toneIssues(a.words, facts.locale) : null;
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

/** D8: cấp JLPT mặc định khi đề không gắn cấp (nội dung luyện nói đầu tiên là N3) */
const JLPT_DEFAULT_LEVEL = 'N3';
const JLPT_LEVEL_RE = /^N[1-5]$/;

/**
 * D8 – `prompt_material` của grade_speaking_jlpt theo dạng bài (mọi chữ bỏ chú âm): đọc to → `text_to_read`; tự giới thiệu → các
 * ý cần nói; tình huống → `situation` + `listener`; kể lại → `heard_text` (đoạn nghe – bí mật với người học, chỉ model thấy).
 */
export function jlptPromptMaterial(def: SpeakingTaskDef, prompt: SpeakingPrompt): Record<string, unknown> {
  const plain = (s: string | undefined) => (s ? rubyToPlain(s) : undefined);
  const material: Record<string, unknown> = { instructions: rubyToPlain(prompt.stem) };
  if (def.prompt_type === 'jlpt_read_aloud' && prompt.reading_text) material.text_to_read = plain(prompt.reading_text);
  if (def.prompt_type === 'jlpt_self_intro' && prompt.cue_points?.length) material.points_to_cover = prompt.cue_points.map((p) => rubyToPlain(p));
  if (def.prompt_type === 'jlpt_situational') {
    if (prompt.situation) material.situation = plain(prompt.situation);
    if (prompt.listener) material.listener = plain(prompt.listener);
  }
  if (def.prompt_type === 'jlpt_retell' && prompt.listen_text) material.heard_text = plain(prompt.listen_text);
  return material;
}

/**
 * D8 – `prompt_material` của grade_speaking_hskk theo phần: nhắc lại → `reference_sentence` (câu nghe), nghe trả lời →
 * `heard_question`, trả lời câu hỏi → `question_text`, nhìn tranh → `picture_description` (mô tả tranh – bí mật với người học).
 */
export function hskkPromptMaterial(def: SpeakingTaskDef, prompt: SpeakingPrompt): Record<string, unknown> {
  const material: Record<string, unknown> = { instructions: prompt.stem };
  if (def.prompt_type === 'hskk_repeat' && prompt.listen_text) material.reference_sentence = prompt.listen_text;
  if (def.prompt_type === 'hskk_listen_answer' && prompt.listen_text) material.heard_question = prompt.listen_text;
  if (def.prompt_type === 'hskk_answer_question') material.question_text = (prompt.questions ?? []).join(' ') || prompt.stem;
  if (def.prompt_type === 'hskk_describe_picture' && prompt.image_description) material.picture_description = prompt.image_description;
  return material;
}

/** D8: biến `level` của grade_speaking_hskk theo dạng câu (hskk_b_* → beginner, hskk_i_* → intermediate) */
export const hskkPromptLevel = (def: Pick<SpeakingTaskDef, 'type'>): 'beginner' | 'intermediate' => (hskkLevelOfTask(def.type) === 'hskk_intermediate' ? 'intermediate' : 'beginner');

/** Biến Handlebars cho grade_speaking_ielts / grade_speaking_toeic / grade_speaking_jlpt / grade_speaking_hskk (không PII; transcript trong <user_input>) */
export function speakingVariables(def: SpeakingTaskDef, prompt: SpeakingPrompt, facts: SpeechFacts, opts: { targetBand: number | null; pronunciationBand: number | null; level?: string | null }): Record<string, unknown> {
  const durationSec = facts.durationMs !== null ? Math.round(facts.durationMs / 100) / 10 : 0;
  if (def.ai_task === 'grade_speaking_hskk') {
    // D8: độ dài tính ở server (prompt cấm model tự đếm) – số chữ Hán (unitCount), chữ/phút, từ đệm tiếng Trung; tone_issues trong pa_summary
    const rate = speechRate(facts.transcript, facts.durationMs, 'zh');
    return {
      level: hskkPromptLevel(def),
      question_type: def.prompt_type,
      question_number: prompt.question_number ?? 1,
      time_limit_sec: prompt.response_seconds ?? def.response_sec,
      duration_sec: durationSec,
      char_count: unitCount(facts.transcript),
      chars_per_min: rate.value,
      filler_count: countFillers(facts.transcript, 'zh'),
      prompt_material: hskkPromptMaterial(def, prompt),
      pa_summary: paSummary(facts, null),
      transcript: facts.transcript,
    };
  }
  if (def.ai_task === 'grade_speaking_jlpt') {
    // D8: độ dài tính ở server (prompt cấm model tự đếm): số chữ (unitCount) và chữ/phút; từ đệm tiếng Nhật
    const rate = speechRate(facts.transcript, facts.durationMs, 'ja');
    const level = [prompt.level, opts.level].find((l): l is string => !!l && JLPT_LEVEL_RE.test(l)) ?? JLPT_DEFAULT_LEVEL;
    return {
      level,
      question_type: def.prompt_type,
      time_limit_sec: prompt.response_seconds ?? def.response_sec,
      duration_sec: durationSec,
      char_count: unitCount(facts.transcript),
      chars_per_min: rate.value,
      filler_count: countFillers(facts.transcript, 'ja'),
      prompt_material: jlptPromptMaterial(def, prompt),
      pa_summary: paSummary(facts, null),
      transcript: facts.transcript,
    };
  }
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

/**
 * D8 – luyện nói JLPT (một bài, thang 0–5 của Allingo – không phải điểm JLPT, không band IELTS): điểm nguyên trong [0, max] (không
 * có lời nói → 0, như TOEIC); nhận xét theo chiều → `feedback.dimension_notes` (hiển thị từng chiều); bài nói cải thiện: bản thường
 * → `model_answer` (thiếu → bỏ chú âm của bản ruby), bản chú âm → `model_answer_meta.ruby` (chỉ khi thật sự có nhóm `{漢字|かな}`,
 * không thì null – web hiện bản thường). Cờ too_short theo thời lượng; confidence theo STT.
 */
export function normalizeJlptSpeaking(def: SpeakingTaskDef, out: GradeSpeakingJlptOutput, facts: SpeechFacts): NormalizedResult & { connectors_used: string[] } {
  const hasSpeech = facts.transcript.trim().length > 0;
  const score = toeicSpeakingQuestionScore(out.score, def.max_score, { hasSpeech });
  const tooShort = facts.durationMs !== null && facts.durationMs < def.short_ms;
  const confidence = speakingConfidence(out.confidence, { too_short: tooShort }, facts.sttConfidence);
  const flags = { too_short: tooShort, off_topic: false, memorized_script: false, language_mismatch: false };
  const ruby = out.improved_response_ruby.trim();
  const plain = out.improved_response.trim() || (ruby ? rubyToPlain(ruby) : '');
  const notes = Object.fromEntries(Object.entries(out.dimension_notes).filter(([, v]) => v.trim().length > 0));
  return {
    rubric_code: def.rubric_code,
    overall: score,
    criterion_scores: { score },
    feedback: {
      summary: out.rationale,
      by_criterion: {},
      fix_first: null,
      requirements_met: [],
      dimension_notes: notes,
      flags,
      warnings: [...(tooShort ? ['too_short'] : []), ...(confidence === 'low' ? ['low_confidence'] : [])],
      scale: 'points',
      max_score: def.max_score,
      word_count: unitCount(facts.transcript),
      min_words: 0,
      model_overall: out.score,
    },
    errors: locate(facts.transcript, out.errors),
    model_answer: plain || null,
    model_answer_meta: { target_band: null, highlights: [], ruby: ruby && hasRuby(ruby) ? ruby : null },
    confidence,
    connectors_used: [],
  };
}

/**
 * D8 – HSKK (một câu, thang câu 0–4 / 0–10 – ƯỚC TÍNH Allingo): điểm nguyên trong [0, max] (không có lời nói → 0); câu nghe nhắc
 * lại có PA completeness < 50 → tối đa 2/4 (`hskkRepeatCap`, cảnh báo `repeat_incomplete`); nhận xét theo chiều →
 * `feedback.dimension_notes`; bài nói cải thiện → `model_answer`, pinyin → `model_answer_meta.pinyin`. Cờ too_short theo thời lượng.
 */
export function normalizeHskkSpeaking(def: SpeakingTaskDef, out: GradeSpeakingHskkOutput, facts: SpeechFacts): NormalizedResult & { connectors_used: string[] } {
  const hasSpeech = facts.transcript.trim().length > 0;
  const base = toeicSpeakingQuestionScore(out.score, def.max_score, { hasSpeech });
  const cap = def.prompt_type === 'hskk_repeat' ? hskkRepeatCap(base, facts.assessment?.completeness ?? null) : { score: base, capped: false };
  const score = cap.score;
  const tooShort = facts.durationMs !== null && facts.durationMs < def.short_ms;
  const confidence = speakingConfidence(out.confidence, { too_short: tooShort }, facts.sttConfidence);
  const flags = { too_short: tooShort, off_topic: false, memorized_script: false, language_mismatch: false, repeat_incomplete: cap.capped };
  const notes = Object.fromEntries(Object.entries(out.dimension_notes).filter(([, v]) => v.trim().length > 0));
  const pinyin = out.improved_response_pinyin.trim();
  return {
    rubric_code: def.rubric_code,
    overall: score,
    criterion_scores: { score },
    feedback: {
      summary: out.rationale,
      by_criterion: {},
      fix_first: null,
      requirements_met: [],
      dimension_notes: notes,
      flags,
      warnings: [...(cap.capped ? ['repeat_incomplete'] : []), ...(tooShort ? ['too_short'] : []), ...(confidence === 'low' ? ['low_confidence'] : [])],
      scale: 'points',
      max_score: def.max_score,
      word_count: unitCount(facts.transcript),
      min_words: 0,
      model_overall: out.score,
    },
    errors: locate(facts.transcript, out.errors),
    model_answer: out.improved_response.trim() || null,
    model_answer_meta: { target_band: null, highlights: [], pinyin: pinyin || null },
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
    tones: facts.scripted ? toneScores(a.words, facts.locale) : null,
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
