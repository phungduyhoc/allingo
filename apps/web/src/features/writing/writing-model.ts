import type { ErrorSpan } from '@allingo/schemas/api/writing';

/**
 * C4 – logic thuần của giao diện Writing (không React, có test): nháp localStorage, cắt bài thành đoạn tô sáng lỗi,
 * tô cụm trong bài mẫu, đồng hồ luyện tập.
 */

/** Đợt 1 – dạng bài có ô "Dàn ý của tôi" (bài luận/thư/biểu đồ; câu tả tranh TOEIC Q1–5 và e-mail ngắn không cần) */
export const OUTLINE_TASK_TYPES: readonly string[] = ['ielts_task1_academic', 'ielts_task1_general', 'ielts_task2', 'toeic_w_q8'];
export const OUTLINE_MAX_POINTS = 6;

export interface OutlineDraft {
  thesis: string;
  main_points: string[];
  conclusion: string;
}
export const emptyOutline = (): OutlineDraft => ({ thesis: '', main_points: ['', ''], conclusion: '' });

export interface WritingDraft {
  text: string;
  /** Đợt 1 – dàn ý của tôi (tuỳ chọn; nháp cũ không có) */
  outline?: OutlineDraft;
  /** Mốc bắt đầu tính giờ (ms) – null khi chưa bắt đầu */
  started_at: number | null;
  /** Idempotency-Key ổn định cho lần nộp của nháp này (đổi khi nội dung đổi sau lần nộp lỗi 409) */
  idem_key: string;
  updated_at: number;
}

const PREFIX = 'allingo:writing-draft:';
export const draftKey = (questionVersionId: string, redoOf?: string | null) => `${PREFIX}${questionVersionId}${redoOf ? `:redo:${redoOf}` : ''}`;

/** Đợt 1 – dàn ý trong nháp localStorage (dữ liệu cũ/hỏng → bỏ qua) */
function outlineOf(o: unknown): OutlineDraft | undefined {
  if (!o || typeof o !== 'object') return undefined;
  const x = o as Partial<OutlineDraft>;
  const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 300) : '');
  const points = Array.isArray(x.main_points) ? x.main_points.slice(0, OUTLINE_MAX_POINTS).map(str) : [];
  return { thesis: str(x.thesis), main_points: points.length ? points : ['', ''], conclusion: str(x.conclusion) };
}

export function loadDraft(key: string, storage: Pick<Storage, 'getItem'> | null = safeStorage()): WritingDraft | null {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<WritingDraft>;
    if (typeof d.text !== 'string' || typeof d.idem_key !== 'string') return null;
    return { text: d.text, ...(outlineOf(d.outline) ? { outline: outlineOf(d.outline) } : {}), started_at: typeof d.started_at === 'number' ? d.started_at : null, idem_key: d.idem_key, updated_at: typeof d.updated_at === 'number' ? d.updated_at : 0 };
  } catch {
    return null;
  }
}

export function saveDraft(key: string, draft: WritingDraft, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    storage?.setItem(key, JSON.stringify(draft));
  } catch {
    // Hết dung lượng / chế độ riêng tư – bỏ qua (nháp chỉ là tiện ích)
  }
}

export function clearDraft(key: string, storage: Pick<Storage, 'removeItem'> | null = safeStorage()): void {
  try {
    storage?.removeItem(key);
  } catch {
    // bỏ qua
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export interface EssaySegment {
  text: string;
  /** Lỗi được tô (null = đoạn thường) */
  error: ErrorSpan | null;
}

/**
 * Cắt bài thành đoạn theo `span` của lỗi (bỏ lỗi không định vị được / chồng lấn / ngoài biên) – thứ tự theo vị trí.
 */
export function essaySegments(text: string, errors: readonly ErrorSpan[]): EssaySegment[] {
  const spans = errors
    .filter((e): e is ErrorSpan & { span: [number, number] } => !!e.span && e.span[0] >= 0 && e.span[1] <= text.length && e.span[1] > e.span[0])
    .sort((a, b) => a.span[0] - b.span[0] || b.span[1] - a.span[1]);
  const out: EssaySegment[] = [];
  let cursor = 0;
  for (const e of spans) {
    if (e.span[0] < cursor) continue;
    if (e.span[0] > cursor) out.push({ text: text.slice(cursor, e.span[0]), error: null });
    out.push({ text: text.slice(e.span[0], e.span[1]), error: e });
    cursor = e.span[1];
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor), error: null });
  return out;
}

/** Tô các cụm (không phân biệt hoa thường, cụm dài trước) trong bài mẫu → đoạn { text, phrase } */
export function highlightPhrases(text: string, phrases: readonly string[]): Array<{ text: string; phrase: string | null }> {
  const list = [...new Set(phrases.map((p) => p.trim()).filter((p) => p.length > 1))].sort((a, b) => b.length - a.length);
  if (!list.length || !text) return [{ text, phrase: null }];
  const lower = text.toLowerCase();
  const marks: Array<[number, number, string]> = [];
  for (const p of list) {
    const lp = p.toLowerCase();
    for (let from = 0; ; ) {
      const i = lower.indexOf(lp, from);
      if (i < 0) break;
      if (!marks.some(([s, e]) => i < e && i + lp.length > s)) marks.push([i, i + lp.length, p]);
      from = i + lp.length;
    }
  }
  marks.sort((a, b) => a[0] - b[0]);
  const out: Array<{ text: string; phrase: string | null }> = [];
  let cursor = 0;
  for (const [s, e, p] of marks) {
    if (s > cursor) out.push({ text: text.slice(cursor, s), phrase: null });
    out.push({ text: text.slice(s, e), phrase: p });
    cursor = e;
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor), phrase: null });
  return out;
}

/** Thời gian còn lại (ms) của đồng hồ luyện tập; chưa bắt đầu → null */
export function practiceRemaining(startedAt: number | null, limitSec: number, now: number = Date.now()): number | null {
  if (startedAt === null) return null;
  // `now` của component có thể cũ hơn mốc bắt đầu (bắt đầu giữa hai nhịp đồng hồ) → không vượt quá thời lượng
  return Math.min(limitSec * 1000, limitSec * 1000 - (now - startedAt));
}

/** Hiển thị điểm: band một chữ số thập phân ("6.0"), TOEIC "n/max" */
export function formatWritingScore(score: number | null | undefined, scale: 'band' | 'points', max: number): string {
  if (score === null || score === undefined) return '—';
  return scale === 'band' ? score.toFixed(1) : `${score}/${max}`;
}
