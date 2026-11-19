import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { HSKK_PASS_MARK, HSKK_SCALE_MAX, hskkScaled, isHskkScoringLevel, TOEIC_SW_LEVEL_MAX, toeicSwLevel, toeicSwScaled } from '@allingo/scoring';
import {
  attemptDraftStateSchema,
  attemptXp,
  CJK_SPEAKING_FLAG,
  DOMAIN_EVENTS,
  HSKK_GRACE_SEC,
  hskkLevelOfItems,
  hskkListenAssets,
  hskkPlan,
  hskkWithheldAudio,
  isAnswered,
  speakingTaskOf,
  TOEIC_SW_GRACE_SEC,
  toeicSwPlan,
  toeicSwPlanTotalSec,
  toeicSwStepIndexOf,
  toeicSwWindows,
  swStepSkill,
  writingTaskOf,
  type AnswerInput,
  type AttemptAnswerInput,
  type AttemptDraftState,
  type AttemptResult,
  type ProgramCode,
  type QuestionContent,
  type ScoreBreakdown,
  type SkillBreakdown,
  type ToeicSwDraft,
  type ToeicSwFormat,
  type ToeicSwItem,
  type ToeicSwResult,
  type ToeicSwStep,
  type ToeicSwSkillCode,
  isRegradableItem,
  TOEIC_SW_MAX_REGRADES,
  TOEIC_SW_REGRADABLE_ERRORS,
  type AttemptRegrade,
} from '@allingo/schemas';
import { DbService, type DbOrTx } from '../../shared/db/db.module.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { Conflict, FeatureDisabled, InsufficientCredits, NotFound, ValidationFailed } from '../../shared/http/errors.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { CreditService, FeatureFlagService, FeatureGateService } from '../billing/index.js';
import { CatalogQueryService, type LoadedQuestion } from '../catalog/index.js';
import { AttemptGradingService, SPEAKING_FLAG, WRITING_FLAG, type AttemptGradingRow } from '../grading/index.js';

const { learnAttempts, learnAttemptAnswers } = schema;
type AttemptRow = typeof learnAttempts.$inferSelect;
type AnswerRow = typeof learnAttemptAnswers.$inferSelect;

const SW_FLAG = { speaking: SPEAKING_FLAG, writing: WRITING_FLAG } as const;
const SW_GATE = { speaking: 'grade_speaking', writing: 'grade_writing' } as const;
/** Dư thời gian của hạn chung so với tổng các bước (đọc hướng dẫn, chuyển câu, tải ghi âm câu cuối) */
const SW_DEADLINE_SLACK_SEC = 180;

/** Cấu hình chấm của câu theo bước (thang câu + credit) – null nếu dạng câu không phải nhiệm vụ của chương trình (D8: TOEIC | HSK) */
function taskOf(content: QuestionContent, program: string): { task_type: string; max_score: number; credits: number } | null {
  if (content.type === 'speaking') {
    const d = speakingTaskOf(content.task_type);
    return d && d.program === program ? { task_type: d.type, max_score: d.max_score, credits: d.credits ?? 0 } : null;
  }
  if (content.type === 'essay') {
    const d = writingTaskOf(content.task_type);
    return d && d.program === program ? { task_type: d.type, max_score: d.max_score, credits: d.credits ?? 0 } : null;
  }
  return null;
}

/** D8 – loại đề theo bước do dịch vụ này phụ trách (ielts_ws: IeltsFullService) */
type StepKind = 'toeic_sw' | 'hskk';
const STEP_KIND_OF_PROGRAM: Partial<Record<ProgramCode, StepKind>> = { toeic: 'toeic_sw', hsk: 'hskk' };
/** Kết quả cũ (trước D8) không có `kind` → TOEIC S&W */
const kindOf = (r: Pick<ToeicSwResult, 'kind'>): StepKind => (r.kind === 'hskk' ? 'hskk' : 'toeic_sw');

/**
 * D8 – chiến lược theo loại đề (C7 TOEIC S&W, D8 HSKK): kế hoạch bước, dung sai, trường kết quả chờ chấm, quy đổi điểm và mô tả
 * thang. Phần còn lại (mở/khoá bước, nộp, chấm từng câu, hợp nhất, chấm lại, kết quả) dùng chung.
 */
