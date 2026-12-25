import type { ToneScore } from '@allingo/schemas';
import type { PronunciationWord } from './speech-provider.js';

/**
 * D8 – thanh điệu tiếng Trung (zh-CN) suy từ Pronunciation Assessment (spike 29e78ce, fixture azure-pa-zh.json):
 * Azure trả âm vị của mỗi từ là âm tiết pinyin CÓ số thanh ("mai 3"), không báo thanh người học thực sự đọc → `detected` = null.
 * Đọc sai CHỈ thanh (卖 mài thay 买 mǎi) làm điểm âm tiết tụt (100 → 68) mà không có ErrorType → "nghi sai thanh" = âm tiết điểm
 * thấp. Đọc khác âm tiết / bỏ chữ → ErrorType Omission ở từ đó và âm tiết kề bên cũng tụt (~69) → không phải lỗi thanh.
 * Tiếng Nhật (ja-JP): tên âm vị rỗng, không có trọng âm cao độ → không có dữ liệu thanh (null).
 */

/** Ngưỡng điểm âm tiết (0–100) dưới đó coi là nghi sai thanh */
export const TONE_ISSUE_THRESHOLD = 75;

/** ErrorType làm lệch căn chỉnh: từ đó và các từ kề bên không xét lỗi thanh */
const MISALIGNED_ERRORS = new Set(['Omission', 'Insertion']);

/** Âm tiết pinyin + số thanh của Azure ("mai 3", "lv 4", "de 5"); 0 cũng coi là thanh nhẹ (5) */
const PINYIN_TONE_RE = /^([a-zü:]+)\s*([0-5])$/i;

export function parsePinyinPhoneme(phoneme: string): { syllable: string; tone: number } | null {
  const m = PINYIN_TONE_RE.exec(phoneme.trim());
  if (!m) return null;
  const tone = Number(m[2]);
  return { syllable: m[1]!.toLowerCase(), tone: tone === 0 ? 5 : tone };
}

/** Một âm tiết nghi sai thanh (gọn – biến `pa_summary.tone_issues` của prompt chấm nói) */
export interface ToneIssue {
  word: string;
  syllable: string;
  expected: number;
  score: number;
}

const isZh = (locale: string | null | undefined): boolean => locale === 'zh-CN';

/** `tones` của PronunciationScore / learn.pronunciation_scores: mọi âm tiết có số thanh theo thứ tự từ; locale khác zh-CN → null */
export function toneScores(words: readonly PronunciationWord[], locale: string | null | undefined): ToneScore[] | null {
  if (!isZh(locale)) return null;
  const out: ToneScore[] = [];
  for (const w of words) {
    for (const p of w.phonemes ?? []) {
      const parsed = parsePinyinPhoneme(p.phoneme);
      if (parsed) out.push({ syllable: parsed.syllable, expected: parsed.tone, detected: null, score: p.accuracy });
    }
  }
  return out;
}

/**
 * Âm tiết nghi sai thanh: điểm < TONE_ISSUE_THRESHOLD, LOẠI âm tiết thuộc từ có ErrorType Omission/Insertion và từ liền kề ngay
 * trước/sau từ đó (điểm tụt do lệch căn chỉnh, không phải do thanh). Locale khác zh-CN → null.
 */
export function toneIssues(words: readonly PronunciationWord[], locale: string | null | undefined): ToneIssue[] | null {
  if (!isZh(locale)) return null;
  const misaligned = words.map((w) => MISALIGNED_ERRORS.has(w.errorType));
  const out: ToneIssue[] = [];
  words.forEach((w, i) => {
    if (misaligned[i] || misaligned[i - 1] || misaligned[i + 1]) return;
    for (const p of w.phonemes ?? []) {
      const parsed = parsePinyinPhoneme(p.phoneme);
      if (parsed && p.accuracy < TONE_ISSUE_THRESHOLD)
        out.push({ word: w.word, syllable: parsed.syllable, expected: parsed.tone, score: p.accuracy });
    }
  });
  return out;
}
