import { ieltsRoundOverall } from './index.js';
import { IELTS_SPEAKING_CRITERIA, type IeltsSpeakingCriteria } from './speaking.js';

/**
 * Đợt 2 – band đề IELTS đầy đủ 4 kỹ năng (ƯỚC TÍNH Allingo, không phải cách chấm chính thức của IELTS – A332):
 * - Writing: Task 2 nặng gấp đôi Task 1 – (Task 1 + 2 × Task 2) / 3, làm tròn theo quy tắc .25/.75 (`ieltsRoundOverall`);
 * - Speaking: mỗi tiêu chí (FC, LR, GRA, P) = trung bình qua các Part (làm tròn 0,5), band = trung bình 4 tiêu chí làm tròn .25/.75;
 * - Task/Part bỏ trống hoặc không chấm được tính 0 (như câu S&W – C7; câu lỗi kỹ thuật chấm lại được, S190).
 * Overall 4 kỹ năng do `scoreByProgram` (extra_bands) tính – cùng quy tắc làm tròn.
 */

const clampBand = (b: number): number => Math.min(9, Math.max(0, b));
const halfBand = (b: number): number => clampBand(Math.round(b * 2) / 2);

export function ieltsWritingTestBand(task1: number | null, task2: number | null): number {
  const t1 = halfBand(task1 ?? 0);
  const t2 = halfBand(task2 ?? 0);
  return clampBand(ieltsRoundOverall((t1 + 2 * t2) / 3));
}

const ZERO: IeltsSpeakingCriteria = { fluency_coherence: 0, lexical_resource: 0, grammatical_range_accuracy: 0, pronunciation: 0 };

/** `parts`: tiêu chí từng Part đã chấm (null = Part bỏ trống / không chấm được → 0); rỗng → band 0 */
export function ieltsSpeakingTestBand(parts: ReadonlyArray<IeltsSpeakingCriteria | null>): { criteria: IeltsSpeakingCriteria; band: number } {
  if (!parts.length) return { criteria: { ...ZERO }, band: 0 };
  const rows = parts.map((p) => p ?? ZERO);
  const criteria = Object.fromEntries(IELTS_SPEAKING_CRITERIA.map((k) => [k, halfBand(rows.reduce((t, r) => t + (r[k] ?? 0), 0) / rows.length)])) as unknown as IeltsSpeakingCriteria;
  const mean = IELTS_SPEAKING_CRITERIA.reduce((t, k) => t + criteria[k], 0) / IELTS_SPEAKING_CRITERIA.length;
  return { criteria, band: clampBand(ieltsRoundOverall(mean)) };
}

/** Tiêu chí Speaking từ `criterion_scores` của bài chấm (khoá chuẩn; thiếu/không phải số → null cả Part) */
export function ieltsSpeakingCriteriaOf(scores: unknown): IeltsSpeakingCriteria | null {
  if (!scores || typeof scores !== 'object') return null;
  const src = scores as Record<string, unknown>;
  const out: Partial<IeltsSpeakingCriteria> = {};
  for (const k of IELTS_SPEAKING_CRITERIA) {
    const v = src[k];
    const n = typeof v === 'number' ? v : v && typeof v === 'object' && typeof (v as { band?: unknown }).band === 'number' ? (v as { band: number }).band : null;
    if (n === null || !Number.isFinite(n)) return null;
    out[k] = n;
  }
  return out as IeltsSpeakingCriteria;
}