interface StepStrategy {
  examOnlyMessage: string;
  grace(skill: ToeicSwSkillCode): number;
  /** Trường riêng của kết quả lúc nộp (đang chấm) */
  pending(skill: ToeicSwSkillCode, level: string | null): Partial<ToeicSwResult>;
  /** Quy đổi khi mọi câu đã xong */
  score(prev: ToeicSwResult, items: ToeicSwItem[], raw: number): Pick<ToeicSwResult, 'scaled' | 'level'> & Partial<ToeicSwResult>;
  scale(r: ToeicSwResult): Record<string, unknown>;
}

const STRATEGIES: Readonly<Record<StepKind, StepStrategy>> = {
  toeic_sw: {
    examOnlyMessage: 'TOEIC Speaking/Writing tests can only be taken in exam mode',
    grace: (skill) => TOEIC_SW_GRACE_SEC[skill],
    pending: (skill) => ({ kind: 'toeic_sw', scale_max: 200, level_max: TOEIC_SW_LEVEL_MAX[skill] }),
    score: (prev, _items, raw) => {
      const scaled = toeicSwScaled(prev.skill, raw, prev.raw_max);
      return { scaled, level: toeicSwLevel(prev.skill, scaled) };
    },
    scale: (r) => ({ kind: 'toeic_sw', skill: r.skill, min: 0, max: 200, step: 10, estimated: true }),
  },
  hskk: {
    examOnlyMessage: 'HSKK tests can only be taken in exam mode',
    grace: () => HSKK_GRACE_SEC,
    pending: (_skill, level) => ({ kind: 'hskk', scale_max: HSKK_SCALE_MAX, level_max: 0, pass_mark: HSKK_PASS_MARK, passed: null, parts: null, level_code: level }),
    // D8: 0–100 có trọng số theo phần (@allingo/scoring hskkScaled) – câu bỏ trống/không chấm được = 0 (ungraded); không có mức năng lực
    score: (prev, items) => {
      const level = isHskkScoringLevel(prev.level_code) ? prev.level_code : 'hskk_beginner';
      const r = hskkScaled(level, items.map((i) => ({ section_code: i.section_code, score: i.score, max_score: i.max_score, status: i.status })));
      return { scaled: r.total, level: null, passed: r.passed, parts: r.parts };
    },
    scale: (r) => ({ kind: 'hskk', skill: 'speaking', min: 0, max: HSKK_SCALE_MAX, step: 1, pass_mark: HSKK_PASS_MARK, estimated: true, ...(r.level_code ? { level: r.level_code } : {}) }),
  },
};

/**
 * C7 – đề TOEIC Speaking / Writing đầy đủ trong test engine (ADR-0042):
 * - mở attempt: chỉ Exam Mode, kill-switch chấm, quyền grade_speaking/grade_writing, đủ credit cho mọi câu; chốt kế hoạch bước;
 * - làm bài: bước chỉ đi tiếp (sự kiện step_start / lần lưu đầu của bước), đáp án của bước đã khoá → bỏ (cả lô → 409);
 * - nộp: mỗi câu thành bài chấm (module grading, cùng transaction), attempt `submitted`;
 * - hợp nhất: khi mọi bài chấm xong (sự kiện submission.graded/failed có attempt_id, hoặc ngay khi nộp nếu không còn bài chờ) →
 *   điểm thô, quy đổi 0–200, mức năng lực, attempt `graded` + outbox `attempt.graded` (XP, lộ trình, thống kê như đề thường).
 * Điểm S&W KHÔNG ghi vào `learn.attempts.scaled_score` (thang 10–990 của L&R dùng cho lịch sử điểm) – nằm ở score_breakdown.toeic_sw.
 * D8 – đề HSKK (chương trình hsk, `kind = hskk`): cùng cơ chế; bước có pha nghe audio của câu (Exam Mode chỉ cấp URL trong cửa sổ
 * nghe – `withheldAudio`), cần thêm cờ ra mắt tối `ff.grading.speaking_cjk`; điểm 0–100 + đạt ≥ 60 (không vào thang 0–300 của HSK).
 */
@Injectable()
export class ToeicSwService {
  private readonly logger = getLogger({ component: 'test-engine.toeic-sw' });

  constructor(
    private readonly dbs: DbService,
    private readonly outbox: OutboxService,
    private readonly catalog: CatalogQueryService,
    private readonly flags: FeatureFlagService,
    private readonly gate: FeatureGateService,
    private readonly credits: CreditService,
    private readonly grading: AttemptGradingService,
  ) {}

