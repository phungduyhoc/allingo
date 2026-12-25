import { z } from 'zod';
import { uuidSchema } from '../common.js';

/**
 * C7 – đề TOEIC Speaking / Writing ĐẦY ĐỦ (Speaking 11 câu, Writing 8 câu) làm ở Exam Mode như phòng thi: mỗi câu (Writing Q1–5:
 * cả nhóm) là một BƯỚC có đồng hồ riêng – Speaking: đọc thông tin (Q8–10) → chuẩn bị → nói; Writing: thời gian viết – chỉ đi tiếp,
 * không quay lại. Server giữ mốc bắt đầu từng bước (sự kiện `step_start`) và từ chối lưu đáp án của bước đã khoá (409
 * `section_locked`). Sau khi nộp, mỗi câu được chấm như bài luyện đơn lẻ (job grade.speaking / grade.writing, credit theo câu) rồi
 * hợp nhất thành điểm quy đổi 0–200 + mức năng lực (@allingo/scoring `toeicSwScaled`, `toeicSwLevel` – ƯỚC TÍNH).
 * Dùng chung server (apps/api test-engine) và web (giao diện + mock).
 */

export const TOEIC_SW_SKILLS = ['speaking', 'writing'] as const;
export const toeicSwSkillSchema = z.enum(TOEIC_SW_SKILLS);
export type ToeicSwSkillCode = z.infer<typeof toeicSwSkillSchema>;

/**
 * Đợt 2 – cơ chế bước dùng chung: `toeic_sw` (đề TOEIC Speaking/Writing, C7) và `ielts_ws` (phần Writing → Speaking của đề IELTS
 * đầy đủ 4 kỹ năng – api/ielts-ws.ts). Mỗi bước mang `skill` riêng (ielts_ws trộn hai kỹ năng). D8: `hskk` – đề HSKK Sơ cấp/Trung
 * cấp (api/hskk.ts): bước = nghe (audio của câu, một lần) → chuẩn bị → nói; điểm 0–100 + đạt/chưa đạt (@allingo/scoring hskkScaled).
 */
export const SW_FORMAT_KINDS = ['toeic_sw', 'ielts_ws', 'hskk'] as const;
export type SwFormatKind = (typeof SW_FORMAT_KINDS)[number];

/**
 * Đồng hồ mặc định theo phần thi (gần định dạng công bố – A296). `response_sec[i]` cho câu thứ i của phần (câu cuối nhóm Q5–7,
 * Q8–10 nói 30 s); Speaking lấy thời gian chuẩn bị/nói từ nội dung câu khi có (`prep_seconds` > 0, `response_seconds`).
 * Writing Q1–5 là MỘT bước 8 phút cho cả 5 câu. Đợt 1 (S191): `listen_sec` = thời gian NGHE câu hỏi được đọc (TTS) trước khi
 * chuẩn bị – Q5–7 và Q8–10 (đề thật đọc câu hỏi; chữ vẫn hiển thị).
 */
export const TOEIC_SW_TIMING: Readonly<Record<string, { skill: ToeicSwSkillCode; read_sec: number; listen_sec: number; prep_sec: number; response_sec: readonly number[]; group: boolean }>> = {
  speaking_q1_2: { skill: 'speaking', read_sec: 0, listen_sec: 0, prep_sec: 45, response_sec: [45], group: false },
  speaking_q3_4: { skill: 'speaking', read_sec: 0, listen_sec: 0, prep_sec: 45, response_sec: [30], group: false },
  speaking_q5_7: { skill: 'speaking', read_sec: 0, listen_sec: 6, prep_sec: 3, response_sec: [15, 15, 30], group: false },
  speaking_q8_10: { skill: 'speaking', read_sec: 45, listen_sec: 6, prep_sec: 3, response_sec: [15, 15, 30], group: false },
  speaking_q11: { skill: 'speaking', read_sec: 0, listen_sec: 0, prep_sec: 45, response_sec: [60], group: false },
  writing_q1_5: { skill: 'writing', read_sec: 0, listen_sec: 0, prep_sec: 0, response_sec: [480], group: true },
  writing_q6_7: { skill: 'writing', read_sec: 0, listen_sec: 0, prep_sec: 0, response_sec: [600], group: false },
  writing_q8: { skill: 'writing', read_sec: 0, listen_sec: 0, prep_sec: 0, response_sec: [1800], group: false },
};

