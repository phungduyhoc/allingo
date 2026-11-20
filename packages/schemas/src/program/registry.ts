import { PROGRAM_CODES, type ProgramCode } from '../common.js';
import type { QuestionTypeCode } from '../question/content.js';

/**
 * C1 – registry cấu hình chương trình (ADR-0038): nguồn duy nhất cho logic dùng chung (test engine, xem lại, sổ lỗi, thống kê,
 * planner, chẩn đoán, web) thay cho các phép so sánh cứng `program === 'toeic'`. Bản sao tĩnh, khớp seed `catalog.programs/
 * skills/sections` (db/seed/core/catalog.ts) – test `program-registry.test.ts` kiểm tra hai phía không lệch. Nhãn hiển thị lấy qua
 * i18n theo mã (`programs.*`, `sections.*` ở packages/i18n) – registry chỉ giữ mã, không giữ chuỗi giao diện.
 */

/** Thang điểm của chương trình (mọi quy đổi là ƯỚC TÍNH của Allingo – xem @allingo/scoring) */
export interface ProgramScaleDef {
  /** toeic_lr: 5–495 mỗi kỹ năng, tổng 10–990; band: IELTS 0–9 bước 0,5; points: JLPT/HSK theo cấp của đề (Đợt 4 – @allingo/scoring jlpt-hsk) */
  kind: 'toeic_lr' | 'band' | 'points';
  unit: 'points' | 'band';
  min: number;
  max: number;
  step: number;
  /** Biên một kỹ năng (TOEIC 5–495) – null khi thang theo kỹ năng giống thang tổng (IELTS) */
  skill_min: number | null;
  skill_max: number | null;
  /** true: cơ chế quy đổi đã có trong @allingo/scoring; false: chỉ khai báo (giao diện hiện "chưa có thang quy đổi") */
  implemented: boolean;
}

export interface ProgramSectionDef {
  code: string;
  skill: string;
  /** Phần thi tự chấm (Listening/Reading) – dùng cho luyện tập theo Part, sổ lỗi, chẩn đoán */
  auto: boolean;
  /**
   * D8: phần thi CHỈ để luyện tập (không có trong kỳ thi thật – JLPT không thi nói): không vào đề full/mini/chẩn đoán
   * (`validateTestSetStructure`), không tính thang điểm/mục tiêu; catalog.sections của phần này có `level = null`.
   */
  practice_only?: true;
}

export interface ProgramTargetDef {
  /** score: mục tiêu là điểm số (TOEIC/IELTS); level: cấp độ (JLPT N5–N1, HSK 1–9) */
  kind: 'score' | 'level';
  min: number;
  max: number;
  step: number;
  default: number;
  levels: readonly string[];
}

/**
 * v1.2 – R1: độ hoàn thiện nội dung của chương trình khi ra mắt – `stable` (TOEIC, IELTS: đủ đề/bài học, đã chạy thật) | `preview`
 * (JLPT, HSK: mở cho mọi người trong năm ra mắt nhưng nội dung còn bổ sung – web gắn nhãn "xem trước"). Không ảnh hưởng quyền/cờ.
 */
export const PROGRAM_CONTENT_STATUSES = ['stable', 'preview'] as const;
export type ProgramContentStatus = (typeof PROGRAM_CONTENT_STATUSES)[number];