  // ------------------------------------------------------------------ mở attempt
  /**
   * Kế hoạch bước của đề (null = không phải đề S&W thuần một kỹ năng → luồng thường). Kiểm chế độ, kill-switch, quyền và credit
   * TRƯỚC khi tiêu quota đề (`full_test`).
   */
  async prepare(userId: string, program: ProgramCode, mode: string, questions: LoadedQuestion[]): Promise<{ draft: ToeicSwDraft; totalSec: number } | null> {
    const kind = STEP_KIND_OF_PROGRAM[program];
    if (!kind) return null;
    let plan: { skill: ToeicSwSkillCode; steps: ToeicSwStep[] } | null;
    let extra: Pick<ToeicSwDraft, 'level' | 'listen_assets'> = {};
    if (kind === 'toeic_sw') plan = toeicSwPlan(questions.map((q) => ({ question_id: q.question_id, section_code: q.section_code, content: q.content })));
    else {
      const h = await this.hskkPlanOf(questions);
      plan = h;
      if (h) extra = { level: h.level, listen_assets: h.listen_assets };
    }
    if (!plan) return null;
    const strategy = STRATEGIES[kind];
    if (mode !== 'exam') throw new ValidationFailed({ reason: 'exam_only', issues: [{ path: 'mode', message: strategy.examOnlyMessage }] });
    const flag = SW_FLAG[plan.skill];
    if (!(await this.flags.isEnabled(flag, { userId, program }))) throw new FeatureDisabled(flag);
    // D8: HSKK chấm nói tiếng Trung – cùng cờ ra mắt tối với luyện nói CJK (503 trước khi tiêu quota đề)
    if (kind === 'hskk' && !(await this.flags.isEnabled(CJK_SPEAKING_FLAG, { userId, program }))) throw new FeatureDisabled(CJK_SPEAKING_FLAG);
    await this.gate.check(userId, program, SW_GATE[plan.skill]);
    const cost = questions.reduce((t, q) => t + (taskOf(q.content, program)?.credits ?? 0), 0);
    const balance = await this.credits.balance(userId);
    if (balance < cost) throw new InsufficientCredits({ required: cost, balance });
    const draft: ToeicSwDraft = { kind, skill: plan.skill, grace_sec: strategy.grace(plan.skill), steps: plan.steps, started_at: {}, after_skills: false, ...extra };
    return { draft, totalSec: toeicSwPlanTotalSec(plan.steps) + SW_DEADLINE_SLACK_SEC };
  }

  /**
   * D8 – kế hoạch bước HSKK: chỉ khi mọi câu là HSKK cùng cấp (đề HSK 1–6 → null, không truy vấn thêm); pha nghe theo thời lượng
   * audio của câu (catalog.media_assets.duration_ms – chưa sinh → ước tính theo câu nghe).
   */
  private async hskkPlanOf(questions: LoadedQuestion[]): Promise<{ skill: ToeicSwSkillCode; steps: ToeicSwStep[]; level: string; listen_assets: Record<string, string[]> } | null> {
    const audioOf = (q: LoadedQuestion) => (q.content.type === 'speaking' ? (q.content.media?.audio_asset_id ?? null) : null);
    const base = questions.map((q) => ({ question_id: q.question_id, section_code: q.section_code, content: q.content }));
    if (!hskkLevelOfItems(base)) return null;
    const durations = await this.catalog.audioDurations(questions.map(audioOf).filter((x): x is string => !!x));
    const items = questions.map((q, i) => ({ ...base[i]!, audio_ms: durations.get(audioOf(q) ?? '') ?? null }));
    const plan = hskkPlan(null, items);
    return plan ? { skill: plan.skill, steps: plan.steps, level: plan.level, listen_assets: hskkListenAssets(plan.steps, items) } : null;
  }

  /**
   * D8 – Exam Mode đề HSKK đang làm: asset audio không được cấp URL (nghe một lần – chỉ bước đang trong cửa sổ nghe); đề khác → rỗng.
   * Dùng cho GET /attempts/{id} và GET /attempts/{id}/media.
   */
  withheldAudio(sw: ToeicSwDraft, firstStart: Date | null, nowMs = Date.now()): Set<string> {
    return sw.kind === 'hskk' ? hskkWithheldAudio(sw, firstStart, nowMs) : new Set<string>();
  }

  /**
   * Mốc bắt đầu bước đầu khi chưa ghi (Đợt 2): đề S&W → started_at của attempt; phần W/S sau Listening/Reading (`after_skills`) →
   * lúc hết giờ phần tự chấm (`autoEndMs`) nếu đã qua, chưa tới → null (chưa bước nào bắt đầu).
   */
  firstStartOf(sw: ToeicSwDraft, attemptStartedAt: Date, autoEndMs: number | null, nowMs = Date.now()): Date | null {
    if (!sw.after_skills) return attemptStartedAt;
    return autoEndMs !== null && nowMs >= autoEndMs ? new Date(autoEndMs) : null;
  }