/** Dung sai sau khi hết giờ một bước: tải ghi âm lên (Speaking) / lưu bài lần cuối (Writing) – server vẫn nhận đáp án của bước */
export const TOEIC_SW_GRACE_SEC: Readonly<Record<ToeicSwSkillCode, number>> = { speaking: 45, writing: 20 };

/** Sự kiện attempt mở một bước (meta.step = key) – bước trước đó khoá */
export const TOEIC_SW_STEP_EVENT = 'step_start' as const;

export const toeicSwStepSchema = z.object({
  /** `s<n>` (Speaking câu n) | `w<n>[_<m>…]` (Writing – Q1–5 gộp `w1_2_3_4_5`) */
  key: z.string().min(1).max(40),
  section_code: z.string(),
  question_ids: z.array(uuidSchema).min(1),
  /** Số câu trong đề TOEIC (1–11 / 1–8) theo thứ tự question_ids; ielts_ws: số Task (1, 2) / số Part (1–3) */
  numbers: z.array(z.number().int().min(1)).min(1),
  /** Đợt 2: kỹ năng của bước (ielts_ws trộn Writing + Speaking); thiếu = kỹ năng của đề (toeic_sw) */
  skill: toeicSwSkillSchema.optional(),
  /** Thời gian đọc thông tin trước khi chuẩn bị (Speaking Q8: lịch/thông tin cho Q8–10) */
  read_sec: z.number().int().min(0),
  /** Đợt 1 (S191): nghe câu hỏi được đọc (TTS) sau khi đọc thông tin, trước khi chuẩn bị – Speaking Q5–10 (attempt cũ: 0) */
  listen_sec: z.number().int().min(0).default(0),
  prep_sec: z.number().int().min(0),
  /** Speaking: thời gian nói; Writing: thời gian viết của bước */
  response_sec: z.number().int().min(1),
});
export type ToeicSwStep = z.infer<typeof toeicSwStepSchema>;

/** Đợt 2 (ielts_ws): kết quả phần tự chấm (Listening/Reading) chốt lúc nộp – dựng payload `attempt.graded` khi hợp nhất W/S */
export const swAutoSummarySchema = z.object({
  correct: z.number().int(),
  total: z.number().int(),
  answered: z.number().int(),
  raw_score: z.number(),
  max_score: z.number(),
  wrong_question_ids: z.array(z.string()),
  test_set_kind: z.string().nullable(),
});
export type SwAutoSummary = z.infer<typeof swAutoSummarySchema>;

/** learn.attempts.draft_state.toeic_sw – chốt lúc tạo attempt (tên trường giữ từ C7; `kind` phân biệt TOEIC S&W / IELTS W+S) */
export const toeicSwDraftSchema = z.object({
  kind: z.enum(SW_FORMAT_KINDS).default('toeic_sw'),
  /** toeic_sw: kỹ năng của đề; ielts_ws: kỹ năng của bước đầu (mỗi bước có `skill`) */
  skill: toeicSwSkillSchema,
  grace_sec: z.number().int().min(0),
  steps: z.array(toeicSwStepSchema).min(1),
  /**
   * Mốc bắt đầu từng bước theo giờ server (sự kiện step_start hoặc lần lưu đáp án đầu của bước); bước đầu mặc định = started_at của
   * attempt – trừ khi `after_skills`: bước đầu bắt đầu khi người học kết thúc phần tự chấm (step_start bước đầu) hoặc hết giờ phần đó.
   */
  started_at: z.record(z.string(), z.string()).default({}),
  /** Đợt 2: phần bước nằm SAU các kỹ năng tự chấm có đồng hồ (ielts_format) của cùng attempt */
  after_skills: z.boolean().default(false),
  auto: swAutoSummarySchema.nullable().optional(),
  /** D8 – hskk: cấp của đề (hskk_beginner | hskk_intermediate) – trọng số phần khi quy đổi 0–100 */
  level: z.string().nullable().optional(),
  /**
   * D8 – hskk: audio pha nghe của từng bước (khoá bước → asset id) – KHÔNG trả client (chỉ ở draft): Exam Mode chỉ cấp URL audio của
   * bước đang trong cửa sổ nghe (nghe một lần – hskkListenWindowOpen).
   */
  listen_assets: z.record(z.string(), z.array(z.string())).optional(),
});
export type ToeicSwDraft = z.infer<typeof toeicSwDraftSchema>;

