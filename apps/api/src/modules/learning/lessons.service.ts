import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@allingo/db';
import {
  DOMAIN_EVENTS,
  XP_TABLE,
  gradeLessonCheck,
  nextLessonScore,
  normalizeLessonStepType,
  publicLessonStepContent,
  type LessonDetail,
  type LessonProgress,
  type LessonStepCompleteInput,
  type LessonStepResult,
  type LessonSummary,
} from '@allingo/schemas';
import { CLOCK, type Clock } from '../../shared/clock/clock.module.js';
import { DbService, type DbOrTx } from '../../shared/db/db.module.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { decodeCursor, encodeCursor } from '../../shared/http/cursor.js';
import { Conflict, Forbidden, NotFound, ValidationFailed } from '../../shared/http/errors.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { FeatureGateService } from '../billing/index.js';
import { CatalogQueryService } from '../catalog/index.js';
import { GamificationService } from './gamification/gamification.service.js';

const { learnLessonProgress } = schema;
type ProgressRow = typeof learnLessonProgress.$inferSelect;
type LessonRow = NonNullable<Awaited<ReturnType<CatalogQueryService['lessonWithSteps']>>>['lesson'];

/** Bài trả phí (`is_free = false`) khoá với gói Free của chương trình (A309 – cùng quy tắc bộ từ hệ thống); khách ẩn danh: khoá nếu không miễn phí */
function lockedFor(isFree: boolean, planKind: string | null): boolean {
  return !isFree && (planKind === null || planKind === 'free');
}

function progressDto(row: ProgressRow | undefined | null): LessonProgress | null {
  if (!row) return null;
  return {
    status: row.status === 'completed' ? 'completed' : 'in_progress',
    current_step: row.currentStep,
    completed_at: row.completedAt ? row.completedAt.toISOString() : null,
    score: row.score === null ? null : Number(row.score),
  };
}

/**
 * Đợt 1 – Bài học từng bước. Ở learning vì tiến độ nằm ở `learn.lesson_progress` (catalog tầng 1 không đọc bảng learn – CLAUDE.md
 * §5.1); nội dung lấy qua `CatalogQueryService` (chỉ bản `published`).
 *
 * - `step_no` = vị trí 1-based theo `sort_order` (không phụ thuộc giá trị sort_order thật – biên tập có thể chừa khoảng).
 * - Làm tuần tự: `current_step` = bước đang làm; bước sau đó → 409; bước trước đó → idempotent.
 * - Bước `check`: chấm bằng `grade()` (đáp án chỉ trả trong kết quả); sai vẫn sang bước sau; `score` = % đúng lần đầu.
 * - Bước cuối: `completed` + outbox `lesson.completed` (lộ trình tự xong task bài học – S103) + XP `lesson_completed` một lần
 *   + ngày học (chuỗi) trong CÙNG transaction.
 */
@Injectable()
export class LessonsService {
  private readonly logger = getLogger({ component: 'learning.lessons' });

