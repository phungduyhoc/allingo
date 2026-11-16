/**
 * C7 – quy đổi đề TOEIC Speaking / Writing đầy đủ sang thang 0–200 (bước 10) và mức năng lực – theo
 * `scoring_rules.toeic_speaking_scaled` / `toeic_writing_scaled` (docs/spec/allingo-prompts.yaml). ĐÂY LÀ ƯỚC TÍNH của Allingo
 * (tỷ lệ tuyến tính theo điểm thô), không phải bảng quy đổi của ETS – giao diện luôn ghi "ước tính".
 */

export type ToeicSwSkill = 'speaking' | 'writing';

/** Điểm thô tối đa của đề đầy đủ: Speaking Q1–2 (2×3) + Q3–4 (2×3) + Q5–7 (3×3) + Q8–10 (3×3) + Q11 (5); Writing Q1–5 (5×3) + Q6–7 (2×4) + Q8 (5) */
export const TOEIC_SW_RAW_MAX: Readonly<Record<ToeicSwSkill, number>> = { speaking: 35, writing: 28 };

/** Mức năng lực cao nhất: Speaking 1–8 (bảng spec), Writing 1–9 (A297) */
export const TOEIC_SW_LEVEL_MAX: Readonly<Record<ToeicSwSkill, number>> = { speaking: 8, writing: 9 };

/** Ngưỡng điểm quy đổi THẤP NHẤT của từng mức (tăng dần) – mức = vị trí ngưỡng lớn nhất ≤ điểm, đánh số từ 1 */
const LEVEL_FLOORS: Readonly<Record<ToeicSwSkill, readonly number[]>> = {
  // spec: 0–30:1, 40–50:2, 60–70:3, 80–100:4, 110–120:5, 130–150:6, 160–180:7, 190–200:8
  speaking: [0, 40, 60, 80, 110, 130, 160, 190],
  // A297 (mô tả mức năng lực Writing công khai của ETS, spec chỉ ghi "1–9"): 0–30:1, 40:2, 50–60:3, 70–80:4, 90–100:5,
  // 110–130:6, 140–160:7, 170–190:8, 200:9
  writing: [0, 40, 50, 70, 90, 110, 140, 170, 200],
};

/** `scaled = round(raw / raw_max × 200 / 10) × 10`, kẹp 0–200; `rawMax` = tổng điểm tối đa các câu thực có trong đề */
export function toeicSwScaled(skill: ToeicSwSkill, raw: number, rawMax: number = TOEIC_SW_RAW_MAX[skill]): number {
  if (!(rawMax > 0)) return 0;
  const r = Math.min(Math.max(raw, 0), rawMax);
  return Math.min(200, Math.max(0, Math.round(((r / rawMax) * 200) / 10) * 10));
}

/** Mức năng lực theo điểm quy đổi (1 … TOEIC_SW_LEVEL_MAX[skill]) */
export function toeicSwLevel(skill: ToeicSwSkill, scaled: number): number {
  const floors = LEVEL_FLOORS[skill];
  let level = 1;
  for (let i = 0; i < floors.length; i++) if (scaled >= floors[i]!) level = i + 1;
  return level;
}
