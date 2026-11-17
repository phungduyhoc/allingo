/**
 * Đợt 4 – kết quả JLPT/HSK (thang points – `scale` của @allingo/scoring `scoreByProgram` theo cấp đề): điểm từng phần tính điểm,
 * tổng /180 (JLPT) hoặc /200–300 (HSK), điểm đỗ + điểm sàn, đỗ/trượt ước tính (null khi đề thiếu phần). Logic thuần để kiểm thử.
 */

export interface PointsSectionView {
  key: string;
  scaled: number;
  max: number;
  minPass: number | null;
  meetsMin: boolean | null;
  correct: number;
  total: number;
}

export interface PointsView {
  program: 'jlpt' | 'hsk';
  level: string;
  total: number | null;
  totalMax: number;
  passMark: number;
  passed: boolean | null;
  partial: boolean;
  sections: PointsSectionView[];
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** `scale` JLPT/HSK đã quy đổi → view; thang khác / chưa quy đổi (đề không có cấp, HSK 7–9) → null */
export function parsePointsScale(scale: Record<string, unknown> | null | undefined): PointsView | null {
  if (!scale || scale.unit !== 'points' || scale.implemented !== true) return null;
  if (scale.program !== 'jlpt' && scale.program !== 'hsk') return null;
  const totalMax = num(scale.total_max);
  const passMark = num(scale.pass_mark);
  if (typeof scale.level !== 'string' || totalMax === null || passMark === null) return null;
  const raw = (scale.sections ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const sections: PointsSectionView[] = [];
  for (const [key, s] of Object.entries(raw)) {
    const scaled = num(s?.scaled);
    const max = num(s?.max);
    if (scaled === null || max === null) continue;
    const r = (s?.raw ?? {}) as Record<string, unknown>;
    sections.push({
      key,
      scaled,
      max,
      minPass: num(s?.min_pass),
      meetsMin: typeof s?.meets_min === 'boolean' ? s.meets_min : null,
      correct: num(r.correct) ?? 0,
      total: num(r.total) ?? 0,
    });
  }
  return {
    program: scale.program,
    level: scale.level,
    total: num(scale.total),
    totalMax,
    passMark,
    passed: typeof scale.passed === 'boolean' ? scale.passed : null,
    partial: scale.partial === true,
    sections,
  };
}

/** Nhãn cấp: JLPT "N3", HSK "HSK 3" */
export const levelLabel = (v: Pick<PointsView, 'program' | 'level'>): string =>
  v.program === 'jlpt' ? `JLPT ${v.level}` : `HSK ${v.level}`;
