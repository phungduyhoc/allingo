import type { PronunciationScore } from '@allingo/schemas/api/speech';
import { markPinyin } from '@allingo/schemas/text/cjk';

/**
 * D8 – hiển thị điểm phát âm tiếng Nhật/Trung (thuần, có test): bố cục theo chữ (không khoảng cách giữa các chữ) và thanh điệu
 * tiếng Trung ghép từ dữ liệu `tones` của server (âm tiết pinyin + thanh theo văn bản mẫu, điểm âm tiết). "Nghi sai thanh" = âm tiết
 * điểm < 75 và từ đó/từ kề bên không bị bỏ/thêm (Omission/Insertion – lệch căn chỉnh làm tụt điểm, không phải lỗi thanh) – cùng quy
 * tắc với server (apps/api speech/tones.ts, A414). Tiếng Nhật chỉ có điểm theo từ (không thanh/trọng âm).
 */

/** Ngưỡng điểm âm tiết (0–100) dưới đó coi là nghi sai thanh – đồng bộ TONE_ISSUE_THRESHOLD của API */
export const TONE_SUSPECT_THRESHOLD = 75;

export type SpeechLanguage = 'en' | 'ja' | 'zh';

const MISALIGNED = new Set(['Omission', 'Insertion']);
const PINYIN_PHONEME = /^([a-zü:]+)\s*([0-5])$/i;
const HAN = /\p{Script=Han}/u;

export interface CharTone {
  /** Âm tiết pinyin có dấu (vd mǎi) */
  pinyin: string;
  /** Thanh theo văn bản mẫu (1–4, 5 = thanh nhẹ) */
  expected: number;
  score: number;
  /** Nghi sai thanh */
  suspect: boolean;
}

export interface CharCell {
  char: string;
  tone: CharTone | null;
}

/** Ngôn ngữ hiển thị của bảng điểm: ưu tiên ngôn ngữ của đề/bộ câu; có `tones` → tiếng Trung; mặc định tiếng Anh */
export function pronLanguage(score: Pick<PronunciationScore, 'tones'>, language?: string | null): SpeechLanguage {
  if (language === 'ja' || language === 'zh' || language === 'en') return language;
  return score.tones?.length ? 'zh' : 'en';
}

/**
 * Ghép `tones` (thứ tự theo từ: mỗi âm vị pinyin hợp lệ của từ là một âm tiết) vào từng chữ Hán của từ. Từ có số chữ Hán khác số
 * âm tiết (Azure gộp/tách lạ) → gán lần lượt tới khi hết. Không có `tones` → null.
 */
export function toneCells(score: Pick<PronunciationScore, 'words' | 'tones'>): CharCell[][] | null {
  const tones = score.tones;
  if (!tones?.length) return null;
  const misaligned = score.words.map((w) => MISALIGNED.has(w.error_type ?? ''));
  let pos = 0;
  return score.words.map((w, i) => {
    const count = w.phonemes.filter((p) => PINYIN_PHONEME.test(p.p.trim())).length;
    const syllables = tones.slice(pos, pos + count);
    pos += count;
    const skip = misaligned[i] || misaligned[i - 1] || misaligned[i + 1];
    let k = 0;
    return [...w.word].map((char) => {
      const t = HAN.test(char) ? syllables[k++] : undefined;
      return { char, tone: t ? { pinyin: markPinyin(t.syllable, t.expected), expected: t.expected, score: t.score, suspect: !skip && t.score < TONE_SUSPECT_THRESHOLD } : null };
    });
  });
}

/** Số âm tiết nghi sai thanh (tóm tắt trên bảng điểm) */
export const suspectCount = (cells: CharCell[][] | null): number => (cells ?? []).flat().filter((c) => c.tone?.suspect).length;
