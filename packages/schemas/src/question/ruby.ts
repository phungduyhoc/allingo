/**
 * Đợt 4 – chú âm trong văn bản nội dung (furigana tiếng Nhật / pinyin tiếng Trung): cú pháp `{chữ gốc|cách đọc}` – vd
 * `{図書館|としょかん}`, `{图书馆|túshūguǎn}`. Tác giả chỉ chú âm chỗ đề thật có chú âm (JLPT: chữ Hán ngoài cấp độ; HSK: phần
 * gợi ý pinyin) – chữ đang được kiểm tra cách đọc KHÔNG chú âm. Web dựng `<ruby>`; AI nhận dạng "chữ（cách đọc）"; so khớp, tìm
 * kiếm, đếm chữ dùng chữ gốc.
 */

/** `{gốc|đọc}` – gốc không chứa `{ } |` và xuống dòng (≤ 40 ký tự), cách đọc ≤ 80 ký tự; `{{id}}` (chỗ trống IELTS) không khớp */
export const RUBY_RE = /\{([^{}|\n]{1,40})\|([^{}\n]{1,80})\}/g;

export type RubySegment = { text: string } | { base: string; ruby: string };

export const hasRuby = (s: string | null | undefined): boolean => !!s && new RegExp(RUBY_RE.source).test(s);

/** Tách văn bản thành đoạn thường + đoạn có chú âm (giữ nguyên thứ tự) */
export function parseRuby(s: string): RubySegment[] {
  const out: RubySegment[] = [];
  let last = 0;
  for (const m of s.matchAll(new RegExp(RUBY_RE.source, 'g'))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    out.push({ base: m[1]!, ruby: m[2]! });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}

/** Bỏ chú âm, giữ chữ gốc – so khớp đáp án, lọc trùng, đếm chữ, TTS */
export const rubyToPlain = (s: string): string => s.replace(new RegExp(RUBY_RE.source, 'g'), '$1');

/** Chú âm trong ngoặc toàn khổ "図書館（としょかん）" – văn bản cho prompt AI */
export const rubyToParen = (s: string): string =>
  s.replace(new RegExp(RUBY_RE.source, 'g'), (_m, base: string, ruby: string) => `${base}（${ruby}）`);