  publicFormat(sw: ToeicSwDraft, firstStart: Date | null, nowMs = Date.now()): ToeicSwFormat {
    const w = toeicSwWindows(sw, firstStart, nowMs);
    const current = sw.steps[w.current_step] ?? sw.steps[0]!;
    return { kind: sw.kind, skill: swStepSkill(sw, current), grace_sec: sw.grace_sec, steps: w.steps, current_step: w.current_step, ...(sw.after_skills ? { after_skills: true } : {}) };
  }

  // ------------------------------------------------------------------ làm bài
  /**
   * Sự kiện step_start: ghi giờ server cho bước `key` nếu bước trước đã bắt đầu (chỉ đi tiếp); trả started_at mới. Đợt 2: bước ĐẦU
   * của phần sau Listening/Reading (`after_skills`) bắt đầu khi người học kết thúc phần tự chấm – đã quá hạn phần đó thì ghi mốc
   * hết hạn (không cộng thêm thời gian).
   */
  startStep(sw: ToeicSwDraft, firstStart: Date | null, key: string, atIso: string): Record<string, string> {
    const i = sw.steps.findIndex((s) => s.key === key);
    if (i < 0 || sw.started_at[key]) return sw.started_at;
    if (i === 0) {
      if (!sw.after_skills) return sw.started_at;
      const at = firstStart && firstStart.getTime() < Date.parse(atIso) ? firstStart.toISOString() : atIso;
      return { ...sw.started_at, [key]: at };
    }
    const prev = toeicSwWindows(sw, firstStart, Date.now()).steps[i - 1];
    if (!prev?.started_at) return sw.started_at;
    return { ...sw.started_at, [key]: atIso };
  }

  /**
   * Lọc lô đáp án theo bước (Exam Mode): bỏ đáp án của bước đã khoá; lần lưu đầu của bước kế tiếp = bắt đầu bước đó. Cả lô thuộc
   * bước khoá → 409 `section_locked`. Speaking: ghi âm phải của chính người học và đã tải lên.
   */
  async acceptAnswers(userId: string, sw: ToeicSwDraft, firstStart: Date | null, answers: AttemptAnswerInput[]): Promise<{ accepted: AttemptAnswerInput[]; started_at: Record<string, string> }> {
    const nowMs = Date.now();
    let started = sw.started_at;
    const accepted: AttemptAnswerInput[] = [];
    let lockedStep: string | null = null;
    for (const a of answers) {
      const i = toeicSwStepIndexOf(sw.steps, a.question_id);
      if (i < 0) {
        accepted.push(a);
        continue;
      }
      const key = sw.steps[i]!.key;
      // Bước chưa bắt đầu: chỉ mở được nếu là bước kế tiếp của bước đang làm (Đợt 2: hoặc bước đầu sau Listening/Reading)
      if (!started[key]) started = this.startStep({ ...sw, started_at: started }, firstStart, key, new Date(nowMs).toISOString());
      const w = toeicSwWindows({ ...sw, started_at: started }, firstStart, nowMs).steps[i]!;
      if (!w.started_at || w.locked) {
        lockedStep = key;
        continue;
      }
      if (a.answer.type === 'speaking' && isAnswered(a.answer)) await this.grading.assertRecordingUsable(userId, a.answer.recording_id);
      accepted.push(a);
    }
    if (accepted.length === 0 && answers.length > 0 && lockedStep) throw new Conflict('Step time is over', { reason: 'section_locked', step: lockedStep });
    return { accepted, started_at: started };
  }

