import { HSKK_TIMING } from '@allingo/schemas/api/hskk';
import { IELTS_WS_WRITING_SEC } from '@allingo/schemas/api/ielts-ws';
import { HSKK_LEVELS, IELTS_CBT, PROGRAM_REGISTRY, type HskkLevelCode, type HskkSectionCode } from '@allingo/schemas/program/registry';
import { HSKK_PASS_MARK, HSKK_SCALE_MAX, HSK_LEVEL_RULES, HSK_SCORED_LEVELS, JLPT_LEVEL_RULES, JLPT_LEVELS, type PointsLevelRule } from '@allingo/scoring';
import type { PublicFlags } from '@/lib/flags';

/**
 * v1.2 – R1 (ADR-0055) – dữ liệu THUẦN cho trang giới thiệu IELTS/JLPT/HSK (bản 1.0 mở cả 4 chương trình): bảng định dạng đề lấy
 * từ registry chương trình (@allingo/schemas) + quy tắc quy đổi (@allingo/scoring) để con số trên trang marketing không lệch với
 * phần chấm điểm; cấp đã có đề trên Allingo khai báo ở đây (test so với nội dung seed) – không nhận vơ cấp chưa có nội dung.
 */

export const LANDING_PROGRAMS = ['ielts', 'jlpt', 'hsk'] as const;
export type LandingProgram = (typeof LANDING_PROGRAMS)[number];

export function isLandingProgram(v: unknown): v is LandingProgram {
  return typeof v === 'string' && (LANDING_PROGRAMS as readonly string[]).includes(v);
}

/**
 * Trang giới thiệu chương trình mở hay quay về "sắp ra mắt + đăng ký chờ"? Bản 1.0 mặc định MỞ (FLAG_FALLBACKS của API bật
 * `ff.catalog.program.*`); chỉ khi `GET /flags` (server, ẩn danh) trả RÕ `false` mới hiện trang chờ. Chưa tải được cờ (API chậm/lỗi,
 * bản mock không có API ở server) → vẫn là trang giới thiệu – không nháy về "sắp ra mắt" vì API tạm chậm.
 */
export function marketingProgramOpen(flags: PublicFlags | null | undefined, program: LandingProgram): boolean {
  const key = PROGRAM_REGISTRY[program].launch_flag;
  if (!key) return true;
  return flags?.flags[key] !== false;
}

/**
 * Cấp đã có ĐỀ ĐẦY ĐỦ trên Allingo (nội dung tự biên soạn – seed `CJK_FULL_TESTS` / `HSKK_FULL_TESTS`, test kiểm hai phía khớp).
 * Thêm đề cấp mới → bổ sung ở đây để thẻ định dạng gắn nhãn "Có đề trên Allingo".
 */
export const JLPT_CONTENT_LEVELS: readonly string[] = ['N3'];
export const HSK_CONTENT_LEVELS: readonly string[] = ['3'];
export const HSKK_CONTENT_LEVELS: readonly HskkLevelCode[] = ['hskk_beginner', 'hskk_intermediate'];

/** Thời lượng công khai của IELTS không có hằng trong registry: Listening ≈ 30 phút audio, Speaking 11–14 phút */
const IELTS_LISTENING_MINUTES = 30;
const IELTS_SPEAKING_MINUTES: readonly [number, number] = [11, 14];

export type IeltsSkill = 'listening' | 'reading' | 'writing' | 'speaking';

export interface IeltsFormatRow {
  skill: IeltsSkill;
  /** Số phần/bài đọc/Task/Part theo registry */
  parts: number;
  /** Số câu (L/R) – null với Writing/Speaking */
  questions: number | null;
  minutes: number;
  /** Có cận trên → hiển thị khoảng (Speaking 11–14 phút) */
  minutesMax: number | null;
  /** Thời lượng gần đúng (Listening ≈ 30 phút audio) */
  approx: boolean;
}

