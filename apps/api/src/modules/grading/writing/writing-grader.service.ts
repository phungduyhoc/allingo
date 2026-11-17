import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@allingo/db';
import {
  DOMAIN_EVENTS,
  JOB_NAMES,
  type GradeWritingHskOutput,
  type GradeWritingIeltsOutput,
  type GradeWritingToeicOutput,
  type ProgramCode,
  type SubmissionGradedEvent,
  type WritingOutline,
} from '@allingo/schemas';
import { CLOCK, type Clock } from '../../../shared/clock/clock.module.js';
import { DbService } from '../../../shared/db/db.module.js';
import { OutboxService } from '../../../shared/events/outbox.service.js';
import { InsufficientCredits } from '../../../shared/http/errors.js';
import { JobsService } from '../../../shared/queue/jobs.service.js';
import { getLogger } from '../../../shared/telemetry/logger.js';
import { AiGatewayService, AiTaskFailedError } from '../../ai-gateway/index.js';
import { FeatureGateService } from '../../billing/index.js';
import { EnrollmentsService, UsersService } from '../../iam/index.js';
import {
  gradingVariables,
  minWordsOf,
  normalizeIeltsOutput,
  normalizeToeicOutput,
  type NormalizedResult,
  normalizeHskOutput,
} from './writing-result.js';
import { WritingTasksService } from './writing-tasks.service.js';

const { learnSubmissions, learnGradingResults } = schema;

/** Mã lỗi lưu ở learn.submissions.error / Submission.error_code */
export type GradeFailureCode = 'ai_failed' | 'ai_timeout' | 'not_configured' | 'insufficient_credits' | 'internal';

export function failureCodeOf(err: unknown): GradeFailureCode {
  if (err instanceof InsufficientCredits) return 'insufficient_credits';
  if (err instanceof AiTaskFailedError)
    return err.reason === 'timeout' ? 'ai_timeout' : err.reason === 'not_configured' ? 'not_configured' : 'ai_failed';
  return 'internal';
}

/**
 * Job `grade.writing` (hàng đợi grading, jobId = submission id – idempotent, CLAUDE.md §5.5): nạp bài + phiên bản đề →
 * AiGateway.runTask (grade_writing_ielts | grade_writing_toeic; Zod → repair → fallback – §5.3) → trong CÙNG transaction:
 * trừ credit (gateway), ghi learn.grading_results, submission `graded`, outbox `submission.graded` (§5.6, §5.12) → Socket.IO.
 * Thất bại → `failed` + mã lỗi, không trừ credit, hoàn quota; không ném lại (gateway đã retry/fallback; BullMQ không chạy lại vô ích).
 */