  // ------------------------------------------------------------------ nộp
  /**
   * Trong transaction nộp bài: tạo bài chấm từng câu (module grading), ghi câu bỏ trống, attempt → `submitted` với kết quả chờ.
   * Trả `dispatch` (xếp job – gọi sau commit).
   */
  async submit(tx: DbOrTx, row: AttemptRow, draft: AttemptDraftState, answers: AnswerRow[], opts: { auto: boolean }): Promise<{ dispatch: () => Promise<void> }> {
    const sw = draft.toeic_sw!;
    const versions = await this.catalog.loadByVersionIds(draft.question_order.map((q) => q.question_version_id), tx);
    const answerByQ = new Map(answers.map((a) => [a.questionId, a]));
    const queued = await this.grading.enqueue(tx, {
      userId: row.userId,
      program: row.programCode as ProgramCode,
      attemptId: row.id,
      items: draft.question_order.map((o) => {
        const a = answerByQ.get(o.question_id);
        return { question_id: o.question_id, question_version_id: o.question_version_id, answer: (a?.answer as AnswerInput | null) ?? null, time_spent_ms: a?.timeSpentMs ?? null };
      }),
    });
    const byQ = new Map(queued.results.map((r) => [r.question_id, r]));
    const items: ToeicSwItem[] = draft.question_order.map((o) => {
      const q = versions.get(o.question_version_id);
      const t = q ? taskOf(q.content, row.programCode) : null;
      const r = byQ.get(o.question_id);
      const stepIdx = toeicSwStepIndexOf(sw.steps, o.question_id);
      const step = sw.steps[stepIdx];
      const number = step ? (step.numbers[step.question_ids.indexOf(o.question_id)] ?? o.order_no) : o.order_no;
      const status: ToeicSwItem['status'] = r?.status === 'queued' ? 'pending' : r?.status === 'unanswered' ? 'unanswered' : 'failed';
      return { question_id: o.question_id, question_version_id: o.question_version_id, number, section_code: o.section_code, task_type: t?.task_type ?? '', max_score: t?.max_score ?? 0, score: status === 'pending' ? null : 0, status, error_code: r?.error_code ?? null, submission_id: r?.submission_id ?? null };
    });
    const missing = draft.question_order.filter((o) => !answerByQ.has(o.question_id));
    if (missing.length) await tx.insert(learnAttemptAnswers).values(missing.map((o) => ({ attemptId: row.id, questionId: o.question_id, questionVersionId: o.question_version_id, answer: null, isCorrect: null, score: '0', flagged: false })));
    const kind: StepKind = sw.kind === 'hskk' ? 'hskk' : 'toeic_sw';
    const pending: ToeicSwResult = { status: 'grading', skill: sw.skill, raw_score: null, raw_max: items.reduce((t, i) => t + i.max_score, 0), scaled: null, level: null, level_max: TOEIC_SW_LEVEL_MAX[sw.skill], estimated: true, graded_count: 0, total: items.length, items, ...STRATEGIES[kind].pending(sw.skill, sw.level ?? null) };
    const breakdown: ScoreBreakdown = { ...this.breakdownOf(pending), auto_submitted: opts.auto };
    const timeSpent = Math.max(0, Math.round((Date.now() - row.startedAt.getTime()) / 1000));
    await tx.update(learnAttempts).set({ status: 'submitted', submittedAt: new Date(), timeSpentSec: timeSpent, scoreBreakdown: breakdown, draftState: { ...draft, last_saved_at: new Date().toISOString() } }).where(eq(learnAttempts.id, row.id));
    return { dispatch: queued.dispatch };
  }

  /** score_breakdown theo phần thi/kỹ năng (điểm câu = marks) từ kết quả S&W */
  private breakdownOf(r: ToeicSwResult): ScoreBreakdown {
    const bySection: ScoreBreakdown['by_section'] = {};
    const byType: ScoreBreakdown['by_question_type'] = {};
    let unanswered = 0;
    for (const it of r.items) {
      if (it.status === 'unanswered') unanswered++;
      const full = it.score !== null && it.max_score > 0 && it.score >= it.max_score;
      const s = (bySection[it.section_code] ??= { correct: 0, total: 0, avg_time_ms: null, score: null, community_avg_time_ms: null, marks: 0, max_marks: 0 });
      s.total++;
      if (full) s.correct++;
      s.marks = (s.marks ?? 0) + Math.round(it.score ?? 0);
      s.max_marks = (s.max_marks ?? 0) + it.max_score;
      s.score = r.status === 'graded' ? s.marks : null;
      // D8: phần thi HSKK (hskk_*) cũng là speaking – chỉ phần writing_* là essay
      const type = it.section_code.startsWith('writing') ? 'essay' : 'speaking';
      const bt = (byType[type] ??= { correct: 0, total: 0, marks: 0, max_marks: 0 });
      bt.total++;
      if (full) bt.correct++;
      bt.marks = (bt.marks ?? 0) + Math.round(it.score ?? 0);
      bt.max_marks = (bt.max_marks ?? 0) + it.max_score;
    }
    const skill: SkillBreakdown = {
      correct: r.items.filter((i) => i.score !== null && i.max_score > 0 && i.score >= i.max_score).length,
      total: r.items.length,
      marks: Math.round(r.raw_score ?? 0),
      max_marks: r.raw_max,
      scaled: r.scaled,
      range: null,
      avg_time_ms: null,
      community_avg_time_ms: null,
      by_subskill: {},
      by_topic: {},
    };
    return { by_section: bySection, by_question_type: byType, by_subskill: {}, by_topic: {}, unanswered, scale: STRATEGIES[kindOf(r)].scale(r), timeout_wrong: 0, diagnosis: null, by_skill: { [r.skill]: skill }, scaled: null, toeic_sw: r };
  }