/** Định dạng IELTS Academic thi trên máy tính (C3 IELTS_CBT + đề 4 kỹ năng Đợt 2) */
export function ieltsFormatRows(): IeltsFormatRow[] {
  const sections = PROGRAM_REGISTRY.ielts.sections;
  const parts = (skill: IeltsSkill) => sections.filter((s) => s.skill === skill).length;
  return [
    { skill: 'listening', parts: IELTS_CBT.listening_sections.length, questions: IELTS_CBT.total_marks, minutes: IELTS_LISTENING_MINUTES, minutesMax: null, approx: true },
    { skill: 'reading', parts: IELTS_CBT.reading_sections.length, questions: IELTS_CBT.total_marks, minutes: IELTS_CBT.reading_duration_sec / 60, minutesMax: null, approx: false },
    { skill: 'writing', parts: parts('writing'), questions: null, minutes: IELTS_WS_WRITING_SEC / 60, minutesMax: null, approx: false },
    { skill: 'speaking', parts: parts('speaking'), questions: null, minutes: IELTS_SPEAKING_MINUTES[0], minutesMax: IELTS_SPEAKING_MINUTES[1], approx: false },
  ];
}

/** Thang band IELTS (registry): 0–9, bước 0,5 */
export function ieltsBandScale(): { min: number; max: number; step: number } {
  const s = PROGRAM_REGISTRY.ielts.scale;
  return { min: s.min, max: s.max, step: s.step };
}

export interface PointsFormatRow {
  level: string;
  /** Phần tính điểm theo thứ tự (khoá i18n: language_knowledge | language_reading | reading | listening | writing) */
  sections: string[];
  total: number;
  pass: number;
  /** Allingo đã có đề đầy đủ của cấp này */
  available: boolean;
}

const pointsRow = (rule: PointsLevelRule, available: readonly string[]): PointsFormatRow => ({
  level: rule.level,
  sections: rule.sections.map((s) => s.key),
  total: rule.total_max,
  pass: rule.pass_mark,
  available: available.includes(rule.level),
});

/** JLPT N5 → N1 (thứ tự registry): phần tính điểm, tổng 180, điểm đỗ của cấp */
export function jlptFormatRows(): PointsFormatRow[] {
  return JLPT_LEVELS.map((level) => pointsRow(JLPT_LEVEL_RULES[level], JLPT_CONTENT_LEVELS));
}

/** Điểm sàn từng phần JLPT: N1–N3 (phần riêng) và phần gộp Kiến thức ngôn ngữ + Đọc của N4–N5 */
export function jlptSectionFloors(): { min: number; max: number; minCombined: number; maxCombined: number } {
  const split = JLPT_LEVEL_RULES.N3.sections[0]!;
  const combined = JLPT_LEVEL_RULES.N5.sections[0]!;
  return { min: split.min_pass ?? 0, max: split.max, minCombined: combined.min_pass ?? 0, maxCombined: combined.max };
}

export interface HskkFormatRow {
  level: HskkLevelCode;
  sections: HskkSectionCode[];
  max: number;
  pass: number;
  available: boolean;
}

export interface HskFormat {
  /** HSK 1–6 (chuẩn 2.0, có quy đổi) */
  levels: PointsFormatRow[];
  /** Cấp trong mục tiêu nhưng chưa có thang quy đổi (HSK 7–9, chuẩn 3.0) */
  unscored: string[];
  hskk: HskkFormatRow[];
}

export function hskFormat(): HskFormat {
  const scored = HSK_SCORED_LEVELS as readonly string[];
  return {
    levels: HSK_SCORED_LEVELS.map((level) => pointsRow(HSK_LEVEL_RULES[level], HSK_CONTENT_LEVELS)),
    unscored: PROGRAM_REGISTRY.hsk.target.levels.filter((l) => !scored.includes(l)),
    hskk: HSKK_LEVELS.map((level) => ({
      level,
      sections: Object.keys(HSKK_TIMING[level]) as HskkSectionCode[],
      max: HSKK_SCALE_MAX,
      pass: HSKK_PASS_MARK,
      available: HSKK_CONTENT_LEVELS.includes(level),
    })),
  };
}

/** Đích sau khi tạo phiên khách / đăng ký từ trang giới thiệu chương trình */
export function programStartPath(program: LandingProgram): string {
  return `/${program}/dashboard`;
}
