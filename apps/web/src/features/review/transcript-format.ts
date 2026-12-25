import { transcriptHighlightSchema, type TranscriptHighlight } from '@allingo/schemas/api/attempt';
import { hasRuby, parseRuby, rubyToPlain } from '@allingo/schemas/question/ruby';

/**
 * Transcript Listening (Review / phản hồi practice): dòng theo người nói (M/W/N…, D8: 男の人 / 女 / ナレーター…), dòng đang phát
 * theo mốc thời gian `segments`, tô `evidence` (trích đoạn quyết định đáp án). D8: dòng có bản chú âm `ruby` ({漢字|かな}) – hiển
 * thị bằng RubyText, `text` luôn là văn bản thường (không bao giờ lộ ngoặc `{…|…}`). Logic thuần để kiểm thử.
 */

export interface TranscriptLine {
  speaker: string | null;
  /** Văn bản thường */
  text: string;
  /** D8: bản có chú âm `{漢字|かな}` (null khi không có) */
  ruby: string | null;
  startMs: number | null;
  endMs: number | null;
}

export type SpeakerTone = 'man' | 'woman' | 'narrator' | 'other';

export function parseTranscript(raw: unknown): TranscriptHighlight | null {
  if (!raw) return null;
  const r = transcriptHighlightSchema.safeParse(raw);
  return r.success && r.data.text.trim() ? r.data : null;
}

/** "M: Hello" / "W1: Hi" / "Narrator: …" → người nói + câu; dòng không có tiền tố → speaker null */
const SPEAKER_RE = /^\s*([A-Z][A-Za-z]{0,9}\d?|[A-Z]\d)\s*:\s+(.*)$/;
/**
 * D8: tên người nói tiếng Nhật/Trung (男の人 / 女 / ナレーター / 录音) + dấu hai chấm (toàn khổ `：` hoặc `:`), hoặc số lựa chọn
 * (問題4–5: "1：…") chỉ với `：` toàn khổ – tránh nhận nhầm giờ "10:30" của transcript tiếng Anh.
 */
const CJK_SPEAKER_RE = /^\s*(?:([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]{1,8})\s*[：:]|(\d{1,2})\s*：)\s*(.+)$/u;

function speakerOf(line: string): { speaker: string; text: string } | null {
  const m = SPEAKER_RE.exec(line);
  if (m) return { speaker: m[1]!, text: m[2]! };
  const c = CJK_SPEAKER_RE.exec(line);
  return c ? { speaker: (c[1] ?? c[2])!, text: c[3]! } : null;
}

/** Văn bản dòng → văn bản thường + bản chú âm (khi nguồn có `{…|…}`) */
function withRuby(text: string, ruby?: string | null): Pick<TranscriptLine, 'text' | 'ruby'> {
  const source = ruby && hasRuby(ruby) ? ruby : hasRuby(text) ? text : null;
  return source ? { text: rubyToPlain(source), ruby: source } : { text, ruby: null };
}

export function transcriptLines(t: Pick<TranscriptHighlight, 'text' | 'segments'>): TranscriptLine[] {
  if (t.segments?.length) return t.segments.map((s) => ({ speaker: s.speaker, ...withRuby(s.text, s.ruby), startMs: s.start_ms, endMs: s.end_ms }));
  return t.text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = speakerOf(l);
      return m ? { speaker: m.speaker, ...withRuby(m.text), startMs: null, endMs: null } : { speaker: null, ...withRuby(l), startMs: null, endMs: null };
    });
}

/** D8: ngôn ngữ của transcript cho thuộc tính `lang` (font, trình đọc màn hình): có kana → ja; chỉ chữ Hán → zh; còn lại không đặt */
export function transcriptLang(lines: readonly Pick<TranscriptLine, 'text'>[]): 'ja' | 'zh' | undefined {
  const all = lines.map((l) => l.text).join('');
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(all)) return 'ja';
  return /\p{Script=Han}/u.test(all) ? 'zh' : undefined;
}

export function hasTimings(lines: readonly TranscriptLine[]): boolean {
  return lines.some((l) => l.startMs !== null);
}