  /**
   * Hợp nhất trạng thái bài chấm hiện tại vào danh sách câu (điểm câu = overall_score, kẹp thang câu; `round` = làm tròn số nguyên –
   * TOEIC; IELTS giữ band 0,5)
   */
  merge(items: ToeicSwItem[], rows: AttemptGradingRow[], round = true): ToeicSwItem[] {
    const bySub = new Map(rows.map((r) => [r.submission_id, r]));
    return items.map((it) => {
      if (!it.submission_id || it.status === 'unanswered') return it;
      const r = bySub.get(it.submission_id);
      if (!r) return it;
      const score = round ? Math.round(r.overall_score ?? 0) : (r.overall_score ?? 0);
      if (r.status === 'graded') return { ...it, status: 'graded', score: Math.min(it.max_score, Math.max(0, score)), error_code: null };
      if (r.status === 'failed' || r.status === 'cancelled') return { ...it, status: 'failed', score: 0, error_code: r.error_code ?? 'failed' };
      return { ...it, status: 'pending', score: null };
    });
  }

  // ------------------------------------------------------------------ hợp nhất điểm
  /** Mọi bài chấm của attempt đã xong → điểm đề + attempt `graded` + attempt.graded (idempotent; khoá hàng attempt) */
  async finalize(attemptId: string): Promise<boolean> {
    const payload = await this.dbs.db.transaction(async (tx) => {
      const [row] = await tx.select().from(learnAttempts).where(eq(learnAttempts.id, attemptId)).limit(1).for('update');
      if (!row || row.status !== 'submitted') return null;
      const draft = attemptDraftStateSchema.parse(row.draftState ?? {});
      const prev = (row.scoreBreakdown)?.toeic_sw;
      if (!draft.toeic_sw || !prev) return null;
      const items = this.merge(prev.items, await this.grading.rowsOf(attemptId, tx));
      if (items.some((i) => i.status === 'pending')) return null;
      const raw = items.reduce((t, i) => t + (i.score ?? 0), 0);
      // C7: 0–200 + mức năng lực; D8 HSKK: 0–100 có trọng số theo phần + đạt/chưa đạt (chiến lược theo loại đề)
      const kind = kindOf(prev);
      const result: ToeicSwResult = { ...prev, status: 'graded', raw_score: raw, ...STRATEGIES[kind].score(prev, items, raw), graded_count: items.filter((i) => i.status === 'graded').length, items };
      const scaled = result.scaled;
      const breakdown: ScoreBreakdown = { ...this.breakdownOf(result), auto_submitted: (row.scoreBreakdown)?.auto_submitted ?? false };
      const scored = items.filter((i) => (i.score ?? 0) > 0).length;
      const xp = attemptXp({ mode: row.mode, questionCount: items.length, correct: scored });
      breakdown.xp_earned = xp;
      // Điểm từng câu vào attempt_answers (is_correct null – không chấm đúng/sai)
      if (items.length) {
        const values = sql.join(items.map((i) => sql`(${i.question_id}::uuid, ${String(i.score ?? 0)}::numeric)`), sql`, `);
        await tx.execute(sql`update learn.attempt_answers aa set score = v.score from (values ${values}) as v(question_id, score) where aa.attempt_id = ${attemptId}::uuid and aa.question_id = v.question_id and aa.created_at >= ${row.startedAt.toISOString()}::timestamptz`);
      }
      await tx.update(learnAttempts).set({ status: 'graded', rawScore: String(raw), scaledScore: null, scoreBreakdown: breakdown }).where(eq(learnAttempts.id, attemptId));
      const p = {
        attempt_id: attemptId,
        user_id: row.userId,
        program: row.programCode,
        mode: row.mode,
        test_set_id: row.testSetId,
        section_id: row.sectionId,
        test_set_kind: 'full',
        plan_task_id: row.planTaskId,
        answered: items.filter((i) => i.status !== 'unanswered').length,
        raw_score: raw,
        max_score: result.raw_max,
        scaled_score: null,
        correct: scored,
        total: items.length,
        xp_earned: xp,
        auto_submitted: breakdown.auto_submitted ?? false,
        time_spent_sec: row.timeSpentSec ?? 0,
        wrong_question_ids: [] as string[],
        toeic_sw: { skill: result.skill, scaled, level: result.level, kind, ...(kind === 'hskk' ? { passed: result.passed ?? null } : {}) },
      };
      await this.outbox.write(tx, { aggregateType: 'attempt', aggregateId: attemptId, eventType: DOMAIN_EVENTS.ATTEMPT_GRADED, payload: p });
      return p;
    });
    if (!payload) return false;
    this.outbox.emitLocal(DOMAIN_EVENTS.ATTEMPT_GRADED, payload);
    this.logger.info({ attempt_id: attemptId, kind: payload.toeic_sw.kind, scaled: payload.toeic_sw.scaled }, 'step-format attempt graded');
    return true;
  }