export interface ProgramDef {
  code: ProgramCode;
  /** Giai đoạn roadmap: GĐ1 TOEIC L&R, GĐ2 IELTS, GĐ3 JLPT/HSK */
  phase: 1 | 2 | 3;
  /** v1.2 – R1: stable | preview (GET /programs `content_status`) */
  content_status: ProgramContentStatus;
  /**
   * Cờ ra mắt chương trình (`ff.catalog.program.<code>` – PUBLIC_FLAG_KEYS). null = luôn mở (TOEIC). Chương trình "có thể học"
   * khi cờ bật VÀ có ít nhất một đề đã phát hành; còn lại hiển thị "sắp ra mắt" + danh sách chờ (A242).
   */
  launch_flag: string | null;
  /** Ngôn ngữ mục tiêu (BCP-47) – khớp catalog.programs.languages */
  target_language: 'en' | 'ja' | 'zh';
  /** Kỹ năng của kỳ thi (thang điểm, mục tiêu, đề thi, `GET /programs.skills`) */
  skills: readonly string[];
  /**
   * D8: kỹ năng chỉ luyện tập, không thuộc kỳ thi (JLPT: speaking) – mở trang luyện tập (Speaking/Shadowing) nhưng không đổi thang
   * điểm/mục tiêu/đề. Phần thi tương ứng đánh dấu `practice_only`. Kỹ năng luyện được = `skills ∪ practice_skills` (`practiceSkillsOf`).
   */
  practice_skills?: readonly string[];
  /**
   * D8 – kỹ năng chấm AI theo BƯỚC (đề đầy đủ làm ở Exam Mode như phòng thi, mỗi câu/Task/Part một đồng hồ, chỉ đi tiếp – cơ chế
   * C7 `sw_format`): đề có câu thuộc các kỹ năng này CHỈ mở ở `mode = exam` (API 400 `exam_only`). TOEIC: Speaking/Writing; IELTS:
   * Writing/Speaking (đề 4 kỹ năng); HSK: Speaking (HSKK – Viết HSK tự chấm, không theo bước). Thiếu = không có đề theo bước.
   */
  step_skills?: readonly string[];
  sections: readonly ProgramSectionDef[];
  scale: ProgramScaleDef;
  target: ProgramTargetDef;
  /**
   * Phần thi mà đề/lựa chọn được ĐỌC trong audio (không in trên đề) – ẩn chữ khi đang làm bài (thay SPOKEN_TEXT_SECTIONS cứng):
   * TOEIC Part 1/2.
   */
  spoken_sections: readonly string[];
  /**
   * Cách đếm điểm thô: per_question – mỗi câu catalog 1 điểm (TOEIC); per_item – mỗi mục đánh số trong câu (IELTS: câu TFNG 5
   * mệnh đề = 5 câu hỏi) – xem `markCount()` ở question/marks.ts.
   */
  marking: 'per_question' | 'per_item';
  /** Dạng câu hỗ trợ trong chương trình (soạn nội dung, lọc luyện tập, CMS) */
  question_types: readonly QuestionTypeCode[];
  /** Phần thi chẩn đoán thích ứng có blueprint riêng (TOEIC); còn lại dùng blueprint chung theo ngân hàng */
  diagnostic: 'toeic_lr' | 'generic';
}

/** Dạng câu IELTS Reading/Listening (C2) – kèm các dạng chung đã có (mcq_single/mcq_multi/tfng) */
export const IELTS_RL_QUESTION_TYPES = [
  'mcq_single',
  'mcq_multi',
  'tfng',
  'matching_headings',
  'matching_information',
  'matching_features',
  'matching_sentence_endings',
  'sentence_completion',
  'summary_completion',
  'note_completion',
  'table_completion',
  'flow_chart_completion',
  'form_completion',
  'summary_word_bank',
  'diagram_labelling',
  'plan_map_labelling',
  'short_answer',
] as const satisfies readonly QuestionTypeCode[];

const toeicSections: ProgramSectionDef[] = [
  ...['part1', 'part2', 'part3', 'part4'].map((code) => ({ code, skill: 'listening', auto: true })),
  ...['part5', 'part6', 'part7'].map((code) => ({ code, skill: 'reading', auto: true })),
  ...['speaking_q1_2', 'speaking_q3_4', 'speaking_q5_7', 'speaking_q8_10', 'speaking_q11'].map((code) => ({ code, skill: 'speaking', auto: false })),
  ...['writing_q1_5', 'writing_q6_7', 'writing_q8'].map((code) => ({ code, skill: 'writing', auto: false })),
];

/**
 * D8 – mã phần thi HSKK (cùng mã ở cả hai cấp – catalog.sections phân biệt bằng `level`): Sơ cấp = repeat 15 + listen_answer 10 +
 * answer_question 2; Trung cấp = repeat 10 + describe_picture 2 + answer_question 2.
 */
export const HSKK_SECTION_CODES = ['hskk_repeat', 'hskk_listen_answer', 'hskk_describe_picture', 'hskk_answer_question'] as const;
export type HskkSectionCode = (typeof HSKK_SECTION_CODES)[number];
/** D8 – cấp HSKK (catalog.test_sets.level / catalog.sections.level) – không thuộc `target.levels` của HSK */
export const HSKK_LEVELS = ['hskk_beginner', 'hskk_intermediate'] as const;
export type HskkLevelCode = (typeof HSKK_LEVELS)[number];
export const isHskkLevel = (v: unknown): v is HskkLevelCode => v === 'hskk_beginner' || v === 'hskk_intermediate';

const ieltsSections: ProgramSectionDef[] = [
  ...['listening_p1', 'listening_p2', 'listening_p3', 'listening_p4'].map((code) => ({ code, skill: 'listening', auto: true })),
  ...['reading_p1', 'reading_p2', 'reading_p3'].map((code) => ({ code, skill: 'reading', auto: true })),
  ...['writing_task1', 'writing_task2'].map((code) => ({ code, skill: 'writing', auto: false })),
  ...['speaking_part1', 'speaking_part2', 'speaking_part3'].map((code) => ({ code, skill: 'speaking', auto: false })),
];