/** Attempt.sw_format – kế hoạch + trạng thái từng bước cho client (giờ server) */
export const toeicSwFormatSchema = z.object({
  kind: z.enum(SW_FORMAT_KINDS),
  /** toeic_sw: kỹ năng của đề; ielts_ws: kỹ năng của bước hiện tại (xem steps[].skill) */
  skill: toeicSwSkillSchema,
  /** Đợt 2: bước đầu chỉ bắt đầu sau phần tự chấm (Listening/Reading) – `steps[0].started_at = null` khi chưa tới */
  after_skills: z.boolean().optional(),
  grace_sec: z.number().int(),
  steps: z.array(toeicSwStepSchema.extend({ started_at: z.string().nullable(), ends_at: z.string().nullable(), locked: z.boolean() })),
  /** Bước đang làm (bước đã bắt đầu muộn nhất) */
  current_step: z.number().int().min(0),
});
export type ToeicSwFormat = z.infer<typeof toeicSwFormatSchema>;

export const TOEIC_SW_ITEM_STATUSES = ['pending', 'graded', 'failed', 'unanswered'] as const;
export const toeicSwItemSchema = z.object({
  question_id: uuidSchema,
  question_version_id: uuidSchema,
  number: z.number().int(),
  section_code: z.string(),
  task_type: z.string(),
  max_score: z.number().int(),
  /** Điểm câu (thang câu); null khi đang chấm */
  score: z.number().nullable(),
  /** pending: đang chấm; graded; failed: không chấm được (error_code – tính 0 điểm); unanswered: bỏ trống (0 điểm) */
  status: z.enum(TOEIC_SW_ITEM_STATUSES),
  error_code: z.string().nullable(),
  /** Bài chấm chi tiết – GET /submissions/{id} (null khi bỏ trống/không hợp lệ) */
  submission_id: uuidSchema.nullable(),
});
export type ToeicSwItem = z.infer<typeof toeicSwItemSchema>;

/**
 * D8 – điểm một phần thi của đề có trọng số (HSKK): `share` = tổng điểm câu / tổng điểm tối đa của phần (câu bỏ trống / không chấm
 * được tính 0), `points` = share × weight (0..weight, 2 chữ số thập phân). `ungraded` = số câu bỏ trống hoặc không chấm được.
 */
export const swPartScoreSchema = z.object({
  section_code: z.string(),
  weight: z.number(),
  raw: z.number(),
  raw_max: z.number(),
  points: z.number(),
  graded: z.number().int(),
  ungraded: z.number().int(),
  total: z.number().int(),
});
export type SwPartScore = z.infer<typeof swPartScoreSchema>;