  // ------------------------------------------------------------------ Đợt 1 (S190): chấm lại câu lỗi kỹ thuật
  /**
   * POST /attempts/{id}/regrade – chủ attempt, đề S&W đã nộp; câu `failed` vì lỗi kỹ thuật → chấm lại (tối đa 3 lần/attempt).
   * Kiểm đủ credit cho các câu chấm lại TRƯỚC (402); không tiêu quota đề. Attempt → `submitted` (đang chấm) rồi `graded` qua finalize.
   */
  async regrade(userId: string, attemptId: string): Promise<AttemptRegrade> {
    const [row] = await this.dbs.db.select().from(learnAttempts).where(eq(learnAttempts.id, attemptId)).limit(1);
    if (!row || row.userId !== userId) throw new NotFound('attempt', attemptId);
    const prev = row.scoreBreakdown?.toeic_sw;
    if (!prev) throw new ValidationFailed({ reason: 'not_toeic_sw', issues: [{ path: 'attemptId', message: 'Only TOEIC Speaking/Writing tests can be regraded' }] });
    if (row.status !== 'graded' && row.status !== 'submitted') throw new Conflict('Attempt is not submitted', { reason: 'not_submitted', status: row.status });
    const items = this.merge(prev.items, await this.grading.rowsOf(attemptId));
    const candidates = items.filter(isRegradableItem);
    if (!candidates.length) throw new Conflict('No technically failed item to regrade', { reason: 'nothing_to_regrade' });
    const round = (prev.regrades ?? 0) + 1;
    if (round > TOEIC_SW_MAX_REGRADES) throw new Conflict('Regrade limit reached', { reason: 'regrade_limit', max: TOEIC_SW_MAX_REGRADES });
    const loaded = await this.catalog.loadByVersionIds(candidates.map((c) => c.question_version_id));
    const required = candidates.reduce((t, c) => t + (taskOf(loaded.get(c.question_version_id)?.content ?? ({} as QuestionContent), row.programCode)?.credits ?? 0), 0);
    const balance = await this.credits.balance(userId);
    if (balance < required) throw new InsufficientCredits({ required, balance });

    const ids = new Set(candidates.map((c) => c.submission_id!));
    const { dispatch, count } = await this.dbs.db.transaction(async (tx) => {
      const [locked] = await tx.select().from(learnAttempts).where(eq(learnAttempts.id, attemptId)).limit(1).for('update');
      const cur = locked?.scoreBreakdown?.toeic_sw;
      if (!locked || !cur || (locked.status !== 'graded' && locked.status !== 'submitted') || (cur.regrades ?? 0) + 1 !== round) throw new Conflict('Attempt changed, retry', { reason: 'concurrent_regrade' });
      const r = await this.grading.regrade(tx, { attemptId, submissionIds: [...ids], round, errors: TOEIC_SW_REGRADABLE_ERRORS });
      const next: ToeicSwResult = { ...cur, status: 'grading', regrades: round, items: cur.items.map((i) => (i.submission_id && ids.has(i.submission_id) ? { ...i, status: 'pending', score: null, error_code: null } : i)) };
      await tx.update(learnAttempts).set({ status: 'submitted', scoreBreakdown: { ...this.breakdownOf(next), auto_submitted: locked.scoreBreakdown?.auto_submitted ?? false } }).where(eq(learnAttempts.id, attemptId));
      return r;
    });
    if (!count) throw new Conflict('No technically failed item to regrade', { reason: 'nothing_to_regrade' });
    await dispatch();
    this.logger.info({ attempt_id: attemptId, round, items: count }, 'toeic s&w regrade queued');
    return { attempt_id: attemptId, status: 'submitted', round, items: candidates.map((c) => ({ question_id: c.question_id, submission_id: c.submission_id!, previous_error: c.error_code! })), credits_required: required };
  }