export const PROGRAM_REGISTRY: Readonly<Record<ProgramCode, ProgramDef>> = {
  toeic: {
    code: 'toeic',
    phase: 1,
    content_status: 'stable',
    launch_flag: null,
    target_language: 'en',
    skills: ['listening', 'reading', 'speaking', 'writing'],
    step_skills: ['speaking', 'writing'],
    sections: toeicSections,
    scale: { kind: 'toeic_lr', unit: 'points', min: 10, max: 990, step: 5, skill_min: 5, skill_max: 495, implemented: true },
    target: { kind: 'score', min: 10, max: 990, step: 5, default: 650, levels: [] },
    spoken_sections: ['part1', 'part2'],
    marking: 'per_question',
    question_types: ['mcq_single', 'mcq_multi', 'fill_blank', 'essay', 'speaking'],
    diagnostic: 'toeic_lr',
  },
  ielts: {
    code: 'ielts',
    phase: 2,
    content_status: 'stable',
    launch_flag: 'ff.catalog.program.ielts',
    target_language: 'en',
    skills: ['listening', 'reading', 'writing', 'speaking'],
    step_skills: ['writing', 'speaking'],
    sections: ieltsSections,
    scale: { kind: 'band', unit: 'band', min: 0, max: 9, step: 0.5, skill_min: null, skill_max: null, implemented: true },
    target: { kind: 'score', min: 4, max: 9, step: 0.5, default: 6.5, levels: [] },
    spoken_sections: [],
    marking: 'per_item',
    question_types: [...IELTS_RL_QUESTION_TYPES, 'essay', 'speaking'],
    diagnostic: 'generic',
  },
  jlpt: {
    code: 'jlpt',
    phase: 3,
    content_status: 'preview',
    launch_flag: 'ff.catalog.program.jlpt',
    target_language: 'ja',
    skills: ['language_knowledge', 'reading', 'listening'],
    // D8: JLPT thật không thi nói – luyện nói là phần luyện tập (thang 0–5 của Allingo), không đổi thang 0–180/đề/mục tiêu
    practice_skills: ['speaking'],
    sections: [
      { code: 'vocab', skill: 'language_knowledge', auto: true },
      { code: 'grammar', skill: 'language_knowledge', auto: true },
      { code: 'reading', skill: 'reading', auto: true },
      { code: 'listening', skill: 'listening', auto: true },
      { code: 'speaking', skill: 'speaking', auto: false, practice_only: true },
    ],
    // Đợt 4: N1–N3 mỗi phần 0–60; N4–N5 kiến thức ngôn ngữ + đọc gộp 0–120 (skill_max theo cấp – PointsLevelRule)
    scale: { kind: 'points', unit: 'points', min: 0, max: 180, step: 1, skill_min: 0, skill_max: 60, implemented: true },
    target: { kind: 'level', min: 0, max: 180, step: 1, default: 100, levels: ['N5', 'N4', 'N3', 'N2', 'N1'] },
    spoken_sections: [],
    marking: 'per_item',
    question_types: ['mcq_single', 'ordering', 'handwriting', 'speaking'],
    diagnostic: 'generic',
  },
  hsk: {
    code: 'hsk',
    phase: 3,
    content_status: 'preview',
    launch_flag: 'ff.catalog.program.hsk',
    target_language: 'zh',
    // D8: + speaking (HSKK – kỳ thi nói riêng của HSK, Sơ cấp/Trung cấp): đề HSKK theo bước, thang 0–100 ước tính riêng
    // (score_breakdown.toeic_sw, kind hskk) – KHÔNG vào thang 0–300/mục tiêu cấp HSK (target.levels giữ 1–9)
    skills: ['listening', 'reading', 'writing', 'speaking'],
    step_skills: ['speaking'],
    sections: [
      { code: 'listening', skill: 'listening', auto: true },
      { code: 'reading', skill: 'reading', auto: true },
      { code: 'writing', skill: 'writing', auto: false },
      // D8 – phần thi HSKK (catalog.sections theo cấp `hskk_beginner` | `hskk_intermediate`, không tự chấm → không vào luyện theo
      // Part, sổ lỗi, chẩn đoán): 听后重复 · 听后回答 (Sơ cấp) · 看图说话 (Trung cấp) · 回答问题
      ...HSKK_SECTION_CODES.map((code) => ({ code, skill: 'speaking', auto: false })),
    ],
    // Đợt 4: HSK 2.0 cấp 1–2 tổng 200, cấp 3–6 tổng 300 (mỗi phần 0–100); 7–9 chưa quy đổi
    scale: { kind: 'points', unit: 'points', min: 0, max: 300, step: 1, skill_min: 0, skill_max: 100, implemented: true },
    target: { kind: 'level', min: 0, max: 300, step: 1, default: 180, levels: ['1', '2', '3', '4', '5', '6', '7-9'] },
    spoken_sections: [],
    marking: 'per_item',
    question_types: ['mcq_single', 'tfng', 'ordering', 'handwriting', 'essay', 'speaking'],
    diagnostic: 'generic',
  },
};

