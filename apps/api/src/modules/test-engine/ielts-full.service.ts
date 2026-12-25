import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { and, desc, eq, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { ieltsSpeakingCriteriaOf, ieltsSpeakingTestBand, ieltsWritingTestBand, scoreByProgram, isIeltsModule, type IeltsModule } from '@allingo/scoring';
import {
  attemptDraftStateSchema,
  attemptXp,
  DOMAIN_EVENTS,
  IELTS_WS_GRACE_SEC,
  ieltsWsPlan,
  isIeltsWsSection,
  isRegradableItem,
  skillOfSection,
  speakingTaskOf,
  TOEIC_SW_MAX_REGRADES,
  TOEIC_SW_REGRADABLE_ERRORS,
  toeicSwPlanTotalSec,
  toeicSwStepIndexOf,
  writingTaskOf,
  type AnswerInput,
  type AttemptDraftState,
  type AttemptRegrade,
  type AttemptResult,
  type IeltsWsResult,
  type ProgramCode,
  type QuestionContent,
  type ScoreBreakdown,
  type SwAutoSummary,
  type ToeicSwDraft,
  type ToeicSwItem,
} from '@allingo/schemas';
import { DbService, type DbOrTx } from '../../shared/db/db.module.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { Conflict, FeatureDisabled, InsufficientCredits, NotFound, ValidationFailed } from '../../shared/http/errors.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { CreditService, FeatureFlagService, FeatureGateService } from '../billing/index.js';
import { CatalogQueryService, type LoadedQuestion } from '../catalog/index.js';
import { AttemptGradingService, SPEAKING_FLAG, WRITING_FLAG, type AttemptGradingRow } from '../grading/index.js';
import { ToeicSwService } from './toeic-sw.service.js';

const { learnAttempts, learnAttemptAnswers } = schema;
type AttemptRow = typeof learnAttempts.$inferSelect;
type AnswerRow = typeof learnAttemptAnswers.$inferSelect;

/** Dư thời gian của hạn chung so với tổng các bước W/S (chuyển bước, tải ghi âm Part cuối) */
const WS_DEADLINE_SLACK_SEC = 180;
const BAND_MAX = 9;

/** Phần tự chấm (Listening/Reading) đã chấm trong transaction nộp – AttemptsService.autoGrade */
export interface IeltsAutoPart {
  breakdown: ScoreBreakdown;
  summary: SwAutoSummary;
}

const isWriting = (sectionCode: string) => sectionCode.startsWith('writing_');

/**
 * Đợt 2 – đề IELTS đầy đủ 4 kỹ năng trong test engine (A331–A336): Listening → Reading theo đồng hồ kỹ năng của C3, Writing →
 * Speaking theo bước (`toeic_sw.kind = ielts_ws`, cơ chế C7):
 * - mở attempt: chỉ Exam Mode, kill-switch + quyền grade_writing/grade_speaking, đủ credit cho mọi Task/Part;
 * - nộp: L/R chấm ngay (AttemptsService), mỗi Task/Part thành một bài chấm AI cùng transaction; attempt `submitted`;
 * - hợp nhất: mọi bài chấm xong → band Writing (Task 2 × 2), Speaking (trung bình tiêu chí), overall 4 kỹ năng = `scaled_score`,
 *   attempt `graded` + outbox `attempt.graded` (payload phần L/R chốt lúc nộp – sổ lỗi, lộ trình, thống kê như đề thường).
 */
@Injectable()
export class IeltsFullService {
  private readonly logger = getLogger({ component: 'test-engine.ielts-full' });

  constructor(
    private readonly dbs: DbService,
    private readonly outbox: OutboxService,
    private readonly catalog: CatalogQueryService,
    private readonly flags: FeatureFlagService,
    private readonly gate: FeatureGateService,
    private readonly credits: CreditService,
    private readonly grading: AttemptGradingService,
    private readonly sw: ToeicSwService,
  ) {}

  // ------------------------------------------------------------------ mở attempt
  /**
   * Kế hoạch bước W/S của đề IELTS `full` (null = đề không có Writing/Speaking → luồng C3). Kiểm chế độ, kill-switch, quyền, credit
   * TRƯỚC khi tiêu quota đề. `afterSkills` = đề có phần L/R chạy đồng hồ kỹ năng trước (bước đầu bắt đầu sau Reading).
   */
  async prepare(userId: string, program: ProgramCode, kind: string, mode: string, questions: LoadedQuestion[], afterSkills: boolean): Promise<{ draft: ToeicSwDraft; totalSec: number } | null> {
    if (program !== 'ielts' || kind !== 'full') return null;
    const steps = ieltsWsPlan(questions.map((q) => ({ question_id: q.question_id, section_code: q.section_code, content: q.content })));
    if (!steps) return null;
    if (mode !== 'exam') throw new ValidationFailed({ reason: 'exam_only', issues: [{ path: 'mode', message: 'IELTS full tests with Writing and Speaking can only be taken in exam mode' }] });
    for (const skill of new Set(steps.map((s) => s.skill ?? 'writing'))) {
      const flag = skill === 'writing' ? WRITING_FLAG : SPEAKING_FLAG;
      if (!(await this.flags.isEnabled(flag, { userId, program }))) throw new FeatureDisabled(flag);
      await this.gate.check(userId, program, skill === 'writing' ? 'grade_writing' : 'grade_speaking');
    }
    const cost = await this.grading.estimateCredits(program, questions.filter((q) => isIeltsWsSection(q.section_code)).map((q) => q.content));
    const balance = await this.credits.balance(userId);
    if (balance < cost) throw new InsufficientCredits({ required: cost, balance });
    return {
      draft: { kind: 'ielts_ws', skill: steps[0]!.skill ?? 'writing', grace_sec: IELTS_WS_GRACE_SEC, steps, started_at: {}, after_skills: afterSkills, auto: null },
      totalSec: toeicSwPlanTotalSec(steps) + WS_DEADLINE_SLACK_SEC,
    };
  }

  /** Câu thuộc phần bước W/S của attempt */
  static wsQuestionIds(sw: ToeicSwDraft): Set<string> {
    return new Set(sw.steps.flatMap((s) => s.question_ids));
  }

  // ------------------------------------------------------------------ nộp
  /**
   * Trong transaction nộp (sau khi AttemptsService đã chấm L/R): tạo bài chấm từng Task/Part, ghi câu W/S bỏ trống, attempt →
   * `submitted` với band L/R + W/S chờ. Trả `dispatch` (xếp job – gọi sau commit).
   */
  async submit(tx: DbOrTx, row: AttemptRow, draft: AttemptDraftState, auto: IeltsAutoPart, answers: AnswerRow[], opts: { auto: boolean; timeSpentSec: number }): Promise<{ dispatch: () => Promise<void> }> {
    const sw = draft.toeic_sw!;
    const wsIds = IeltsFullService.wsQuestionIds(sw);
    const order = draft.question_order.filter((o) => wsIds.has(o.question_id));
    const versions = await this.catalog.loadByVersionIds(order.map((o) => o.question_version_id), tx);
    const answerByQ = new Map(answers.map((a) => [a.questionId, a]));
    const queued = await this.grading.enqueue(tx, {
      userId: row.userId,
      program: row.programCode as ProgramCode,
      attemptId: row.id,
      items: order.map((o) => {
        const a = answerByQ.get(o.question_id);
        return { question_id: o.question_id, question_version_id: o.question_version_id, answer: (a?.answer as AnswerInput | null) ?? null, time_spent_ms: a?.timeSpentMs ?? null };
      }),
    });
    const byQ = new Map(queued.results.map((r) => [r.question_id, r]));
    const items: ToeicSwItem[] = order.map((o) => {
      const q = versions.get(o.question_version_id);
      const r = byQ.get(o.question_id);
      const step = sw.steps[toeicSwStepIndexOf(sw.steps, o.question_id)];
      const number = step ? (step.numbers[step.question_ids.indexOf(o.question_id)] ?? o.order_no) : o.order_no;
      const status: ToeicSwItem['status'] = r?.status === 'queued' ? 'pending' : r?.status === 'unanswered' ? 'unanswered' : 'failed';
      return { question_id: o.question_id, question_version_id: o.question_version_id, number, section_code: o.section_code, task_type: q ? taskTypeOf(q.content) : '', max_score: BAND_MAX, score: status === 'pending' ? null : 0, status, error_code: r?.error_code ?? null, submission_id: r?.submission_id ?? null };
    });
    const missing = order.filter((o) => !answerByQ.has(o.question_id));
    if (missing.length) await tx.insert(learnAttemptAnswers).values(missing.map((o) => ({ attemptId: row.id, questionId: o.question_id, questionVersionId: o.question_version_id, answer: null, isCorrect: null, score: '0', flagged: false })));
    const bands = this.bandsOf(auto.breakdown);
    const pending: IeltsWsResult = { status: 'grading', items, writing: { band: null, task1: null, task2: null }, speaking: { band: null, criteria: null }, bands: { ...bands, writing: null, speaking: null }, overall: null, estimated: true, graded_count: 0, total: items.length };
    const breakdown = this.withWs(auto.breakdown, pending, opts.auto);
    await tx
      .update(learnAttempts)
      .set({ status: 'submitted', submittedAt: new Date(), timeSpentSec: opts.timeSpentSec, rawScore: String(auto.summary.raw_score), scaledScore: null, scoreBreakdown: breakdown, draftState: { ...draft, toeic_sw: { ...sw, auto: auto.summary }, last_saved_at: new Date().toISOString() } })
      .where(eq(learnAttempts.id, row.id));
    return { dispatch: queued.dispatch };
  }

  /** Band L/R đã tự chấm (by_skill.*.scaled) */
  private bandsOf(b: ScoreBreakdown): { listening: number | null; reading: number | null } {
    return { listening: b.by_skill?.listening?.scaled ?? null, reading: b.by_skill?.reading?.scaled ?? null };
  }

  /** score_breakdown = phần L/R + phần thi W/S (điểm Task/Part theo band) + ielts_ws */
  private withWs(lr: ScoreBreakdown, ws: IeltsWsResult, autoSubmitted: boolean): ScoreBreakdown {
    const bySection = { ...lr.by_section };
    const byType = { ...lr.by_question_type };
    for (const it of ws.items) {
      const graded = ws.status === 'graded';
      bySection[it.section_code] = { correct: 0, total: (bySection[it.section_code]?.total ?? 0) + 1, avg_time_ms: null, score: graded ? (it.score ?? 0) : null, community_avg_time_ms: null };
      const type = isWriting(it.section_code) ? 'essay' : 'speaking';
      byType[type] = { correct: 0, total: (byType[type]?.total ?? 0) + 1 };
    }
    const bySkill = { ...(lr.by_skill ?? {}) };
    for (const skill of ['writing', 'speaking'] as const) {
      const its = ws.items.filter((i) => (skill === 'writing') === isWriting(i.section_code));
      if (!its.length) continue;
      bySkill[skill] = { correct: 0, total: its.length, scaled: ws.bands[skill], range: null, avg_time_ms: null, community_avg_time_ms: null, by_subskill: {}, by_topic: {} };
    }
    const scale = { ...lr.scale, bands: { ...((lr.scale.bands as Record<string, number> | undefined) ?? {}), ...(ws.bands.writing !== null ? { writing: ws.bands.writing } : {}), ...(ws.bands.speaking !== null ? { speaking: ws.bands.speaking } : {}) }, band: ws.overall, partial: ws.overall === null };
    return { ...lr, by_section: bySection, by_question_type: byType, by_skill: bySkill, scale, auto_submitted: autoSubmitted, ielts_ws: ws };
  }

  // ------------------------------------------------------------------ hợp nhất band
  /** Band W/S từ trạng thái bài chấm (Task/Part chưa chấm xong → null cả kỹ năng) */
  private compute(items: ToeicSwItem[], rows: AttemptGradingRow[]): Pick<IeltsWsResult, 'writing' | 'speaking'> {
    const bySub = new Map(rows.map((r) => [r.submission_id, r]));
    const writing = items.filter((i) => isWriting(i.section_code));
    const speaking = items.filter((i) => !isWriting(i.section_code));
    const taskBand = (code: string) => {
      const it = writing.find((i) => i.section_code === code);
      return it ? (it.status === 'graded' ? (it.score ?? 0) : 0) : null;
    };
    const t1 = taskBand('writing_task1');
    const t2 = taskBand('writing_task2');
    const writingDone = writing.every((i) => i.status !== 'pending');
    const speakingDone = speaking.every((i) => i.status !== 'pending');
    const parts = speaking.map((i) => (i.status === 'graded' && i.submission_id ? ieltsSpeakingCriteriaOf(bySub.get(i.submission_id)?.criteria ?? null) : null));
    const sp = speaking.length ? ieltsSpeakingTestBand(parts) : null;
    return {
      writing: { band: writing.length && writingDone ? ieltsWritingTestBand(t1, t2) : null, task1: t1, task2: t2 },
      speaking: { band: sp && speakingDone ? sp.band : null, criteria: sp && speakingDone ? sp.criteria : null },
    };
  }

  /** Mọi Task/Part đã chấm xong → band 4 kỹ năng + attempt `graded` + attempt.graded (idempotent; khoá hàng attempt) */
  async finalize(attemptId: string): Promise<boolean> {
    const payload = await this.dbs.db.transaction(async (tx) => {
      const [row] = await tx.select().from(learnAttempts).where(eq(learnAttempts.id, attemptId)).limit(1).for('update');
      if (!row || row.status !== 'submitted') return null;
      const prev = row.scoreBreakdown?.ielts_ws;
      const draft = attemptDraftStateSchema.parse(row.draftState ?? {});
      const sw = draft.toeic_sw;
      if (!prev || !sw || sw.kind !== 'ielts_ws') return null;
      const rows = await this.grading.rowsOf(attemptId, tx);
      const items = this.sw.merge(prev.items, rows, false);
      if (items.some((i) => i.status === 'pending')) return null;
      const ws = this.compute(items, rows);
      const lrSections = Object.fromEntries(Object.entries(row.scoreBreakdown!.by_section).filter(([code]) => !isIeltsWsSection(code)).map(([code, s]) => [code, { marks: s.marks ?? s.correct, max_marks: s.max_marks ?? s.total }]));
      const fmtModule = draft.ielts_format?.module;
      const module: IeltsModule | null = isIeltsModule(fmtModule) ? fmtModule : null;
      const extra: Partial<Record<'writing' | 'speaking', number>> = {};
      if (ws.writing.band !== null) extra.writing = ws.writing.band;
      if (ws.speaking.band !== null) extra.speaking = ws.speaking.band;
      const scored = scoreByProgram({ program: row.programCode, kind: 'band', bySection: lrSections, skillOf: (code) => skillOfSection(row.programCode, code), module, extra_bands: extra });
      const bands = scored.scale.bands as Partial<Record<'listening' | 'reading' | 'writing' | 'speaking', number>> | undefined;
      const result: IeltsWsResult = {
        ...prev,
        status: 'graded',
        items,
        ...ws,
        bands: { listening: bands?.listening ?? null, reading: bands?.reading ?? null, writing: ws.writing.band, speaking: ws.speaking.band },
        overall: scored.value,
        graded_count: items.filter((i) => i.status === 'graded').length,
      };
      const lrBreakdown: ScoreBreakdown = { ...row.scoreBreakdown!, scale: scored.scale, by_section: Object.fromEntries(Object.entries(row.scoreBreakdown!.by_section).filter(([code]) => !isIeltsWsSection(code))), by_question_type: Object.fromEntries(Object.entries(row.scoreBreakdown!.by_question_type).filter(([t]) => t !== 'essay' && t !== 'speaking')), by_skill: Object.fromEntries(Object.entries(row.scoreBreakdown!.by_skill ?? {}).filter(([k]) => k !== 'writing' && k !== 'speaking')) };
      const breakdown = this.withWs(lrBreakdown, result, row.scoreBreakdown?.auto_submitted ?? false);
      const summary = sw.auto ?? { correct: 0, total: 0, answered: 0, raw_score: 0, max_score: 0, wrong_question_ids: [], test_set_kind: 'full' };
      const answeredWs = items.filter((i) => i.status !== 'unanswered').length;
      const xp = attemptXp({ mode: row.mode, questionCount: summary.total + items.length, correct: summary.correct + items.filter((i) => (i.score ?? 0) > 0).length });
      breakdown.xp_earned = xp;
      // Band từng Task/Part vào attempt_answers (is_correct null – không chấm đúng/sai)
      if (items.length) {
        const values = sql.join(items.map((i) => sql`(${i.question_id}::uuid, ${String(i.score ?? 0)}::numeric)`), sql`, `);
        await tx.execute(sql`update learn.attempt_answers aa set score = v.score from (values ${values}) as v(question_id, score) where aa.attempt_id = ${attemptId}::uuid and aa.question_id = v.question_id and aa.created_at >= ${row.startedAt.toISOString()}::timestamptz`);
      }
      await tx.update(learnAttempts).set({ status: 'graded', scaledScore: scored.value !== null ? String(scored.value) : null, scoreBreakdown: breakdown }).where(eq(learnAttempts.id, attemptId));
      const p = {
        attempt_id: attemptId,
        user_id: row.userId,
        program: row.programCode,
        mode: row.mode,
        test_set_id: row.testSetId,
        section_id: row.sectionId,
        test_set_kind: summary.test_set_kind ?? 'full',
        plan_task_id: row.planTaskId,
        answered: summary.answered + answeredWs,
        raw_score: summary.raw_score,
        max_score: summary.max_score,
        scaled_score: scored.value,
        correct: summary.correct,
        total: summary.total + items.length,
        xp_earned: xp,
        auto_submitted: breakdown.auto_submitted ?? false,
        time_spent_sec: row.timeSpentSec ?? 0,
        wrong_question_ids: summary.wrong_question_ids,
        ielts_ws: { bands: result.bands, overall: result.overall },
      };
      await this.outbox.write(tx, { aggregateType: 'attempt', aggregateId: attemptId, eventType: DOMAIN_EVENTS.ATTEMPT_GRADED, payload: p });
      return p;
    });
    if (!payload) return false;
    this.outbox.emitLocal(DOMAIN_EVENTS.ATTEMPT_GRADED, payload);
    this.logger.info({ attempt_id: attemptId, overall: payload.scaled_score }, 'ielts full attempt graded');
    return true;
  }

  // ------------------------------------------------------------------ kết quả
  /** Kết quả đề IELTS 4 kỹ năng (đang chấm: trạng thái Task/Part trực tiếp từ bài chấm); null nếu không phải đề này */
  async resultOf(row: AttemptRow): Promise<AttemptResult | null> {
    const b = row.scoreBreakdown;
    const prev = b?.ielts_ws;
    if (!b || !prev) return null;
    let ws: IeltsWsResult = prev;
    if (row.status === 'submitted') {
      const rows = await this.grading.rowsOf(row.id);
      const items = this.sw.merge(prev.items, rows, false);
      ws = { ...prev, items, graded_count: items.filter((i) => i.status === 'graded').length };
    }
    return {
      attempt_id: row.id,
      raw_score: Number(row.rawScore ?? 0),
      scaled_score: row.status === 'graded' ? ws.overall : null,
      scale: b.scale,
      by_section: b.by_section,
      by_question_type: b.by_question_type,
      by_subskill: b.by_subskill,
      compared_to_previous: row.status === 'graded' ? await this.previous(row, ws.overall) : null,
      diagnosis: b.diagnosis ?? null,
      xp_earned: b.xp_earned ?? 0,
      scaled: null,
      by_topic: b.by_topic ?? {},
      ...(b.by_skill ? { by_skill: b.by_skill } : {}),
      ielts_ws: ws,
    };
  }

  /** So với lần làm trước của CÙNG đề (band tổng) */
  private async previous(row: AttemptRow, overall: number | null): Promise<AttemptResult['compared_to_previous']> {
    if (!row.testSetId || !row.submittedAt) return null;
    const [p] = await this.dbs.db
      .select({ id: learnAttempts.id, scaled: learnAttempts.scaledScore })
      .from(learnAttempts)
      .where(and(eq(learnAttempts.userId, row.userId), eq(learnAttempts.testSetId, row.testSetId), eq(learnAttempts.status, 'graded'), sql`${learnAttempts.id} <> ${row.id}`, sql`${learnAttempts.submittedAt} < ${row.submittedAt.toISOString()}::timestamptz`))
      .orderBy(desc(learnAttempts.submittedAt))
      .limit(1);
    if (!p) return null;
    const prev = p.scaled === null ? null : Number(p.scaled);
    return { previous_attempt_id: p.id, scaled_delta: prev !== null && overall !== null ? Math.round((overall - prev) * 100) / 100 : null };
  }

  // ------------------------------------------------------------------ chấm lại Task/Part lỗi kỹ thuật (S190 – áp dụng đề IELTS)
  async regrade(userId: string, attemptId: string): Promise<AttemptRegrade> {
    const [row] = await this.dbs.db.select().from(learnAttempts).where(eq(learnAttempts.id, attemptId)).limit(1);
    if (!row || row.userId !== userId) throw new NotFound('attempt', attemptId);
    const prev = row.scoreBreakdown?.ielts_ws;
    if (!prev) throw new ValidationFailed({ reason: 'not_toeic_sw', issues: [{ path: 'attemptId', message: 'Only tests with Speaking/Writing items can be regraded' }] });
    if (row.status !== 'graded' && row.status !== 'submitted') throw new Conflict('Attempt is not submitted', { reason: 'not_submitted', status: row.status });
    const items = this.sw.merge(prev.items, await this.grading.rowsOf(attemptId), false);
    const candidates = items.filter(isRegradableItem);
    if (!candidates.length) throw new Conflict('No technically failed item to regrade', { reason: 'nothing_to_regrade' });
    const round = (prev.regrades ?? 0) + 1;
    if (round > TOEIC_SW_MAX_REGRADES) throw new Conflict('Regrade limit reached', { reason: 'regrade_limit', max: TOEIC_SW_MAX_REGRADES });
    const loaded = await this.catalog.loadByVersionIds(candidates.map((c) => c.question_version_id));
    const required = await this.grading.estimateCredits(row.programCode as ProgramCode, candidates.map((c) => loaded.get(c.question_version_id)?.content).filter((c): c is QuestionContent => !!c));
    const balance = await this.credits.balance(userId);
    if (balance < required) throw new InsufficientCredits({ required, balance });

    const ids = new Set(candidates.map((c) => c.submission_id!));
    const { dispatch, count } = await this.dbs.db.transaction(async (tx) => {
      const [locked] = await tx.select().from(learnAttempts).where(eq(learnAttempts.id, attemptId)).limit(1).for('update');
      const cur = locked?.scoreBreakdown?.ielts_ws;
      if (!locked || !cur || (locked.status !== 'graded' && locked.status !== 'submitted') || (cur.regrades ?? 0) + 1 !== round) throw new Conflict('Attempt changed, retry', { reason: 'concurrent_regrade' });
      const r = await this.grading.regrade(tx, { attemptId, submissionIds: [...ids], round, errors: TOEIC_SW_REGRADABLE_ERRORS });
      const next: IeltsWsResult = {
        ...cur,
        status: 'grading',
        regrades: round,
        overall: null,
        items: cur.items.map((i) => (i.submission_id && ids.has(i.submission_id) ? { ...i, status: 'pending', score: null, error_code: null } : i)),
      };
      await tx.update(learnAttempts).set({ status: 'submitted', scaledScore: null, scoreBreakdown: { ...locked.scoreBreakdown!, scale: { ...locked.scoreBreakdown!.scale, band: null, partial: true }, ielts_ws: next } }).where(eq(learnAttempts.id, attemptId));
      return r;
    });
    if (!count) throw new Conflict('No technically failed item to regrade', { reason: 'nothing_to_regrade' });
    await dispatch();
    this.logger.info({ attempt_id: attemptId, round, items: count }, 'ielts full regrade queued');
    return { attempt_id: attemptId, status: 'submitted', round, items: candidates.map((c) => ({ question_id: c.question_id, submission_id: c.submission_id!, previous_error: c.error_code! })), credits_required: required };
  }

  // ------------------------------------------------------------------ sự kiện chấm xong
  @OnEvent(`local.${DOMAIN_EVENTS.SUBMISSION_GRADED}`)
  async onLocalGraded(p: { attempt_id?: string | null }): Promise<void> {
    if (p?.attempt_id) await this.finalize(p.attempt_id).catch((err: Error) => this.logger.warn({ err: err.message, attempt_id: p.attempt_id }, 'ielts full finalize failed'));
  }

  @OnEvent(`outbox.${DOMAIN_EVENTS.SUBMISSION_GRADED}`)
  async onOutboxGraded(ev: { payload?: { attempt_id?: string | null } }): Promise<void> {
    await this.onLocalGraded({ attempt_id: ev?.payload?.attempt_id ?? null });
  }

  @OnEvent(`outbox.${DOMAIN_EVENTS.SUBMISSION_FAILED}`)
  async onOutboxFailed(ev: { payload?: { attempt_id?: string | null } }): Promise<void> {
    await this.onLocalGraded({ attempt_id: ev?.payload?.attempt_id ?? null });
  }
}

/** task_type của câu W/S (để hiển thị/nhãn) */
function taskTypeOf(content: QuestionContent): string {
  if (content.type === 'essay') return writingTaskOf(content.task_type)?.type ?? content.task_type;
  if (content.type === 'speaking') return speakingTaskOf(content.task_type)?.type ?? content.task_type;
  return '';
}
