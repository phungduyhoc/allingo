import { isHskkLevel, type HskkLevelCode, type HskkSectionCode } from '../program/registry.js';
import { unitCount } from '../text/cjk.js';
import { hskkLevelOfTask } from './speech.js';
import { toeicSwStepTotalSec, toeicSwWindows, type ToeicSwDraft, type ToeicSwStep } from './toeic-sw.js';

/**
 * D8 – đề HSKK (kỳ thi nói HSK) Sơ cấp / Trung cấp ĐẦY ĐỦ làm ở Exam Mode theo cơ chế bước của C7 (`sw_format.kind = hskk`):
 * mỗi câu là một bước – NGHE (audio của chính câu, phát một lần: nghe nhắc lại / nghe trả lời) → CHUẨN BỊ (trả lời câu hỏi, nhìn
 * tranh) → NÓI; chỉ đi tiếp, bước khoá khi sang bước sau hoặc quá hạn + dung sai (409 `section_locked`). Sau khi nộp mỗi câu được
 * chấm như bài luyện lẻ (grade_speaking_hskk) rồi quy đổi 0–100 + đạt ≥ 60 (@allingo/scoring `hskkScaled` – ƯỚC TÍNH Allingo).
 * Thời gian là ước tính của Allingo theo mô tả công khai của HSKK (A428), không phải quy chế chính thức.
 */

/** Đồng hồ mặc định từng phần thi theo cấp: `listen` = có pha nghe audio của câu; prep/response (giây) khi nội dung không đặt */
export const HSKK_TIMING: Readonly<Record<HskkLevelCode, Partial<Record<HskkSectionCode, { listen: boolean; prep_sec: number; response_sec: number }>>>> = {
  hskk_beginner: {
    hskk_repeat: { listen: true, prep_sec: 0, response_sec: 10 },
    hskk_listen_answer: { listen: true, prep_sec: 0, response_sec: 12 },
    hskk_answer_question: { listen: false, prep_sec: 90, response_sec: 90 },
  },
  hskk_intermediate: {
    hskk_repeat: { listen: true, prep_sec: 0, response_sec: 15 },
    hskk_describe_picture: { listen: false, prep_sec: 120, response_sec: 120 },
    hskk_answer_question: { listen: false, prep_sec: 120, response_sec: 120 },
  },
};

/** Dung sai sau hạn bước (tải ghi âm lên) – server vẫn nhận đáp án của bước trong khoảng này */
export const HSKK_GRACE_SEC = 30;
/** Pha nghe = thời lượng audio + đệm (giây) – audio bắt đầu phát trễ, người học định thần trước khi nói */
export const HSKK_LISTEN_PAD_SEC = 1;
/** Audio chưa sinh (seed:media chưa chạy) → ước tính 0,3 s/chữ + 2 s (câu HSKK 5–25 chữ ≈ 4–10 s) */
export const HSKK_LISTEN_SEC_PER_CHAR = 0.3;
export const HSKK_LISTEN_BASE_SEC = 2;
/** Không có cả audio lẫn câu nghe → pha nghe mặc định */
export const HSKK_LISTEN_FALLBACK_SEC = 6;
/** Exam Mode: URL audio của bước còn được cấp tới hết pha nghe + khoảng này (tải lại trang / mạng chậm) – sau đó không cấp lại */
export const HSKK_LISTEN_WINDOW_GRACE_SEC = 10;

export interface HskkPlanItem {
  question_id: string;
  section_code: string;
  content: { type: string; task_type?: string; prep_seconds?: number; response_seconds?: number; question_number?: number; listen_seconds?: number; listen_text?: string; media?: { audio_asset_id?: string } };
  /** Thời lượng audio của câu (catalog.media_assets.duration_ms) – null khi chưa sinh */
  audio_ms?: number | null;
}

/** Cấp HSKK chung của mọi câu (theo dạng câu `hskk_b_*` / `hskk_i_*`); trộn cấp / có câu không phải HSKK → null */
export function hskkLevelOfItems(items: readonly Pick<HskkPlanItem, 'content'>[]): HskkLevelCode | null {
  if (items.length === 0) return null;
  const levels = new Set(items.map((i) => (i.content.type === 'speaking' ? hskkLevelOfTask(i.content.task_type) : null)));
  if (levels.size !== 1 || levels.has(null)) return null;
  return [...levels][0]!;
}