/** Chương trình mặc định khi client cũ không gửi `program` (tương thích ngược GĐ1 – A243) */
export const DEFAULT_PROGRAM: ProgramCode = 'toeic';

export function isProgramCode(v: unknown): v is ProgramCode {
  return typeof v === 'string' && (PROGRAM_CODES as readonly string[]).includes(v);
}

/** Cấu hình chương trình; mã lạ → null */
export function programDef(code: string | null | undefined): ProgramDef | null {
  return isProgramCode(code) ? PROGRAM_REGISTRY[code] : null;
}

/** Danh sách chương trình theo thứ tự hiển thị (giai đoạn rồi thứ tự khai báo) */
export const PROGRAM_LIST: readonly ProgramDef[] = PROGRAM_CODES.map((c) => PROGRAM_REGISTRY[c]);

/** Kỹ năng của phần thi theo registry; mã lạ → null (caller dùng skill của catalog.sections) */
export function skillOfSection(program: string, sectionCode: string): string | null {
  return programDef(program)?.sections.find((s) => s.code === sectionCode)?.skill ?? null;
}

/** Phần thi "đọc trong audio" (ẩn chữ đề/lựa chọn khi đang làm bài) */
export function isSpokenSection(program: string, sectionCode: string): boolean {
  return programDef(program)?.spoken_sections.includes(sectionCode) ?? false;
}

/** Mã phần thi tự chấm của chương trình theo thứ tự (luyện tập theo Part, bộ lọc sổ lỗi) */
export function autoSectionCodes(program: string): string[] {
  return (programDef(program)?.sections ?? []).filter((s) => s.auto).map((s) => s.code);
}

/** D8: kỹ năng luyện được của chương trình = kỹ năng kỳ thi ∪ kỹ năng chỉ luyện tập (JLPT: + speaking); mã lạ → [] */
export function practiceSkillsOf(program: string): string[] {
  const def = programDef(program);
  return def ? [...new Set([...def.skills, ...(def.practice_skills ?? [])])] : [];
}

/** D8: kỹ năng làm theo bước ở Exam Mode (đề chứa kỹ năng này chỉ mở `mode = exam`); mã lạ/không có → [] */
export function stepSkillsOf(program: string): string[] {
  return [...(programDef(program)?.step_skills ?? [])];
}

/** D8: phần thi chỉ luyện tập (không có trong kỳ thi thật) – không được đưa vào đề full/mini/chẩn đoán */
export function isPracticeOnlySection(program: string, sectionCode: string): boolean {
  return programDef(program)?.sections.find((s) => s.code === sectionCode)?.practice_only === true;
}

/** Cờ ra mắt đang bật? (TOEIC không có cờ → luôn true). `flagOn` đọc từ FeatureFlagsService / GET /flags */
export function programLaunched(program: string, flagOn: (key: string) => boolean): boolean {
  const def = programDef(program);
  if (!def) return false;
  return def.launch_flag === null || flagOn(def.launch_flag);
}

/** Làm tròn mục tiêu theo bước của thang (IELTS 0,5; TOEIC 5) và cắt trong biên */
export function clampTarget(program: string, value: number): number {
  const t = programDef(program)?.target;
  if (!t || !Number.isFinite(value)) return value;
  const stepped = Math.round(value / t.step) * t.step;
  return Math.min(t.max, Math.max(t.min, Math.round(stepped * 100) / 100));
}

/**
 * C3 – định dạng IELTS Reading/Listening trên máy tính (hằng dùng chung API/web/CMS/seed):
 * Reading 3 passage / 40 câu / 60 phút (Academic | General Training); Listening 4 part / 40 câu / ~30 phút audio, đọc trước mỗi part
 * `preread_sec`, hết part 4 có `review_sec` xem lại (thi máy tính: 2 phút, không có 10 phút chép đáp án như thi giấy).
 */
export const IELTS_CBT = {
  total_marks: 40,
  reading_sections: ['reading_p1', 'reading_p2', 'reading_p3'],
  listening_sections: ['listening_p1', 'listening_p2', 'listening_p3', 'listening_p4'],
  reading_duration_sec: 3600,
  preread_sec: 30,
  review_sec: 120,
} as const;
