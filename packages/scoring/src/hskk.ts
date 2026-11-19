/**
 * D8 – quy đổi điểm đề HSKK (kỳ thi nói HSK) Sơ cấp / Trung cấp: thang 0–100 (số nguyên), đạt khi ≥ 60. ƯỚC TÍNH CỦA ALLINGO – cách
 * chấm từng câu của HSKK không công bố; điểm câu do AI chấm theo rubric (grade_speaking_hskk), điểm đề = tổng có trọng số theo
 * phần (tỷ lệ điểm của phần × trọng số), không phải thang chính thức. UI luôn ghi "ước tính" (A428).
 *
 * Trọng số (tổng 100): Sơ cấp nghe nhắc lại 30 · nghe trả lời 30 · trả lời câu hỏi 40; Trung cấp nghe nhắc lại 30 · nhìn tranh
 * nói 35 · trả lời câu hỏi 35. Câu bỏ trống / không chấm được tính 0 điểm và được đếm vào `ungraded` (cờ cho UI).
 */

export type HskkScoringLevel = 'hskk_beginner' | 'hskk_intermediate';

export const HSKK_SCALE_MAX = 100;
export const HSKK_PASS_MARK = 60;

export const HSKK_PART_WEIGHTS: Readonly<Record<HskkScoringLevel, Readonly<Record<string, number>>>> = {
  hskk_beginner: { hskk_repeat: 30, hskk_listen_answer: 30, hskk_answer_question: 40 },
  hskk_intermediate: { hskk_repeat: 30, hskk_describe_picture: 35, hskk_answer_question: 35 },
};

/**
 * Trần điểm câu nghe nhắc lại (server, áp SAU khi chuẩn hoá đầu ra AI): độ đầy đủ của đánh giá phát âm so với câu mẫu
 * (`completeness`, 0–100) < 50 – người học nói chưa được nửa câu – thì câu tối đa 2/4, dù transcript STT trông trôi chảy
 * (STT có thể "đoán" thêm chữ). completeness null (không có PA) → không áp trần.
 */
export const HSKK_REPEAT_COMPLETENESS_MIN = 50;
export const HSKK_REPEAT_CAP = 2;

export function hskkRepeatCap(score: number, completeness: number | null | undefined): { score: number; capped: boolean } {
  if (completeness === null || completeness === undefined || !Number.isFinite(completeness) || completeness >= HSKK_REPEAT_COMPLETENESS_MIN) return { score, capped: false };
  return score > HSKK_REPEAT_CAP ? { score: HSKK_REPEAT_CAP, capped: true } : { score, capped: false };
}

export interface HskkScoreItem {
  section_code: string;
  /** Điểm câu (thang câu); null = chưa/không chấm được */
  score: number | null;
  max_score: number;
  /** graded: có điểm AI; failed / unanswered: 0 điểm, đếm `ungraded`; pending: chưa xong (coi như 0 – caller chỉ gọi khi đã xong) */
  status: 'graded' | 'failed' | 'unanswered' | 'pending';
}

export interface HskkPartScore {
  section_code: string;
  weight: number;
  raw: number;
  raw_max: number;
  /** share × weight, làm tròn 2 chữ số thập phân */
  points: number;
  graded: number;
  ungraded: number;
  total: number;
}

export interface HskkScaledResult {
  /** 0–100, số nguyên */
  total: number;
  passed: boolean;
  pass_mark: number;
  scale_max: number;
  estimated: true;
  parts: HskkPartScore[];
  /** Số câu bỏ trống / không chấm được (tính 0 điểm) */
  ungraded: number;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Điểm đề HSKK 0–100: mỗi phần share = Σ điểm câu / Σ điểm tối đa (kẹp 0..1), điểm phần = share × trọng số; tổng = làm tròn Σ điểm
 * phần (chuẩn hoá theo tổng trọng số các phần CÓ trong đề – đề đầy đủ = 100; đề thiếu phần không bị trừ oan). Phần lạ (không có
 * trọng số) bị bỏ qua. Không có phần hợp lệ → 0, chưa đạt.
 */
export function hskkScaled(level: HskkScoringLevel, items: readonly HskkScoreItem[]): HskkScaledResult {
  const weights = HSKK_PART_WEIGHTS[level];
  const parts: HskkPartScore[] = [];
  for (const [code, weight] of Object.entries(weights)) {
    const its = items.filter((i) => i.section_code === code);
    if (!its.length) continue;
    const raw = its.reduce((t, i) => t + (i.status === 'graded' ? Math.min(i.max_score, Math.max(0, i.score ?? 0)) : 0), 0);
    const rawMax = its.reduce((t, i) => t + Math.max(0, i.max_score), 0);
    const share = rawMax > 0 ? Math.min(1, Math.max(0, raw / rawMax)) : 0;
    const graded = its.filter((i) => i.status === 'graded').length;
    parts.push({ section_code: code, weight, raw, raw_max: rawMax, points: round2(share * weight), graded, ungraded: its.length - graded, total: its.length });
  }
  const weightSum = parts.reduce((t, p) => t + p.weight, 0);
  const exact = weightSum > 0 ? parts.reduce((t, p) => t + (p.raw_max > 0 ? (p.raw / p.raw_max) * p.weight : 0), 0) * (HSKK_SCALE_MAX / weightSum) : 0;
  const total = Math.min(HSKK_SCALE_MAX, Math.max(0, Math.round(exact + 1e-9)));
  return { total, passed: total >= HSKK_PASS_MARK, pass_mark: HSKK_PASS_MARK, scale_max: HSKK_SCALE_MAX, estimated: true, parts, ungraded: parts.reduce((t, p) => t + p.ungraded, 0) };
}

export const isHskkScoringLevel = (v: unknown): v is HskkScoringLevel => v === 'hskk_beginner' || v === 'hskk_intermediate';