  constructor(
    private readonly dbs: DbService,
    private readonly catalog: CatalogQueryService,
    private readonly gate: FeatureGateService,
    private readonly gamification: GamificationService,
    private readonly outbox: OutboxService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async planKindOf(userId: string | null, program: string): Promise<string | null> {
    if (!userId) return null;
    return (await this.gate.context(userId, program)).planKind;
  }

  private async progressOf(db: DbOrTx, userId: string, lessonIds: string[]): Promise<Map<string, ProgressRow>> {
    if (!lessonIds.length) return new Map();
    const rows = await db.select().from(learnLessonProgress).where(and(eq(learnLessonProgress.userId, userId), inArray(learnLessonProgress.lessonId, lessonIds)));
    return new Map(rows.map((r) => [r.lessonId, r]));
  }

  private summary(lesson: LessonRow, skillCode: string | null, stepCount: number, locked: boolean, progress: ProgressRow | undefined): LessonSummary {
    return {
      id: lesson.id,
      program: lesson.programCode,
      kind: lesson.kind,
      title: lesson.title,
      summary: lesson.summary ?? null,
      skill: skillCode,
      level: lesson.level ?? null,
      est_minutes: lesson.estMinutes ?? null,
      is_free: lesson.isFree,
      locked,
      progress: progressDto(progress),
      step_count: stepCount,
    };
  }

  async list(userId: string | null, q: { program: string; kind?: string; skill?: string; cursor?: string; limit: number }): Promise<{ data: LessonSummary[]; next_cursor: string | null }> {
    const after = decodeCursor<{ s: number; id: string }>(q.cursor);
    const rows = await this.catalog.lessons(q.program, { kind: q.kind, skill: q.skill, after: after && typeof after.s === 'number' && typeof after.id === 'string' ? after : null, limit: q.limit + 1 });
    const page = rows.slice(0, q.limit);
    const [planKind, progress] = await Promise.all([this.planKindOf(userId, q.program), userId ? this.progressOf(this.dbs.db, userId, page.map((r) => r.lesson.id)) : Promise.resolve(new Map<string, ProgressRow>())]);
    const last = page[page.length - 1];
    return {
      data: page.map((r) => this.summary(r.lesson, r.skillCode ?? null, r.stepCount, lockedFor(r.lesson.isFree, planKind), progress.get(r.lesson.id))),
      next_cursor: rows.length > q.limit && last ? encodeCursor({ s: last.lesson.sortOrder, id: last.lesson.id }) : null,
    };
  }

  async detail(userId: string | null, lessonId: string): Promise<LessonDetail> {
    const r = await this.catalog.lessonWithSteps(lessonId);
    if (!r) throw new NotFound('lesson', lessonId);
    const [planKind, progressMap] = await Promise.all([this.planKindOf(userId, r.lesson.programCode), userId ? this.progressOf(this.dbs.db, userId, [lessonId]) : Promise.resolve(new Map<string, ProgressRow>())]);
    const progress = progressMap.get(lessonId);
    const locked = lockedFor(r.lesson.isFree, planKind);
    const steps = r.steps.map((s, i) => {
      const stepType = normalizeLessonStepType(s.stepType);
      return {
        step_no: i + 1,
        step_type: stepType,
        content: publicLessonStepContent(stepType, s.content, locked),
        done: !!progress && (progress.status === 'completed' || i + 1 < progress.currentStep),
      };
    });
    const practiceRefs = locked
      ? []
      : steps.filter((s) => s.step_type === 'practice' || s.step_type === 'drill').map((s) => ({ step_no: s.step_no, ...s.content }));
    return {
      ...this.summary(r.lesson, r.skillCode, r.steps.length, locked, progress),
      steps,
      thread_id: progress?.chatThreadId ?? null,
      related: { grammar_topic_id: r.lesson.grammarTopicId ?? null, practice_refs: practiceRefs },
    };
  }

  async completeStep(userId: string, lessonId: string, stepNo: number, input: LessonStepCompleteInput): Promise<LessonStepResult> {
    const r = await this.catalog.lessonWithSteps(lessonId);
    if (!r) throw new NotFound('lesson', lessonId);
    const program = r.lesson.programCode;
    const planKind = await this.planKindOf(userId, program);
    if (lockedFor(r.lesson.isFree, planKind)) throw new Forbidden('Feature requires an upgrade', { feature: 'lesson', program, upgrade: true });
    const step = r.steps[stepNo - 1];
    if (!step) throw new NotFound('lesson_step', String(stepNo));
    const stepType = normalizeLessonStepType(step.stepType);
    const total = r.steps.length;

    // Bước check: chấm trước transaction (thuần, không I/O)
    let result: LessonStepResult['result'] = null;
    if (stepType === 'check') {
      if (!input.answer) throw new ValidationFailed({ reason: 'answer_required', step_no: stepNo }, 'Answer is required for a check step');
      const g = gradeLessonCheck(step.content, input.answer);
      if (!g) this.logger.warn({ lesson_id: lessonId, step_no: stepNo }, 'invalid check step content – completing without grading');
      else if (g.mismatch) throw new ValidationFailed({ reason: 'answer_type_mismatch', step_no: stepNo }, 'Answer type does not match the question');
      else result = { correct: g.correct, correct_answer: g.correct_answer, explanation: g.explanation };
    }
    // S11: đọc ngoài transaction trước (ngày theo múi giờ + quyền đóng băng chuỗi)
    const studyCtx = await this.gamification.studyDayContext(userId, program);

    const out = await this.dbs.db.transaction(async (tx) => {
      await tx.insert(learnLessonProgress).values({ userId, lessonId, startedAt: new Date(this.clock.now()) }).onConflictDoNothing();
      const [row] = await tx.select().from(learnLessonProgress).where(and(eq(learnLessonProgress.userId, userId), eq(learnLessonProgress.lessonId, lessonId))).for('update').limit(1);
      const cur = row!;
      if (cur.status !== 'completed' && stepNo > cur.currentStep) {
        throw new Conflict('Complete the previous steps first', { reason: 'step_out_of_order', current_step: cur.currentStep });
      }
      // Ôn lại bước đã xong (hoặc bài đã hoàn thành) → không đổi tiến độ/điểm
      if (cur.status === 'completed' || stepNo < cur.currentStep) return { row: cur, completedNow: false, xp: 0 };

      let score = cur.score === null ? null : Number(cur.score);
      if (stepType === 'check' && result) {
        const prevChecks = r.steps.slice(0, stepNo - 1).filter((s) => normalizeLessonStepType(s.stepType) === 'check').length;
        score = nextLessonScore(score, prevChecks, result.correct);
      }
      const completedNow = stepNo >= total;
      const now = new Date(this.clock.now());
      const [updated] = await tx
        .update(learnLessonProgress)
        .set({
          currentStep: Math.min(stepNo + 1, total + 1),
          score: score === null ? null : score.toFixed(2),
          ...(completedNow ? { status: 'completed', completedAt: now } : {}),
        })
        .where(and(eq(learnLessonProgress.userId, userId), eq(learnLessonProgress.lessonId, lessonId)))
        .returning();
      let xp = 0;
      if (completedNow) {
        await this.outbox.write(tx, { aggregateType: 'lesson', aggregateId: lessonId, eventType: DOMAIN_EVENTS.LESSON_COMPLETED, payload: { user_id: userId, lesson_id: lessonId, program, score } });
        xp = await this.gamification.awardXp(tx, userId, 'lesson_completed', XP_TABLE.lesson_completed, { type: 'lesson', id: lessonId });
        if (xp) await this.gamification.recordStudyDay(tx, userId, program, studyCtx);
      }
      return { row: updated!, completedNow, xp };
    });
    // Phản hồi nhanh trong cùng process (lộ trình tự xong task); relay outbox vẫn giao cho consumer ngoài process – idempotent
    if (out.completedNow) this.outbox.emitLocal(DOMAIN_EVENTS.LESSON_COMPLETED, { user_id: userId, lesson_id: lessonId, program });

    const progress = progressDto(out.row)!;
    return {
      lesson_id: lessonId,
      step_no: stepNo,
      done: true,
      result,
      progress,
      next_step: progress.status === 'completed' ? (stepNo < total ? stepNo + 1 : null) : progress.current_step <= total ? progress.current_step : null,
      lesson_completed: out.completedNow,
      xp_earned: out.xp,
    };
  }
}
