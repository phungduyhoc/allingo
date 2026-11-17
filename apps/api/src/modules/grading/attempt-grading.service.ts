import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { countEssayWords, DOMAIN_EVENTS, isAnswered, JOB_NAMES, speakingTaskOf, writingTaskOf, type AnswerInput, type ProgramCode, type QuestionContent } from '@allingo/schemas';
import { CLOCK, type Clock } from '../../shared/clock/clock.module.js';
import { DbService, type DbOrTx } from '../../shared/db/db.module.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { NotFound, ValidationFailed } from '../../shared/http/errors.js';
import { JobsService } from '../../shared/queue/jobs.service.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { AiGatewayService } from '../ai-gateway/index.js';
import { UploadsService } from './uploads.service.js';
import { SpeakingTasksService } from './speaking/speaking-tasks.service.js';
import { WritingTasksService } from './writing/writing-tasks.service.js';

const { learnSubmissions, learnGradingResults } = schema;

/** Một câu của đề S&W cần chấm (đáp án đã lưu trong learn.attempt_answers) */
export interface AttemptGradingItem {
  question_id: string;
  question_version_id: string;
  answer: AnswerInput | null;
  time_spent_ms: number | null;
}

/** Kết quả xếp hàng chấm một câu lúc nộp */
export interface AttemptGradingQueued {
  question_id: string;
  submission_id: string | null;
  /** queued: đã tạo bài chấm + job; failed: không chấm được (0 điểm – error_code); unanswered: bỏ trống */
  status: 'queued' | 'failed' | 'unanswered';
  error_code: string | null;
}

/** Trạng thái hiện tại của bài chấm thuộc attempt */
export interface AttemptGradingRow {
  submission_id: string;
  question_version_id: string;
  status: 'queued' | 'processing' | 'graded' | 'failed' | 'cancelled';
  overall_score: number | null;
  error_code: string | null;
  /** Đợt 2: điểm từng tiêu chí của bài chấm (learn.grading_results.criterion_scores) – band Speaking đề IELTS 4 kỹ năng */
  criteria: Record<string, unknown> | null;
}

/**
 * C7 – chấm từng câu của đề TOEIC Speaking/Writing đầy đủ (public API của module grading cho test-engine – ranh giới §5.1):
 * lúc nộp attempt, mỗi câu đã trả lời thành một `learn.submissions` (kind writing/speaking, `attempt_id`) trong CÙNG transaction
 * nộp bài, rồi job grade.writing / grade.speaking như bài luyện đơn lẻ (credit trừ cùng transaction kết quả, lỗi → không trừ).
 * Kiểm quyền/credit/kill-switch đã làm khi MỞ attempt (test-engine) – ở đây không kiểm lại Exam Mode (attempt đang được nộp).
 */
