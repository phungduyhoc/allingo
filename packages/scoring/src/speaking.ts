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

/** D8: ngôn ngữ của bài nói (tiếng Anh, Nhật, Trung) – quyết định từ đệm và đơn vị tốc độ nói */
export type SpeechLang = 'en' | 'ja' | 'zh';

/** Ranh giới "đứng riêng" cho tiếng Nhật/Trung (không có khoảng trắng giữa từ): đầu chuỗi/khoảng trắng/dấu câu */
const CJK_BEFORE = '(?<=^|[\\s、。，,.!?！？…「」『』])';
const CJK_AFTER = '(?=$|[\\s、。，,.!?！？…」』])';

/**
 * Từ đệm theo ngôn ngữ (đếm mỗi lần xuất hiện; một chuỗi lặp liền nhau tính MỘT lần):
 * - en: um, uh, er, erm, ah, hmm, mm (như trước D8).
 * - ja: えーと/えっと/えーっと/うーん/あのー luôn là từ đệm; あの, まあ, えー chỉ tính khi ĐỨNG RIÊNG (đầu câu hoặc sau dấu câu/khoảng
 *   trắng VÀ ngay sau là dấu câu/khoảng trắng/hết câu) – vì あの còn là đại từ chỉ định (あの人 "người kia"), まあまあ là "tạm được".
 * - zh: 嗯, 呃 luôn là từ đệm (cả chuỗi 嗯嗯 tính một). 那个/就是/然后 là từ thường ("那个人", "然后我们去…") nên chỉ tính khi là dạng
 *   ngập ngừng rõ ràng: LẶP liền nhau (那个那个, 就是，就是, 然后然后 – cả chuỗi lặp tính một) hoặc kéo dài bằng dấu lửng (那个…, 然后...).
 *   Một lần 那个/然后 bình thường KHÔNG tính.
 */
const FILLER_RE: Readonly<Record<SpeechLang, RegExp>> = {
  en: /\b(?:um+|uh+|uhm|erm|er|ah+|hmm+|mm+)\b/gi,
  ja: new RegExp(`えーっと|えっと|えーと|うーん|あのー+|${CJK_BEFORE}(?:あの|まあ|えー+)${CJK_AFTER}`, 'gu'),
  zh: /(那个|就是|然后)(?:[，,、\s]*\1)+|(?:那个|就是|然后)(?=…|\.{3})|嗯+|呃+/gu,
};

/** Số từ đệm trong transcript theo ngôn ngữ (mặc định tiếng Anh) – biến `filler_count` của prompt */
export function countFillers(transcript: string, lang: SpeechLang = 'en'): number {
  return transcript.match(FILLER_RE[lang])?.length ?? 0;
}

/** Đơn vị đếm tốc độ nói tiếng Nhật/Trung: mỗi chữ Hán/kana (kể cả ー, 々) một đơn vị; cụm Latin/số liền nhau một đơn vị (đồng bộ @allingo/schemas text/cjk) */
const CJK_CHAR = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー々]';
const CJK_UNIT_RE = new RegExp(`${CJK_CHAR}|(?:(?!${CJK_CHAR})[\\p{L}\\p{N}'])+`, 'gu');

/**
 * D8: tốc độ nói theo transcript và thời lượng ghi âm: tiếng Anh từ/phút (`wpm`), tiếng Nhật/Trung ký tự/phút (`cpm` – không có
 * khoảng trắng giữa từ nên đếm theo chữ); thiếu thời lượng → 0.
 */
export function speechRate(transcript: string, durationMs: number | null, lang: SpeechLang = 'en'): { unit: 'wpm' | 'cpm'; value: number } {
  const unit = lang === 'en' ? 'wpm' : 'cpm';
  if (!durationMs || durationMs <= 0) return { unit, value: 0 };
  const n = (lang === 'en' ? transcript.match(/[\p{L}\p{N}']+/gu) : transcript.match(CJK_UNIT_RE))?.length ?? 0;
  return { unit, value: Math.round((n / (durationMs / 60_000)) * 10) / 10 };
}

/** Tốc độ nói tiếng Anh (từ/phút) – biến `speech_rate_wpm`; thiếu thời lượng → 0 */
export function speechRateWpm(transcript: string, durationMs: number | null): number {
  return speechRate(transcript, durationMs, 'en').value;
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