/** Dòng đang phát tại `ms`: start ≤ ms < end (thiếu end → tới start dòng kế); khoảng lặng giữa hai dòng → giữ dòng trước */
export function activeLineIndex(lines: readonly TranscriptLine[], ms: number | null): number {
  if (ms === null || ms < 0) return -1;
  let found = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (l.startMs === null) continue;
    if (l.startMs > ms) break;
    const end = l.endMs ?? lines.slice(i + 1).find((x) => x.startMs !== null)?.startMs ?? Infinity;
    found = i;
    if (ms < end) return i;
  }
  // Sau dòng cuối có mốc (audio còn vài trăm ms im lặng) → giữ dòng cuối
  return found >= 0 && lines[found]!.endMs !== null && ms - lines[found]!.endMs! > 1500 ? -1 : found;
}

export function speakerTone(speaker: string | null): SpeakerTone {
  if (!speaker) return 'other';
  // D8: tên tiếng Nhật/Trung – 男の人 / 男の学生 / 男 → nam, 女… → nữ, ナレーター / 录音 / 旁白 → người dẫn
  if (speaker.startsWith('男')) return 'man';
  if (speaker.startsWith('女')) return 'woman';
  if (/^(ナレーター|录音|旁白)/u.test(speaker)) return 'narrator';
  const s = speaker.toUpperCase();
  if (s.startsWith('N')) return 'narrator';
  if (s.startsWith('M')) return 'man';
  if (s.startsWith('W')) return 'woman';
  return 'other';
}

export interface MarkedPart {
  text: string;
  mark: boolean;
}

/** Tách `text` thành phần thường/phần tô (mọi lần xuất hiện của các `evidence`, không phân biệt hoa thường, không chồng nhau) */
export function markEvidence(text: string, evidence: readonly (string | null | undefined)[]): MarkedPart[] {
  const needles = [...new Set(evidence.map((e) => e?.trim()).filter((e): e is string => !!e && e.length >= 2))].sort((a, b) => b.length - a.length);
  if (!needles.length) return [{ text, mark: false }];
  const lower = text.toLowerCase();
  const ranges: [number, number][] = [];
  for (const n of needles) {
    const ln = n.toLowerCase();
    for (let from = 0, i = lower.indexOf(ln, from); i >= 0; from = i + ln.length, i = lower.indexOf(ln, from)) {
      const r: [number, number] = [i, i + ln.length];
      if (!ranges.some(([a, b]) => r[0] < b && a < r[1])) ranges.push(r);
    }
  }
  if (!ranges.length) return [{ text, mark: false }];
  ranges.sort((a, b) => a[0] - b[0]);
  const out: MarkedPart[] = [];
  let pos = 0;
  for (const [a, b] of ranges) {
    if (a > pos) out.push({ text: text.slice(pos, a), mark: false });
    out.push({ text: text.slice(a, b), mark: true });
    pos = b;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), mark: false });
  return out;
}

/**
 * D8: như `markEvidence` cho văn bản có chú âm `{漢字|かな}`: so khớp trên văn bản thường, các phần trả về GIỮ cú pháp chú âm
 * (hiển thị bằng RubyText); nhóm chú âm chạm vùng tô được tô nguyên nhóm (không cắt đôi chữ gốc). Không có chú âm → `markEvidence`.
 */
export function markEvidenceRuby(source: string, evidence: readonly (string | null | undefined)[]): MarkedPart[] {
  if (!hasRuby(source)) return markEvidence(source, evidence);
  // Nguyên tử: mỗi ký tự thường hoặc cả một nhóm chú âm, kèm khoảng vị trí trong văn bản thường
  const atoms: Array<{ src: string; from: number; to: number }> = [];
  let pos = 0;
  for (const seg of parseRuby(source)) {
    const items = 'base' in seg ? [{ src: `{${seg.base}|${seg.ruby}}`, len: seg.base.length }] : [...seg.text].map((ch) => ({ src: ch, len: ch.length }));
    for (const it of items) {
      atoms.push({ src: it.src, from: pos, to: pos + it.len });
      pos += it.len;
    }
  }
  const marked: Array<[number, number]> = [];
  let at = 0;
  for (const p of markEvidence(rubyToPlain(source), evidence)) {
    if (p.mark) marked.push([at, at + p.text.length]);
    at += p.text.length;
  }
  if (!marked.length) return [{ text: source, mark: false }];
  const out: MarkedPart[] = [];
  for (const a of atoms) {
    const mark = marked.some(([x, y]) => a.from < y && x < a.to);
    const last = out[out.length - 1];
    if (last && last.mark === mark) last.text += a.src;
    else out.push({ text: a.src, mark });
  }
  return out;
}