/** AttemptResult.toeic_sw – điểm quy đổi 0–200 + mức năng lực (ƯỚC TÍNH Allingo); D8 – kind hskk: 0–100 + đạt/chưa đạt */
export const toeicSwResultSchema = z.object({
  /** D8: loại đề theo bước (thiếu = toeic_sw – kết quả cũ) */
  kind: z.enum(SW_FORMAT_KINDS).optional(),
  /** grading: còn câu đang chấm (attempt `submitted`); graded: đã hợp nhất (attempt `graded`) */
  status: z.enum(['grading', 'graded']),
  skill: toeicSwSkillSchema,
  raw_score: z.number().nullable(),
  raw_max: z.number().int(),
  scaled: z.number().nullable(),
  level: z.number().int().nullable(),
  level_max: z.number().int(),
  estimated: z.literal(true),
  graded_count: z.number().int(),
  total: z.number().int(),
  items: z.array(toeicSwItemSchema),
  /** v1.1 – Đợt 1 (S190): số lần đã chấm lại câu lỗi kỹ thuật (tối đa TOEIC_SW_MAX_REGRADES) */
  regrades: z.number().int().min(0).optional(),
  /** D8: điểm tối đa của `scaled` (TOEIC S&W 200; HSKK 100) – thiếu = 200 */
  scale_max: z.number().optional(),
  /** D8 – HSKK: ngưỡng đạt (60/100); TOEIC null/thiếu */
  pass_mark: z.number().nullable().optional(),
  /** D8 – HSKK: `scaled ≥ pass_mark` (ước tính) – null khi đang chấm */
  passed: z.boolean().nullable().optional(),
  /** D8 – HSKK: điểm từng phần có trọng số (Sơ cấp 30/30/40, Trung cấp 30/35/35) – null khi đang chấm */
  parts: z.array(swPartScoreSchema).nullable().optional(),
  /** D8 – HSKK: cấp của đề (hskk_beginner | hskk_intermediate) */
  level_code: z.string().nullable().optional(),
});
export type ToeicSwResult = z.infer<typeof toeicSwResultSchema>;

// ----------------------------------------------------------------------------- Đợt 1 (S190): chấm lại câu lỗi kỹ thuật
/** Lỗi kỹ thuật được chấm lại (KHÔNG gồm no_speech, ghi âm/bài không hợp lệ, dưới số từ nhận chấm – lỗi của bài làm) */
export const TOEIC_SW_REGRADABLE_ERRORS: readonly string[] = ['ai_failed', 'ai_timeout', 'not_configured', 'internal', 'speech_failed', 'insufficient_credits'];
export const TOEIC_SW_MAX_REGRADES = 3;
export const isRegradableItem = (it: Pick<ToeicSwItem, 'status' | 'error_code' | 'submission_id'>): boolean => it.status === 'failed' && !!it.submission_id && !!it.error_code && TOEIC_SW_REGRADABLE_ERRORS.includes(it.error_code);

export const attemptRegradeSchema = z.object({
  attempt_id: uuidSchema,
  status: z.literal('submitted'),
  round: z.number().int(),
  items: z.array(z.object({ question_id: uuidSchema, submission_id: uuidSchema, previous_error: z.string() })),
  credits_required: z.number().int(),
});
export type AttemptRegrade = z.infer<typeof attemptRegradeSchema>;

// ----------------------------------------------------------------------------- kế hoạch & cửa sổ (thuần)

export interface ToeicSwPlanItem {
  question_id: string;
  section_code: string;
  content: { type: string; prep_seconds?: number; response_seconds?: number; time_limit_sec?: number; question_number?: number };
}

/** Phần thi S&W của TOEIC → kỹ năng (null với phần thi khác) */
export function toeicSwSkillOfSection(sectionCode: string): ToeicSwSkillCode | null {
  return TOEIC_SW_TIMING[sectionCode]?.skill ?? null;
}

/**
 * Kế hoạch đồng hồ của đề TOEIC S&W theo thứ tự câu trong đề. null khi đề không thuần MỘT kỹ năng Speaking hoặc Writing (đề L&R,
 * đề trộn) – khi đó test engine chạy luồng thường. Số câu: `content.question_number`, thiếu → đếm liên tục trong đề.
 */