  // ------------------------------------------------------------------ kết quả
  /** Kết quả đề S&W (đang chấm: trạng thái câu trực tiếp từ bài chấm; đã chấm: từ score_breakdown); null nếu không phải đề S&W */
  async resultOf(row: AttemptRow): Promise<AttemptResult | null> {
    const b = row.scoreBreakdown;
    const prev = b?.toeic_sw;
    if (!prev) return null;
    let sw: ToeicSwResult = prev;
    if (row.status === 'submitted') {
      const items = this.merge(prev.items, await this.grading.rowsOf(row.id));
      sw = { ...prev, items, graded_count: items.filter((i) => i.status === 'graded').length };
    }
    const breakdown = row.status === 'submitted' ? this.breakdownOf(sw) : b;
    return {
      attempt_id: row.id,
      raw_score: sw.raw_score ?? 0,
      scaled_score: null,
      scale: breakdown.scale,
      by_section: breakdown.by_section,
      by_question_type: breakdown.by_question_type,
      by_subskill: {},
      compared_to_previous: row.status === 'graded' ? await this.previous(row, sw.scaled) : null,
      diagnosis: null,
      xp_earned: b?.xp_earned ?? 0,
      scaled: null,
      by_topic: {},
      ...(breakdown.by_skill ? { by_skill: breakdown.by_skill } : {}),
      toeic_sw: sw,
    };
  }

  /** So với lần làm trước của CÙNG đề (điểm quy đổi 0–200) */
  private async previous(row: AttemptRow, scaled: number | null): Promise<AttemptResult['compared_to_previous']> {
    if (!row.testSetId || !row.submittedAt) return null;
    const [p] = await this.dbs.db
      .select({ id: learnAttempts.id, scaled: sql<string | null>`${learnAttempts.scoreBreakdown} -> 'toeic_sw' ->> 'scaled'` })
      .from(learnAttempts)
      .where(and(eq(learnAttempts.userId, row.userId), eq(learnAttempts.testSetId, row.testSetId), eq(learnAttempts.status, 'graded'), sql`${learnAttempts.id} <> ${row.id}`, sql`${learnAttempts.submittedAt} < ${row.submittedAt.toISOString()}::timestamptz`))
      .orderBy(desc(learnAttempts.submittedAt))
      .limit(1);
    if (!p) return null;
    const prevScaled = p.scaled === null ? null : Number(p.scaled);
    return { previous_attempt_id: p.id, scaled_delta: prevScaled !== null && scaled !== null ? scaled - prevScaled : null };
  }

  // ------------------------------------------------------------------ sự kiện chấm xong
  /** Job chấm cùng tiến trình (JOBS_INLINE / worker có Socket.IO) – hợp nhất ngay */
  @OnEvent(`local.${DOMAIN_EVENTS.SUBMISSION_GRADED}`)
  async onLocalGraded(p: { attempt_id?: string | null }): Promise<void> {
    if (p?.attempt_id) await this.finalize(p.attempt_id).catch((err: Error) => this.logger.warn({ err: err.message, attempt_id: p.attempt_id }, 'toeic s&w finalize failed'));
  }

  /** Giao qua outbox (job chạy ở worker khác tiến trình) – idempotent với nhánh local */
  @OnEvent(`outbox.${DOMAIN_EVENTS.SUBMISSION_GRADED}`)
  async onOutboxGraded(ev: { payload?: { attempt_id?: string | null } }): Promise<void> {
    await this.onLocalGraded({ attempt_id: ev?.payload?.attempt_id ?? null });
  }

  @OnEvent(`outbox.${DOMAIN_EVENTS.SUBMISSION_FAILED}`)
  async onOutboxFailed(ev: { payload?: { attempt_id?: string | null } }): Promise<void> {
    await this.onLocalGraded({ attempt_id: ev?.payload?.attempt_id ?? null });
  }

  /** Câu trả lời đã lưu của attempt (dùng khi nộp) */
  async answersOf(tx: DbOrTx, row: Pick<AttemptRow, 'id' | 'startedAt'>): Promise<AnswerRow[]> {
    return tx.select().from(learnAttemptAnswers).where(and(eq(learnAttemptAnswers.attemptId, row.id), gte(learnAttemptAnswers.createdAt, row.startedAt)));
  }
}