/** Giây của pha nghe: `listen_seconds` của nội dung → thời lượng audio + đệm → ước tính theo độ dài câu nghe → mặc định */
export function hskkListenSec(item: Pick<HskkPlanItem, 'content' | 'audio_ms'>): number {
  if (item.content.listen_seconds && item.content.listen_seconds > 0) return item.content.listen_seconds;
  if (item.audio_ms && item.audio_ms > 0) return Math.ceil(item.audio_ms / 1000) + HSKK_LISTEN_PAD_SEC;
  if (item.content.listen_text) return Math.ceil(unitCount(item.content.listen_text) * HSKK_LISTEN_SEC_PER_CHAR + HSKK_LISTEN_BASE_SEC);
  return HSKK_LISTEN_FALLBACK_SEC;
}

/**
 * Kế hoạch bước của đề HSKK theo thứ tự câu trong đề. null khi đề không thuần HSKK một cấp (đề HSK 1–6, đề trộn, cấp không khớp)
 * – test engine chạy luồng thường. Bước `s<n>` (n = `content.question_number`, thiếu → thứ tự trong đề): `listen_sec` chỉ ở phần
 * nghe nhắc lại/nghe trả lời; chuẩn bị/nói lấy từ nội dung (`prep_seconds` > 0, `response_seconds`), thiếu → HSKK_TIMING.
 */
export function hskkPlan(level: string | null, items: readonly HskkPlanItem[]): { skill: 'speaking'; level: HskkLevelCode; steps: ToeicSwStep[] } | null {
  const lv = hskkLevelOfItems(items);
  if (!lv || (level !== null && level !== lv) || !isHskkLevel(lv)) return null;
  const timing = HSKK_TIMING[lv];
  const steps: ToeicSwStep[] = [];
  for (const [i, it] of items.entries()) {
    const t = timing[it.section_code as HskkSectionCode];
    if (!t) return null;
    const number = it.content.question_number ?? i + 1;
    steps.push({
      key: `s${number}`,
      section_code: it.section_code,
      question_ids: [it.question_id],
      numbers: [number],
      skill: 'speaking',
      read_sec: 0,
      listen_sec: t.listen ? hskkListenSec(it) : 0,
      prep_sec: it.content.prep_seconds && it.content.prep_seconds > 0 ? it.content.prep_seconds : t.prep_sec,
      response_sec: it.content.response_seconds ?? t.response_sec,
    });
  }
  // Số câu trùng (nội dung lỗi) → khoá bước trùng nhau, không chạy theo bước
  if (new Set(steps.map((s) => s.key)).size !== steps.length) return null;
  return { skill: 'speaking', level: lv, steps };
}

/** Audio pha nghe của từng bước (khoá bước → asset id) – lưu ở draft, không trả client */
export function hskkListenAssets(steps: readonly ToeicSwStep[], items: readonly HskkPlanItem[]): Record<string, string[]> {
  const byQ = new Map(items.map((i) => [i.question_id, i.content.media?.audio_asset_id]));
  const out: Record<string, string[]> = {};
  for (const s of steps) {
    if (s.listen_sec <= 0) continue;
    const ids = s.question_ids.map((q) => byQ.get(q)).filter((x): x is string => !!x);
    if (ids.length) out[s.key] = ids;
  }
  return out;
}

/**
 * Exam Mode – asset audio KHÔNG được cấp URL lúc `nowMs` (nghe một lần): mọi audio pha nghe trừ audio của bước đã bắt đầu và còn
 * trong cửa sổ nghe (bắt đầu bước → hết pha nghe + HSKK_LISTEN_WINDOW_GRACE_SEC). Bước chưa tới cũng bị giữ (không nghe trước).
 */
export function hskkWithheldAudio(draft: Pick<ToeicSwDraft, 'steps' | 'started_at' | 'grace_sec' | 'listen_assets'>, firstStart: string | Date | null, nowMs: number): Set<string> {
  const out = new Set<string>();
  const assets = draft.listen_assets ?? {};
  if (!Object.keys(assets).length) return out;
  const w = toeicSwWindows(draft, firstStart, nowMs);
  draft.steps.forEach((s, i) => {
    const ids = assets[s.key];
    if (!ids?.length) return;
    const started = w.steps[i]!.started_at;
    const open = !!started && !w.steps[i]!.locked && nowMs <= Date.parse(started) + (s.read_sec + s.listen_sec + HSKK_LISTEN_WINDOW_GRACE_SEC) * 1000;
    if (!open) for (const id of ids) out.add(id);
  });
  return out;
}

/** Tổng thời gian các bước HSKK (giây) – kiểm nhanh cho seed (`duration_sec` của đề ≥ giá trị này) */
export const hskkPlanTotalSec = (steps: readonly ToeicSwStep[]): number => steps.reduce((t, s) => t + toeicSwStepTotalSec(s), 0);
