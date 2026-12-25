/**
 * Văn bản tiếng Nhật/Trung (không cách từ): nhận diện chữ Hán/kana, tách đơn vị nói (mỗi chữ một đơn vị), chuẩn hoá kana.
 * Dùng chung: chấm chép chính tả (question/grade.ts), pipeline giọng nói (đếm đơn vị, độ phủ văn bản mẫu, ghép transcript – D8).
 */

/** Chữ Hán / hiragana / katakana (không gồm dấu câu CJK như 。、「」 – các dấu này thuộc Script=Common) */
export const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** Đợt 4: chữ Hán / kana – mỗi ký tự một token (tiếng Nhật/Trung không cách từ); cụm Latin/số vẫn theo khoảng trắng */
export const CJK_TOKEN_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]+/gu;

/** Một ký tự CJK đứng riêng (kể cả trường âm ー và lặp chữ 々) */
const CJK_UNIT_RE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]$/u;
const HAS_WORD_CHAR_RE = /[\p{L}\p{N}]/u;
const EDGE_NON_WORD_RE = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/** Tách token theo CJK_TOKEN_RE (mỗi chữ Hán/kana một token, cụm còn lại theo khoảng trắng), bỏ token rỗng */
export function cjkTokens(text: string): string[] {
  return (text.match(CJK_TOKEN_RE) ?? []).map((x) => x.trim()).filter(Boolean);
}

/** Văn bản có ít nhất một chữ Hán/kana */
export function isCjk(text: string | null | undefined): boolean {
  return !!text && CJK_RE.test(text);
}

/**
 * Đơn vị nói của văn bản (NFKC): chữ Hán/kana → mỗi ký tự một đơn vị; chữ viết khác → mỗi từ (theo khoảng trắng) một đơn vị,
 * bỏ dấu câu ở hai đầu; token chỉ gồm dấu câu/ký hiệu bị bỏ. Tiếng Anh: số đơn vị = số cụm cách nhau bởi khoảng trắng có chữ/số
 * (như cách đếm `split(/\s+/)` trước D8 – transcript STT không có cụm chỉ gồm dấu câu).
 */
export function spokenUnits(text: string | null | undefined): string[] {
  if (!text) return [];
  const out: string[] = [];
  for (const chunk of text.normalize('NFKC').split(/\s+/)) {
    if (!chunk) continue;
    const parts = CJK_RE.test(chunk) ? cjkTokens(chunk) : [chunk];
    for (const p of parts) {
      if (CJK_UNIT_RE.test(p)) out.push(p);
      else if (HAS_WORD_CHAR_RE.test(p)) out.push(p.replace(EDGE_NON_WORD_RE, ''));
    }
  }
  return out;
}

/** Số đơn vị nói (từ với tiếng Anh, ký tự với tiếng Nhật/Trung) – word_count của bài nói */
export function unitCount(text: string | null | undefined): number {
  return spokenUnits(text).length;
}

/**
 * Ghép các đoạn lời nói (transcript nhiều đoạn STT): văn bản tiếng Nhật/Trung không chèn khoảng trắng giữa các đoạn
 * (để vị trí trích dẫn lỗi khớp với transcript đã chấm); văn bản khác nối bằng một khoảng trắng như trước. Bỏ đoạn rỗng.
 */
export function joinSpoken(parts: readonly string[]): string {
  const xs = parts.filter(Boolean);
  return xs.join(xs.some((p) => isCjk(p)) ? '' : ' ');
}

/** Katakana → hiragana (ァ–ヶ → ぁ–ゖ, ヽヾ → ゝゞ); trường âm ー và ký tự khác giữ nguyên */
export function kataToHira(text: string): string {
  return text.replace(/[ァ-ヶヽヾ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

/** So khớp cách đọc kana: NFKC (katakana nửa độ rộng → đủ độ rộng) → hiragana → bỏ khoảng trắng, dấu câu, ký hiệu */
export function normalizeKana(text: string): string {
  return kataToHira(text.normalize('NFKC')).replace(/[\s\p{P}\p{S}]/gu, '');
}

/** Dấu thanh pinyin (combining): 1 ¯, 2 ´, 3 ˇ, 4 ` – thanh nhẹ (5/0) không dấu */
const TONE_COMBINING = ['', '̄', '́', '̌', '̀'] as const;

/**
 * D8: âm tiết pinyin không dấu + số thanh (dạng Azure "mai 3" / ToneScore) → pinyin có dấu ("mǎi"). `v`/`u:` = ü. Quy tắc đặt dấu:
 * a/e nhận dấu; "ou" → o; còn lại nguyên âm cuối (iu → u, ui → i). Thanh nhẹ/không hợp lệ → không dấu.
 */
export function markPinyin(syllable: string, tone: number): string {
  const s = syllable.toLowerCase().replace(/u:|v/g, 'ü');
  const mark = TONE_COMBINING[tone >= 1 && tone <= 4 ? tone : 0];
  if (!mark) return s;
  const at = s.search(/[ae]/) >= 0 ? s.search(/[ae]/) : s.includes('ou') ? s.indexOf('o') : Math.max(...[...'iouü'].map((v) => s.lastIndexOf(v)));
  if (at < 0) return s;
  return `${s.slice(0, at + 1)}${mark}${s.slice(at + 1)}`.normalize('NFC');
}