@Injectable()
export class WritingGraderService implements OnModuleInit {
  private readonly logger = getLogger({ component: 'grading.writing' });

  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly dbs: DbService,
    private readonly jobs: JobsService,
    private readonly gateway: AiGatewayService,
    private readonly gate: FeatureGateService,
    private readonly tasks: WritingTasksService,
    private readonly users: UsersService,
    private readonly enrollments: EnrollmentsService,
    private readonly outbox: OutboxService,
  ) {}

  onModuleInit(): void {
    this.jobs.register('grading', JOB_NAMES.GRADE_WRITING, (p) => this.grade(String(p.submission_id)));
  }

  async grade(submissionId: string): Promise<{ status: string; overall_score?: number | null; error_code?: string }> {
    const [row] = await this.dbs.db
      .select()
      .from(learnSubmissions)
      .where(eq(learnSubmissions.id, submissionId))
      .limit(1);
    if (!row) return { status: 'missing' };
    if (row.status === 'graded' || row.status === 'failed' || row.status === 'cancelled') return { status: row.status };
    // Chạy lại sau sự cố giữa chừng: kết quả đã ghi → chỉ chốt trạng thái (không gọi model/trừ credit lần hai)
    const [existing] = await this.dbs.db
      .select({ id: learnGradingResults.id, overall: learnGradingResults.overallScore })
      .from(learnGradingResults)
      .where(eq(learnGradingResults.submissionId, row.id))
      .limit(1);
    if (existing) {
      await this.dbs.db
        .update(learnSubmissions)
        .set({ status: 'graded', gradedAt: row.gradedAt ?? new Date(this.clock.now()), error: null })
        .where(eq(learnSubmissions.id, row.id));
      return { status: 'graded', overall_score: existing.overall === null ? null : Number(existing.overall) };
    }
    await this.dbs.db
      .update(learnSubmissions)
      .set({ status: 'processing' })
      .where(and(eq(learnSubmissions.id, row.id), inArray(learnSubmissions.status, ['queued', 'processing'])));

    const program = row.programCode as ProgramCode;
    try {
      const task = row.promptRefId ? await this.tasks.byVersion(row.promptRefId) : null;
      if (!task) throw new Error('writing task version not found');
      const { def, prompt } = task;
      const text = row.textBody ?? '';
      const wordCount = row.wordCount ?? 0;
      const minWords = minWordsOf(def, prompt);
      const user = await this.users.findById(row.userId);
      const locale = user?.explainLocale ?? 'vi';
      const enrollment = program === 'ielts' ? await this.enrollments.get(row.userId, program).catch(() => null) : null;
      const targetBand = enrollment?.targetScore != null ? Number(enrollment.targetScore) : null;
      const variables = gradingVariables(def, prompt, text, wordCount, {
        targetBand,
        outline: (row.outline as WritingOutline | null) ?? null,
      });
      let normalized: NormalizedResult | null = null;
      await this.gateway.runTask<GradeWritingIeltsOutput | GradeWritingToeicOutput | GradeWritingHskOutput>(
        {
          taskCode: def.ai_task,
          userId: row.userId,
          variables,
          locale,
          program,
          inputRef: { submission_id: row.id, question_version_id: row.promptRefId, task_type: def.type },
          creditsCost: def.credits ?? undefined,
        },
        async (tx, r) => {
          const ctxText = { text, wordCount, minWords };
          normalized =
            def.ai_task === 'grade_writing_ielts'
              ? normalizeIeltsOutput(def, r.data as GradeWritingIeltsOutput, ctxText)
              : def.ai_task === 'grade_writing_hsk'
                ? normalizeHskOutput(def, r.data as GradeWritingHskOutput, ctxText)
                : normalizeToeicOutput(def, r.data as GradeWritingToeicOutput, ctxText);
          const now = new Date(this.clock.now());
          await tx.insert(learnGradingResults).values({
            submissionId: row.id,
            rubricCode: normalized.rubric_code,
            overallScore: String(normalized.overall),
            criterionScores: normalized.criterion_scores,
            feedback: normalized.feedback,
            errors: normalized.errors,
            modelAnswer: normalized.model_answer,
            modelAnswerMeta: normalized.model_answer_meta,
            confidence: normalized.confidence,
            promptVersionId: r.promptVersionId,
            aiTaskId: r.aiTaskId,
            gradedAt: now,
          });
          await tx
            .update(learnSubmissions)
            .set({ status: 'graded', gradedAt: now, error: null })
            .where(eq(learnSubmissions.id, row.id));
          await this.outbox.write(tx, {
            aggregateType: 'submission',
            aggregateId: row.id,
            eventType: DOMAIN_EVENTS.SUBMISSION_GRADED,
            payload: {
              submission_id: row.id,
              user_id: row.userId,
              attempt_id: row.attemptId ?? null,
              question_version_id: row.promptRefId ?? null,
              program,
              kind: 'writing',
              task_type: def.type,
              rubric_code: normalized.rubric_code,
              overall_score: normalized.overall,
              confidence: normalized.confidence,
              ai_task_id: r.aiTaskId,
            },
          });
        },
      );
      const overall = (normalized as NormalizedResult | null)?.overall ?? null;
      this.emit(row.userId, {
        submission_id: row.id,
        attempt_id: row.attemptId ?? null,
        question_version_id: row.promptRefId ?? null,
        status: 'graded',
        overall_score: overall,
        error_code: null,
      });
      return { status: 'graded', overall_score: overall };
    } catch (err) {
      const code = failureCodeOf(err);
      this.logger.warn(
        { submission_id: row.id, code, err: (err as Error).message?.slice(0, 200) },
        'writing grading failed',
      );
      await this.dbs.db
        .update(learnSubmissions)
        .set({ status: 'failed', error: code })
        .where(eq(learnSubmissions.id, row.id));
      await this.gate
        .refund(row.userId, program, 'grade_writing')
        .catch((e: Error) => this.logger.warn({ err: e.message }, 'quota refund failed'));
      await this.outbox.write(this.dbs.db, {
        aggregateType: 'submission',
        aggregateId: row.id,
        eventType: DOMAIN_EVENTS.SUBMISSION_FAILED,
        payload: {
          submission_id: row.id,
          user_id: row.userId,
          attempt_id: row.attemptId ?? null,
          program,
          error_code: code,
        },
      });
      this.emit(row.userId, {
        submission_id: row.id,
        attempt_id: row.attemptId ?? null,
        status: 'failed',
        overall_score: null,
        error_code: code,
      });
      return { status: 'failed', error_code: code };
    }
  }

  /** Socket.IO `submission.graded` qua EventEmitter local (RealtimeGateway) – worker không có socket: client dự phòng polling */
  private emit(userId: string, payload: SubmissionGradedEvent): void {
    this.outbox.emitLocal(DOMAIN_EVENTS.SUBMISSION_GRADED, { user_id: userId, ...payload });
  }
}