export function toeicSwPlan(items: readonly ToeicSwPlanItem[]): { skill: ToeicSwSkillCode; steps: ToeicSwStep[] } | null {
  if (items.length === 0) return null;
  const skills = new Set(items.map((i) => toeicSwSkillOfSection(i.section_code)));
  if (skills.size !== 1 || skills.has(null)) return null;
  const skill = [...skills][0]!;
  const steps: ToeicSwStep[] = [];
  const seenInSection = new Map<string, number>();
  items.forEach((it, i) => {
    const t = TOEIC_SW_TIMING[it.section_code]!;
    const idx = seenInSection.get(it.section_code) ?? 0;
    seenInSection.set(it.section_code, idx + 1);
    const number = it.content.question_number ?? i + 1;
    const last = steps[steps.length - 1];
    if (t.group && last && last.section_code === it.section_code) {
      last.question_ids.push(it.question_id);
      last.numbers.push(number);
      last.key = `w${last.numbers.join('_')}`;
      return;
    }
    const defaultResponse = t.response_sec[Math.min(idx, t.response_sec.length - 1)]!;
    if (skill === 'speaking') {
      steps.push({
        key: `s${number}`,
        section_code: it.section_code,
        question_ids: [it.question_id],
        numbers: [number],
        read_sec: idx === 0 ? t.read_sec : 0,
        listen_sec: t.listen_sec,
        prep_sec: it.content.prep_seconds && it.content.prep_seconds > 0 ? it.content.prep_seconds : t.prep_sec,
        response_sec: it.content.response_seconds ?? defaultResponse,
      });
    } else {
      steps.push({ key: `w${number}`, section_code: it.section_code, question_ids: [it.question_id], numbers: [number], read_sec: 0, listen_sec: 0, prep_sec: 0, response_sec: t.group ? defaultResponse : (it.content.time_limit_sec ?? defaultResponse) });
    }
  });
  return { skill, steps };
}

export const toeicSwStepTotalSec = (s: Pick<ToeicSwStep, 'read_sec' | 'prep_sec' | 'response_sec'> & { listen_sec?: number }): number => s.read_sec + (s.listen_sec ?? 0) + s.prep_sec + s.response_sec;

/** Tổng thời gian các bước (giây) – hạn chung của attempt không nhỏ hơn giá trị này */
export const toeicSwPlanTotalSec = (steps: readonly ToeicSwStep[]): number => steps.reduce((t, s) => t + toeicSwStepTotalSec(s), 0);

/** Chỉ số bước chứa câu (-1 nếu không có) */
export function toeicSwStepIndexOf(steps: readonly ToeicSwStep[], questionId: string): number {
  return steps.findIndex((s) => s.question_ids.includes(questionId));
}

/** Kỹ năng của bước (ielts_ws: theo bước; toeic_sw: của đề) */
export const swStepSkill = (draft: Pick<ToeicSwDraft, 'skill'>, step: Pick<ToeicSwStep, 'skill'>): ToeicSwSkillCode => step.skill ?? draft.skill;

/**
 * Trạng thái từng bước theo giờ `nowMs`: bước khoá khi đã có bước sau bắt đầu (chỉ đi tiếp) hoặc đã quá hạn + dung sai. Bước đầu
 * chưa có mốc bắt đầu lúc `firstStart` (toeic_sw: started_at của attempt; ielts_ws: lúc hết giờ phần tự chấm – null nếu chưa tới →
 * chưa bước nào bắt đầu). Dùng chung server (chặn lưu đáp án) và client (đồng hồ, tự chuyển bước).
 */
export function toeicSwWindows(draft: Pick<ToeicSwDraft, 'steps' | 'started_at' | 'grace_sec'>, firstStart: string | Date | null, nowMs: number): { steps: ToeicSwFormat['steps']; current_step: number } {
  const startOf = (i: number): string | null => draft.started_at[draft.steps[i]!.key] ?? (i === 0 && firstStart ? new Date(firstStart).toISOString() : null);
  let current = 0;
  draft.steps.forEach((_, i) => {
    if (startOf(i)) current = i;
  });
  const steps = draft.steps.map((s, i) => {
    const started = startOf(i);
    const ends = started ? new Date(new Date(started).getTime() + toeicSwStepTotalSec(s) * 1000).toISOString() : null;
    const locked = i < current || (!!ends && nowMs > new Date(ends).getTime() + draft.grace_sec * 1000);
    return { ...s, question_ids: [...s.question_ids], numbers: [...s.numbers], started_at: started, ends_at: ends, locked };
  });
  return { steps, current_step: current };
}