@Injectable()
export class AttemptGradingService {
  private readonly logger = getLogger({ component: 'grading.attempt' });

  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly dbs: DbService,
    private readonly uploads: UploadsService,
    private readonly jobs: JobsService,
    private readonly outbox: OutboxService,
    private readonly writingTasks: WritingTasksService,
    private readonly speakingTasks: SpeakingTasksService,
    private readonly gateway: AiGatewayService,
  ) {}

  /**
   * Đợt 2 – credit cần để chấm các câu Writing/Speaking của một đề (kiểm khi MỞ attempt): credit theo nhiệm vụ (TOEIC: 5/7 mỗi câu)
   * hoặc bảng credit AI của tác vụ chấm (IELTS – như POST /submissions). Câu không phải nhiệm vụ chấm AI → 0.
   */
  async estimateCredits(program: ProgramCode, contents: readonly QuestionContent[]): Promise<number> {
    let total = 0;
    for (const c of contents) {
      const def = c.type === 'essay' ? writingTaskOf(c.task_type) : c.type === 'speaking' ? speakingTaskOf(c.task_type) : null;
      if (!def) continue;
      total += def.credits ?? (await this.gateway.estimateCredits(def.ai_task, program));
    }
    return total;
  }

  /** Đáp án Speaking trong attempt: ghi âm phải của chính người học và đã tải lên (PUT /attempts/{id}/answers) */
  async assertRecordingUsable(userId: string, recordingId: string): Promise<void> {
    const rec = await this.uploads.recordingFor(userId, recordingId);
    if (!rec) throw new NotFound('recording', recordingId);
    if (!(await this.uploads.recordingUploaded(rec))) throw new ValidationFailed({ reason: 'recording_not_uploaded', issues: [{ path: 'answers', message: 'Upload the recording before saving the answer' }] });
  }

  /**
   * Tạo bài chấm cho từng câu trong transaction `tx` của lượt nộp; `dispatch()` (gọi SAU commit) xếp job. Câu bỏ trống / ghi âm
   * không hợp lệ / bài viết dưới số từ nhận chấm không gọi AI (0 điểm, không tốn credit).
   */
  async enqueue(tx: DbOrTx, input: { userId: string; program: ProgramCode; attemptId: string; items: AttemptGradingItem[] }): Promise<{ results: AttemptGradingQueued[]; dispatch: () => Promise<void> }> {
    const now = new Date(this.clock.now());
    const expiresAt = new Date(now.getTime() + (await this.uploads.retentionDaysFor(input.userId)) * 86_400_000);
    const results: AttemptGradingQueued[] = [];
    const jobs: Array<{ name: string; id: string }> = [];
    const base = { userId: input.userId, programCode: input.program, promptRefType: 'question', attemptId: input.attemptId, createdAt: now, expiresAt } as const;
    for (const it of input.items) {
      const answer = it.answer;
      if (!answer || !isAnswered(answer)) {
        results.push({ question_id: it.question_id, submission_id: null, status: 'unanswered', error_code: null });
        continue;
      }
      if (answer.type === 'essay') {
        const task = await this.writingTasks.byVersion(it.question_version_id);
        if (!task) {
          results.push({ question_id: it.question_id, submission_id: null, status: 'failed', error_code: 'task_not_found' });
          continue;
        }
        const text = answer.text.replace(/\r\n?/g, '\n');
        const words = countEssayWords(text);
        const tooShort = words < task.def.accept_min_words;
        const [r] = await tx
          .insert(learnSubmissions)
          .values({ ...base, kind: 'writing', promptRefId: it.question_version_id, textBody: text, wordCount: words, durationMs: it.time_spent_ms, status: tooShort ? 'failed' : 'queued', error: tooShort ? 'text_too_short' : null })
          .returning({ id: learnSubmissions.id });
        await this.created(tx, r!.id, input, 'writing', task.def.type, !tooShort ? JOB_NAMES.GRADE_WRITING : null);
        if (!tooShort) jobs.push({ name: JOB_NAMES.GRADE_WRITING, id: r!.id });
        results.push({ question_id: it.question_id, submission_id: r!.id, status: tooShort ? 'failed' : 'queued', error_code: tooShort ? 'text_too_short' : null });
        continue;
      }
      if (answer.type === 'speaking') {
        const task = await this.speakingTasks.byVersion(it.question_version_id);
        const rec = await this.uploads.recordingFor(input.userId, answer.recording_id);
        const usable = !!task && !!rec && (await this.uploads.recordingUploaded(rec));
        const [used] = rec ? await tx.select({ id: learnSubmissions.id }).from(learnSubmissions).where(eq(learnSubmissions.recordingId, rec.id)).limit(1) : [];
        if (!task || !rec || !usable || used) {
          results.push({ question_id: it.question_id, submission_id: null, status: 'failed', error_code: !task ? 'task_not_found' : used ? 'recording_in_use' : 'recording_not_uploaded' });
          continue;
        }
        const [r] = await tx
          .insert(learnSubmissions)
          .values({ ...base, kind: 'speaking', promptRefId: it.question_version_id, recordingId: rec.id, durationMs: rec.durationMs, status: 'queued' })
          .returning({ id: learnSubmissions.id });
        await this.created(tx, r!.id, input, 'speaking', task.def.type, JOB_NAMES.GRADE_SPEAKING);
        jobs.push({ name: JOB_NAMES.GRADE_SPEAKING, id: r!.id });
        results.push({ question_id: it.question_id, submission_id: r!.id, status: 'queued', error_code: null });
        continue;
      }
      results.push({ question_id: it.question_id, submission_id: null, status: 'failed', error_code: 'unsupported_answer' });
    }
    const dispatch = async () => {
      for (const j of jobs) {
        try {
          await this.jobs.dispatch('grading', j.name, j.id, { submission_id: j.id });
        } catch (err) {
          this.logger.error({ submission_id: j.id, attempt_id: input.attemptId, err: (err as Error).message }, 'dispatch attempt grading failed');
          await this.dbs.db.update(learnSubmissions).set({ status: 'failed', error: 'internal' }).where(eq(learnSubmissions.id, j.id));
        }
      }
    };
    return { results, dispatch };
  }

  private async created(tx: DbOrTx, id: string, input: { userId: string; program: ProgramCode; attemptId: string }, kind: 'writing' | 'speaking', taskType: string, job: string | null): Promise<void> {
    if (job) await tx.update(learnSubmissions).set({ jobId: `${job}__${id}` }).where(eq(learnSubmissions.id, id));
    await this.outbox.write(tx, { aggregateType: 'submission', aggregateId: id, eventType: DOMAIN_EVENTS.SUBMISSION_CREATED, payload: { submission_id: id, user_id: input.userId, program: input.program, kind, task_type: taskType, attempt_id: input.attemptId } });
  }

  /**
   * Đợt 1 (S190) – chấm lại bài lỗi kỹ thuật của attempt (trong transaction của người gọi, đã khoá attempt): bài `failed` với mã
   * lỗi thuộc `errors` → `queued` + jobId mới; trả `dispatch` gọi SAU commit (businessId `<id>:r<vòng>` – job cũ đã hoàn tất không
   * chặn). Credit trừ khi chấm xong như lần đầu; lần hỏng trước không trừ.
   */
  async regrade(tx: DbOrTx, input: { attemptId: string; submissionIds: string[]; round: number; errors: readonly string[] }): Promise<{ count: number; dispatch: () => Promise<void> }> {
    if (!input.submissionIds.length) return { count: 0, dispatch: async () => undefined };
    const rows = await tx
      .select({ id: learnSubmissions.id, kind: learnSubmissions.kind, error: learnSubmissions.error })
      .from(learnSubmissions)
      .where(and(eq(learnSubmissions.attemptId, input.attemptId), inArray(learnSubmissions.id, input.submissionIds), eq(learnSubmissions.status, 'failed')))
      .for('update');
    const jobs: Array<{ id: string; name: string; businessId: string }> = [];
    for (const r of rows) {
      if (!r.error || !input.errors.includes(r.error)) continue;
      const name = r.kind === 'writing' ? JOB_NAMES.GRADE_WRITING : JOB_NAMES.GRADE_SPEAKING;
      const businessId = `${r.id}:r${input.round}`;
      await tx.update(learnSubmissions).set({ status: 'queued', error: null, gradedAt: null, jobId: `${name}__${businessId}` }).where(eq(learnSubmissions.id, r.id));
      jobs.push({ id: r.id, name, businessId });
    }
    const dispatch = async () => {
      for (const j of jobs) {
        try {
          await this.jobs.dispatch('grading', j.name, j.businessId, { submission_id: j.id });
        } catch (err) {
          this.logger.error({ submission_id: j.id, attempt_id: input.attemptId, err: (err as Error).message }, 'dispatch attempt regrade failed');
          await this.dbs.db.update(learnSubmissions).set({ status: 'failed', error: 'internal' }).where(eq(learnSubmissions.id, j.id));
        }
      }
    };
    return { count: jobs.length, dispatch };
  }

  /** Bài chấm của attempt (trạng thái + điểm câu) – test-engine hợp nhất điểm đề */
  async rowsOf(attemptId: string, db: DbOrTx = this.dbs.db): Promise<AttemptGradingRow[]> {
    const rows = await db
      .select({ id: learnSubmissions.id, version: learnSubmissions.promptRefId, status: learnSubmissions.status, error: learnSubmissions.error, overall: learnGradingResults.overallScore, criteria: learnGradingResults.criterionScores })
      .from(learnSubmissions)
      .leftJoin(learnGradingResults, eq(learnGradingResults.submissionId, learnSubmissions.id))
      .where(eq(learnSubmissions.attemptId, attemptId));
    return rows
      .filter((r) => !!r.version)
      .map((r) => ({ submission_id: r.id, question_version_id: r.version!, status: r.status, overall_score: r.overall === null ? null : Number(r.overall), error_code: r.error ?? null, criteria: r.criteria && typeof r.criteria === 'object' ? (r.criteria as Record<string, unknown>) : null }));
  }

  /** attempt_id của các bài chấm (null nếu bài luyện đơn lẻ) */
  async attemptIdsOf(submissionIds: string[]): Promise<string[]> {
    if (submissionIds.length === 0) return [];
    const rows = await this.dbs.db.select({ attemptId: learnSubmissions.attemptId }).from(learnSubmissions).where(and(inArray(learnSubmissions.id, submissionIds)));
    return [...new Set(rows.map((r) => r.attemptId).filter((x): x is string => !!x))];
  }
}
