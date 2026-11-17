/**
 * Đợt 4 – quy đổi điểm JLPT / HSK (ƯỚC TÍNH của Allingo, không phải bảng chính thức JEES/CLEC – A354):
 *  - Mỗi phần tính điểm = số câu hỏi đúng / tổng câu của phần × điểm tối đa của phần (tuyến tính, làm tròn) – kỳ thi thật dùng
 *    phương pháp cân bằng độ khó (equating) nên điểm thật có thể lệch.
 *  - JLPT: N1–N3 ba phần (Kiến thức ngôn ngữ, Đọc, Nghe) mỗi phần 0–60, tổng 0–180; N4–N5 hai phần (Kiến thức ngôn ngữ + Đọc
 *    gộp 0–120, Nghe 0–60). Đỗ khi tổng ≥ điểm đỗ của cấp VÀ mọi phần ≥ điểm sàn (19; phần gộp N4–N5: 38).
 *  - HSK (2.0, cấp 1–6): cấp 1–2 Nghe + Đọc mỗi phần 0–100 (tổng 200, đỗ 120); cấp 3–6 Nghe + Đọc + Viết mỗi phần 0–100 (tổng
 *    300, đỗ 180), không có điểm sàn từng phần. HSK 7–9 (3.0) chưa có quy đổi.
 *  - Tổng và kết quả đỗ chỉ có khi đề có đủ mọi phần tính điểm của cấp; thiếu phần → `partial`.
 */

export interface PointsSectionRule {
  /** Khoá phần tính điểm (JLPT N4–N5 gộp `language_reading`) */
  key: string;
  /** Kỹ năng (registry chương trình) góp vào phần này */
  skills: readonly string[];
  max: number;
  /** Điểm sàn của phần (JLPT); null = không có (HSK) */
  min_pass: number | null;
}

export interface PointsLevelRule {
  program: 'jlpt' | 'hsk';
  level: string;
  total_max: number;
  pass_mark: number;
  sections: readonly PointsSectionRule[];
}

export const JLPT_LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'] as const;
export type JlptLevel = (typeof JLPT_LEVELS)[number];
/** Cấp HSK có quy đổi (2.0); '7-9' (3.0) chưa hỗ trợ */
export const HSK_SCORED_LEVELS = ['1', '2', '3', '4', '5', '6'] as const;
export type HskLevel = (typeof HSK_SCORED_LEVELS)[number];

const jlptSplit = (level: JlptLevel, pass: number): PointsLevelRule => ({
  program: 'jlpt',
  level,
  total_max: 180,
  pass_mark: pass,
  sections: [
    { key: 'language_knowledge', skills: ['language_knowledge'], max: 60, min_pass: 19 },
    { key: 'reading', skills: ['reading'], max: 60, min_pass: 19 },
    { key: 'listening', skills: ['listening'], max: 60, min_pass: 19 },
  ],
});
const jlptCombined = (level: JlptLevel, pass: number): PointsLevelRule => ({
  program: 'jlpt',
  level,
  total_max: 180,
  pass_mark: pass,
  sections: [
    { key: 'language_reading', skills: ['language_knowledge', 'reading'], max: 120, min_pass: 38 },
    { key: 'listening', skills: ['listening'], max: 60, min_pass: 19 },
  ],
});

export const JLPT_LEVEL_RULES: Readonly<Record<JlptLevel, PointsLevelRule>> = {
  N1: jlptSplit('N1', 100),
  N2: jlptSplit('N2', 90),
  N3: jlptSplit('N3', 95),
  N4: jlptCombined('N4', 90),
  N5: jlptCombined('N5', 80),
};

const hskTwo = (level: HskLevel): PointsLevelRule => ({
  program: 'hsk',
  level,
  total_max: 200,
  pass_mark: 120,
  sections: [
    { key: 'listening', skills: ['listening'], max: 100, min_pass: null },
    { key: 'reading', skills: ['reading'], max: 100, min_pass: null },
  ],
});
const hskThree = (level: HskLevel): PointsLevelRule => ({
  program: 'hsk',
  level,
  total_max: 300,
  pass_mark: 180,
  sections: [
    { key: 'listening', skills: ['listening'], max: 100, min_pass: null },
    { key: 'reading', skills: ['reading'], max: 100, min_pass: null },
    { key: 'writing', skills: ['writing'], max: 100, min_pass: null },
  ],
});

export const HSK_LEVEL_RULES: Readonly<Record<HskLevel, PointsLevelRule>> = {
  '1': hskTwo('1'),
  '2': hskTwo('2'),
  '3': hskThree('3'),
  '4': hskThree('4'),
  '5': hskThree('5'),
  '6': hskThree('6'),
};

/** Quy tắc quy đổi theo chương trình + cấp của đề (`catalog.test_sets.level`: 'N3', '3'…); không có → null */
export function pointsRuleFor(program: string, level: string | null | undefined): PointsLevelRule | null {
  if (!level) return null;
  if (program === 'jlpt') return (JLPT_LEVEL_RULES as Record<string, PointsLevelRule>)[level.toUpperCase()] ?? null;
  if (program === 'hsk')
    return (HSK_LEVEL_RULES as Record<string, PointsLevelRule>)[level.replace(/^hsk\s*/i, '')] ?? null;
  return null;
}

export interface PointsSectionScore {
  scaled: number;
  max: number;
  min_pass: number | null;
  /** Đạt điểm sàn của phần (null = phần không có điểm sàn) */
  meets_min: boolean | null;
  raw: { correct: number; total: number };
}

export interface PointsEstimate {
  program: 'jlpt' | 'hsk';
  level: string;
  /** Tổng khi đủ mọi phần tính điểm; thiếu phần → null */
  total: number | null;
  total_max: number;
  pass_mark: number;
  sections: Record<string, PointsSectionScore>;
  /** Đỗ (ước tính) khi đủ phần: tổng ≥ điểm đỗ và mọi phần ≥ điểm sàn; thiếu phần → null */
  passed: boolean | null;
  partial: boolean;
}

/** Điểm từng phần + tổng + đỗ/trượt từ điểm thô theo kỹ năng (số câu hỏi đúng / tổng câu – theo mục) */
export function pointsEstimate(
  rule: PointsLevelRule,
  bySkill: ReadonlyMap<string, { marks: number; max_marks: number }>,
): PointsEstimate {
  const sections: Record<string, PointsSectionScore> = {};
  for (const s of rule.sections) {
    let correct = 0;
    let total = 0;
    for (const skill of s.skills) {
      const a = bySkill.get(skill);
      if (!a || a.max_marks <= 0) continue;
      correct += a.marks;
      total += a.max_marks;
    }
    if (total <= 0) continue;
    const scaled = Math.round((Math.min(correct, total) / total) * s.max);
    sections[s.key] = {
      scaled,
      max: s.max,
      min_pass: s.min_pass,
      meets_min: s.min_pass === null ? null : scaled >= s.min_pass,
      raw: { correct, total },
    };
  }
  const complete = rule.sections.every((s) => sections[s.key] !== undefined);
  const total = complete ? Object.values(sections).reduce((x, y) => x + y.scaled, 0) : null;
  const passed =
    total === null ? null : total >= rule.pass_mark && Object.values(sections).every((s) => s.meets_min !== false);
  return {
    program: rule.program,
    level: rule.level,
    total,
    total_max: rule.total_max,
    pass_mark: rule.pass_mark,
    sections,
    passed,
    partial: !complete,
  };
}
