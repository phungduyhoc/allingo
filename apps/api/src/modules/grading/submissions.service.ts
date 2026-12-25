import { createHash } from 'node:crypto';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { CJK_SPEAKING_FLAG, countEssayWords, DOMAIN_EVENTS, isCjkSpeechLocale, JOB_NAMES, joinSpoken, speechLocaleOf, type MySubmissionsQuery, type Submission, type SubmissionCreate, type SubmissionRedo, type WritingOutline } from '@allingo/schemas';
import { CLOCK, type Clock } from '../../shared/clock/clock.module.js';
import { safeEqual } from '../../shared/crypto/safe-equal.js';
import { DbService, type DbOrTx } from '../../shared/db/db.module.js';
import type { AuthUser } from '../../shared/auth/auth.guard.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { PersonalDataRegistry } from '../../shared/events/personal-data.registry.js';
import { ExamModeService } from '../../shared/exam/exam-mode.js';
import { decodeCursor, encodeCursor } from '../../shared/http/cursor.js';
import { AppError, Conflict, FeatureDisabled, InsufficientCredits, NotFound, ValidationFailed } from '../../shared/http/errors.js';
import { IdempotencyService } from '../../shared/http/idempotency.js';
import { JobsService } from '../../shared/queue/jobs.service.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { AiGatewayService } from '../ai-gateway/index.js';
import { CreditService, FeatureFlagService, FeatureGateService } from '../billing/index.js';
import { CatalogQueryService } from '../catalog/index.js';
import { UploadsService } from './uploads.service.js';
import { toPronunciationDto } from './speaking/speaking-result.js';
import { SpeakingTasksService, type LoadedSpeakingTask } from './speaking/speaking-tasks.service.js';
import { toGradingResultDto, type FixSummary } from './writing/writing-result.js';
import { WritingTasksService, type LoadedWritingTask } from './writing/writing-tasks.service.js';

const { learnSubmissions, learnGradingResults, learnPhrasingFixes, learnRecordings, learnPronunciationScores, learnShadowingProgress } = schema;
type SubmissionRow = typeof learnSubmissions.$inferSelect;
type ResultRow = typeof learnGradingResults.$inferSelect;
type LoadedTask = LoadedWritingTask | LoadedSpeakingTask;

export const WRITING_FLAG = 'ff.grading.writing';
/** C5: kill-switch chấm Speaking */
export const SPEAKING_FLAG = 'ff.grading.speaking';
/** Lần tự sửa thứ N trở đi (verdict ≠ fixed) → lộ bản sửa gợi ý (prompt upgrade_phrasing: not_yet và attempts_so_far ≥ 2) */
export const PHRASING_REVEAL_AFTER = 3;

/**
 * C4 – bài nộp Writing (learn.submissions): POST /submissions, /submissions/{id}/redo, GET /submissions/{id}, GET /me/submissions.
 * Thứ tự kiểm ở server (CLAUDE.md §5.7–5.8): kill-switch → đề hợp lệ/đã phát hành → Exam Mode (403) → quyền grade_writing (403)
 * → số từ nhận chấm (400, không tiêu lượt) → credit đủ (402) → quota (429). Chấm chạy trong job `grade.writing` (§5.5);
 * credit trừ trong transaction lưu kết quả (AiGateway – §5.6), thất bại → không trừ, hoàn quota (WritingGraderService).
 */
@Injectable()
export class SubmissionsService implements OnModuleInit {
  private readonly logger = getLogger({ component: 'grading.submissions' });

  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly dbs: DbService,
    private readonly tasks: WritingTasksService,
    private readonly gate: FeatureGateService,
    private readonly credits: CreditService,
    private readonly flags: FeatureFlagService,
    private readonly gateway: AiGatewayService,
    private readonly exam: ExamModeService,
    private readonly jobs: JobsService,
    private readonly idem: IdempotencyService,
    private readonly outbox: OutboxService,
    private readonly uploads: UploadsService,
    private readonly personalData: PersonalDataRegistry,
    private readonly speakingTasks: SpeakingTasksService,
    private readonly catalog: CatalogQueryService,
  ) {}

  onModuleInit(): void {
    // Xoá theo yêu cầu (iam.deletion_requests, 72 giờ – §9): bài viết/nói + kết quả + lần tự sửa + điểm phát âm (cascade), tiến độ shadowing
    this.personalData.register('grading.submissions', (userId) => this.purgeUser(userId));
  }

  // ------------------------------------------------------------------ nộp bài
  async create(user: AuthUser, input: SubmissionCreate, idempotencyKey?: string): Promise<Submission> {
    const hash = requestHash(input);
    const prior = await this.idem.get<{ submission_id: string; hash: string }>(user.id, idempotencyKey);
    if (prior) {
      if (!safeEqual(prior.hash, hash)) throw new Conflict('Idempotency-Key reused with a different request', { reason: 'idempotency_key_reused', submission_id: prior.submission_id });
      return this.get(user.id, prior.submission_id);
    }
    if (input.kind !== 'writing' && input.kind !== 'speaking' && input.kind !== 'impromptu') throw unsupported('kind', 'Only kind = writing | speaking | impromptu is supported (shadowing: POST /shadowing/score)');
    // Đợt 1: bài nói ngẫu hứng trỏ prompt_id của POST /impromptu/draw (= question_version_id của câu speaking có khối impromptu)
    const refType = input.kind === 'impromptu' ? 'impromptu_prompt' : 'question';
    if (input.prompt_ref_type !== refType || !input.prompt_ref_id) throw unsupported('prompt_ref_type', `prompt_ref_type = ${refType} and prompt_ref_id are required`);
    if (input.attempt_id || input.attachment_id) throw unsupported('attempt_id', 'attempt_id/attachment_id are not supported yet');
    if (input.kind === 'speaking' || input.kind === 'impromptu') {
      if (!input.recording_id || input.text_body) throw unsupported('recording_id', 'Speaking requires recording_id (and no text_body)');
      if (input.outline) throw unsupported('outline', 'outline is only for writing');
      const st = await this.speakingTasks.byVersion(input.prompt_ref_id);
      const entity = input.kind === 'impromptu' ? 'impromptu_prompt' : 'speaking_task';
      if (!st || st.def.program !== input.program || !!st.impromptu !== (input.kind === 'impromptu')) throw new NotFound(entity, input.prompt_ref_id);
      // D8: cờ ra mắt tối luyện nói JLPT – 503 trước khi dò phiên bản hiện hành (đề ẩn khi cờ tắt → không 404 gây hiểu nhầm)
      await this.assertCjkSpeaking(user.id, st.def.program);
      // Bài mới chỉ cho phiên bản ĐANG phát hành của chương trình đã ra mắt (§5.9)
      const current = await this.speakingTasks.currentVersion(user.id, st);
      if (!current) throw new NotFound(entity, input.prompt_ref_id);
      if (current !== input.prompt_ref_id) throw new Conflict('Speaking task has a newer version', { reason: 'stale_version', question_version_id: current });
      const sub = await this.submitSpeaking(user, st, { recordingId: input.recording_id, parentId: null, kind: input.kind });
      await this.idem.set(user.id, idempotencyKey, { submission_id: sub.id, hash });
      return sub;
    }
    if (input.recording_id) throw unsupported('recording_id', 'recording_id is only for speaking');
    const task = await this.tasks.byVersion(input.prompt_ref_id);
    if (!task || task.def.program !== input.program) throw new NotFound('writing_task', input.prompt_ref_id);
    // Bài mới chỉ cho phiên bản ĐANG phát hành (phiên bản cũ chỉ qua redo – §5.9)
    const current = await this.tasks.get(user.id, task.question.question_id).catch(() => null);
    if (!current) throw new NotFound('writing_task', input.prompt_ref_id);
    if (current.question_version_id !== input.prompt_ref_id) throw new Conflict('Writing task has a newer version', { reason: 'stale_version', question_version_id: current.question_version_id });
    const sub = await this.submitWriting(user, task, { text: input.text_body ?? '', timeSpentSec: input.time_spent_sec ?? null, parentId: null, outline: input.outline ?? null });
    await this.idem.set(user.id, idempotencyKey, { submission_id: sub.id, hash });
    return sub;
  }

  async redo(user: AuthUser, parentId: string, input: SubmissionRedo, idempotencyKey?: string): Promise<Submission> {
    const hash = requestHash({ parentId, ...input });
    const prior = await this.idem.get<{ submission_id: string; hash: string }>(user.id, idempotencyKey);
    if (prior) {
      if (!safeEqual(prior.hash, hash)) throw new Conflict('Idempotency-Key reused with a different request', { reason: 'idempotency_key_reused', submission_id: prior.submission_id });
      return this.get(user.id, prior.submission_id);
    }
    const parent = await this.ownRow(user.id, parentId);
    if ((parent.kind !== 'writing' && parent.kind !== 'speaking' && parent.kind !== 'impromptu') || !parent.promptRefId) throw unsupported('submission_id', 'Only writing/speaking submissions can be redone');
    let sub: Submission;
    if (parent.kind === 'speaking' || parent.kind === 'impromptu') {
      if (!input.recording_id) throw unsupported('recording_id', 'Speaking redo requires recording_id');
      if (input.outline) throw unsupported('outline', 'outline is only for writing');
      const st = await this.speakingTasks.byVersion(parent.promptRefId);
      if (!st) throw new NotFound('speaking_task', parent.promptRefId);
      sub = await this.submitSpeaking(user, st, { recordingId: input.recording_id, parentId: parent.id, kind: parent.kind });
    } else {
      if (input.text_body === undefined) throw unsupported('text_body', 'Writing redo requires text_body');
      const task = await this.tasks.byVersion(parent.promptRefId);
      if (!task) throw new NotFound('writing_task', parent.promptRefId);
      sub = await this.submitWriting(user, task, { text: input.text_body, timeSpentSec: input.time_spent_sec ?? null, parentId: parent.id, outline: input.outline ?? null });
    }
    await this.idem.set(user.id, idempotencyKey, { submission_id: sub.id, hash });
    return sub;
  }

  private async submitWriting(user: AuthUser, task: LoadedWritingTask, input: { text: string; timeSpentSec: number | null; parentId: string | null; outline: WritingOutline | null }): Promise<Submission> {
    const { def } = task;
    const program = def.program;
    if (!(await this.flags.isEnabled(WRITING_FLAG, { userId: user.id, program }))) throw new FeatureDisabled(WRITING_FLAG);
    await this.exam.assertNotInExam(user.id);
    await this.gate.check(user.id, program, 'grade_writing');
    const text = input.text.replace(/\r\n?/g, '\n');
    const words = countEssayWords(text);
    if (words < def.accept_min_words) throw new ValidationFailed({ reason: 'text_too_short', min_words: def.accept_min_words, word_count: words, issues: [{ path: 'text_body', message: `At least ${def.accept_min_words} words are required for grading` }] });
    if (def.max_words !== null && words > def.max_words) throw new ValidationFailed({ reason: 'text_too_long', max_words: def.max_words, word_count: words, issues: [{ path: 'text_body', message: `At most ${def.max_words} words` }] });
    const cost = def.credits ?? (await this.gateway.estimateCredits(def.ai_task, program));
    const balance = await this.credits.balance(user.id);
    if (balance < cost) throw new InsufficientCredits({ required: cost, balance });
    const ticket = await this.gate.consume(user.id, program, 'grade_writing');

    let row: SubmissionRow;
    try {
      const now = new Date(this.clock.now());
      const days = await this.uploads.retentionDays(user);
      row = await this.dbs.db.transaction(async (tx) => {
        const [r] = await tx
          .insert(learnSubmissions)
          .values({
            userId: user.id,
            programCode: program,
            kind: 'writing',
            promptRefType: 'question',
            promptRefId: task.question.question_version_id,
            parentSubmissionId: input.parentId,
            textBody: text,
            outline: input.outline,
            wordCount: words,
            durationMs: input.timeSpentSec !== null ? input.timeSpentSec * 1000 : null,
            status: 'queued',
            createdAt: now,
            expiresAt: new Date(now.getTime() + days * 86_400_000),
          })
          .returning();
        await tx.update(learnSubmissions).set({ jobId: `${JOB_NAMES.GRADE_WRITING}__${r!.id}` }).where(eq(learnSubmissions.id, r!.id));
        await this.outbox.write(tx, { aggregateType: 'submission', aggregateId: r!.id, eventType: DOMAIN_EVENTS.SUBMISSION_CREATED, payload: { submission_id: r!.id, user_id: user.id, program, kind: 'writing', task_type: def.type, word_count: words } });
        return r!;
      });
    } catch (err) {
      await ticket.release();
      throw err;
    }
    try {
      await this.jobs.dispatch('grading', JOB_NAMES.GRADE_WRITING, row.id, { submission_id: row.id });
    } catch (err) {
      this.logger.error({ submission_id: row.id, err: (err as Error).message }, 'dispatch grade.writing failed');
      await this.dbs.db.update(learnSubmissions).set({ status: 'failed', error: 'internal' }).where(eq(learnSubmissions.id, row.id));
      await ticket.release();
      throw new AppError('internal', 'Could not queue grading', 503, { reason: 'queue_unavailable' });
    }
    return this.get(user.id, row.id);
  }

  /**
   * C5 – nộp bài Speaking: kill-switch `ff.grading.speaking` → Exam Mode → quyền `grade_speaking` → ghi âm của chính người học
   * đã tải lên (HEAD đối tượng) và chưa dùng cho bài khác → credit → quota → insert queued → job `grade.speaking`.
   * Thời lượng thật đo bằng ffprobe trong job (thời lượng client khai chỉ để chặn sớm ghi âm quá ngắn).
   */
  /** D8: bài nói tiếng Nhật/Trung (luyện nói JLPT) cần cờ ra mắt tối `ff.grading.speaking_cjk` – tắt → 503, không tiêu lượt/credit */
  private async assertCjkSpeaking(userId: string, program: string): Promise<void> {
    if (isCjkSpeechLocale(speechLocaleOf(program)) && !(await this.flags.isEnabled(CJK_SPEAKING_FLAG, { userId, program }))) throw new FeatureDisabled(CJK_SPEAKING_FLAG);
  }

  private async submitSpeaking(user: AuthUser, task: LoadedSpeakingTask, input: { recordingId: string; parentId: string | null; kind: 'speaking' | 'impromptu' }): Promise<Submission> {
    const { def } = task;
    const program = def.program;
    if (!(await this.flags.isEnabled(SPEAKING_FLAG, { userId: user.id, program }))) throw new FeatureDisabled(SPEAKING_FLAG);
    await this.assertCjkSpeaking(user.id, program);
    await this.exam.assertNotInExam(user.id);
    await this.gate.check(user.id, program, 'grade_speaking');
    const rec = await this.uploads.recordingFor(user.id, input.recordingId);
    if (!rec) throw new NotFound('recording', input.recordingId);
    if (rec.durationMs !== null && rec.durationMs < def.accept_min_ms) throw new ValidationFailed({ reason: 'recording_too_short', min_ms: def.accept_min_ms, duration_ms: rec.durationMs, issues: [{ path: 'recording_id', message: 'Recording is too short to grade' }] });
    if (!(await this.uploads.recordingUploaded(rec))) throw new ValidationFailed({ reason: 'recording_not_uploaded', issues: [{ path: 'recording_id', message: 'Upload the recording before submitting' }] });
    const [used] = await this.dbs.db.select({ id: learnSubmissions.id }).from(learnSubmissions).where(eq(learnSubmissions.recordingId, rec.id)).limit(1);
    if (used) throw new Conflict('Recording already submitted', { reason: 'recording_in_use', submission_id: used.id });
    const cost = def.credits ?? (await this.gateway.estimateCredits(def.ai_task, program));
    const balance = await this.credits.balance(user.id);
    if (balance < cost) throw new InsufficientCredits({ required: cost, balance });
    const ticket = await this.gate.consume(user.id, program, 'grade_speaking');
    let row: SubmissionRow;
    try {
      const now = new Date(this.clock.now());
      const days = await this.uploads.retentionDays(user);
      row = await this.dbs.db.transaction(async (tx) => {
        const [r] = await tx
          .insert(learnSubmissions)
          .values({ userId: user.id, programCode: program, kind: input.kind, promptRefType: input.kind === 'impromptu' ? 'impromptu_prompt' : 'question', promptRefId: task.question.question_version_id, parentSubmissionId: input.parentId, recordingId: rec.id, durationMs: rec.durationMs, status: 'queued', jobId: null, createdAt: now, expiresAt: new Date(now.getTime() + days * 86_400_000) })
          .returning();
        await tx.update(learnSubmissions).set({ jobId: `${JOB_NAMES.GRADE_SPEAKING}__${r!.id}` }).where(eq(learnSubmissions.id, r!.id));
        await this.outbox.write(tx, { aggregateType: 'submission', aggregateId: r!.id, eventType: DOMAIN_EVENTS.SUBMISSION_CREATED, payload: { submission_id: r!.id, user_id: user.id, program, kind: input.kind, task_type: def.type } });
        return r!;
      });
    } catch (err) {
      await ticket.release();
      throw err;
    }
    try {
      await this.jobs.dispatch('grading', JOB_NAMES.GRADE_SPEAKING, row.id, { submission_id: row.id });
    } catch (err) {
      this.logger.error({ submission_id: row.id, err: (err as Error).message }, 'dispatch grade.speaking failed');
      await this.dbs.db.update(learnSubmissions).set({ status: 'failed', error: 'internal' }).where(eq(learnSubmissions.id, row.id));
      await ticket.release();
      throw new AppError('internal', 'Could not queue grading', 503, { reason: 'queue_unavailable' });
    }
    return this.get(user.id, row.id);
  }

  // ------------------------------------------------------------------ đọc
  private async ownRow(userId: string, id: string): Promise<SubmissionRow> {
    const [row] = await this.dbs.db.select().from(learnSubmissions).where(eq(learnSubmissions.id, id)).limit(1);
    if (!row || row.userId !== userId) throw new NotFound('submission', id);
    return row;
  }

  async get(userId: string, id: string): Promise<Submission> {
    const row = await this.ownRow(userId, id);
    return (await this.toDtos([row], { summary: false }))[0]!;
  }

  async list(userId: string, q: MySubmissionsQuery): Promise<{ data: Submission[]; next_cursor: string | null }> {
    const cur = decodeCursor<{ t: string; id: string }>(q.cursor);
    let versionFilter: string[] | null = null;
    if (q.task_type || q.question_id) {
      // Lọc theo đề/loại nhiệm vụ: phiên bản đề người học đã nộp → nạp qua catalog → giữ phiên bản khớp
      const versions = await this.dbs.db
        .selectDistinct({ id: learnSubmissions.promptRefId })
        .from(learnSubmissions)
        .where(and(eq(learnSubmissions.userId, userId), eq(learnSubmissions.promptRefType, 'question'), isNotNull(learnSubmissions.promptRefId)));
      const ids = versions.map((v) => v.id!).filter(Boolean);
      const loaded = ids.length ? await this.tasksByVersion(ids) : new Map<string, LoadedTask>();
      versionFilter = [...loaded.entries()].filter(([, t]) => (!q.task_type || t.def.type === q.task_type) && (!q.question_id || t.question.question_id === q.question_id)).map(([id]) => id);
      if (versionFilter.length === 0) return { data: [], next_cursor: null };
    }
    const rows = await this.dbs.db
      .select()
      .from(learnSubmissions)
      .where(
        and(
          eq(learnSubmissions.userId, userId),
          // C7: bài chấm từng câu của đề S&W đầy đủ xem trong kết quả đề (GET /attempts/{id}/result), không vào lịch sử luyện lẻ
          isNull(learnSubmissions.attemptId),
          q.program ? eq(learnSubmissions.programCode, q.program) : sql`true`,
          q.kind ? eq(learnSubmissions.kind, q.kind) : sql`true`,
          versionFilter ? inArray(learnSubmissions.promptRefId, versionFilter) : sql`true`,
          cur ? or(lt(learnSubmissions.createdAt, new Date(cur.t)), and(eq(learnSubmissions.createdAt, new Date(cur.t)), lt(learnSubmissions.id, cur.id))) : sql`true`,
        ),
      )
      .orderBy(desc(learnSubmissions.createdAt), desc(learnSubmissions.id))
      .limit(q.limit + 1);
    const page = rows.slice(0, q.limit);
    const last = page.at(-1);
    return { data: await this.toDtos(page, { summary: true }), next_cursor: rows.length > q.limit && last ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id }) : null };
  }

  /** Đề theo phiên bản (Writing hoặc Speaking – một lần nạp catalog, phân loại theo dạng câu) */
  private async tasksByVersion(versionIds: string[]): Promise<Map<string, LoadedTask>> {
    const out = new Map<string, LoadedTask>();
    const loaded = await this.catalog.loadByVersionIds([...new Set(versionIds)]);
    for (const [id, q] of loaded) {
      const t = WritingTasksService.asWritingTask(q) ?? SpeakingTasksService.asSpeakingTask(q);
      if (t) out.set(id, t);
    }
    return out;
  }

  /** Lần tự sửa theo lỗi (cũ → mới) của các kết quả */
  async fixesFor(resultIds: string[], db: DbOrTx = this.dbs.db): Promise<Map<string, Map<number, FixSummary>>> {
    const out = new Map<string, Map<number, FixSummary>>();
    if (resultIds.length === 0) return out;
    const rows = await db.select().from(learnPhrasingFixes).where(inArray(learnPhrasingFixes.gradingResultId, resultIds)).orderBy(asc(learnPhrasingFixes.createdAt), asc(learnPhrasingFixes.id));
    for (const r of rows) {
      const byErr = out.get(r.gradingResultId) ?? new Map<number, FixSummary>();
      const prev = byErr.get(r.errorIndex);
      const attempts = (prev?.attempts ?? 0) + 1;
      const verdict = (r.verdict ?? 'not_yet') as FixSummary['verdict'];
      byErr.set(r.errorIndex, { verdict: prev?.verdict === 'fixed' ? 'fixed' : verdict, attempts, last_rewrite: r.userRewrite ?? null, revealed: (prev?.revealed ?? false) || verdict === 'fixed' || attempts >= PHRASING_REVEAL_AFTER });
      out.set(r.gradingResultId, byErr);
    }
    return out;
  }

  private async toDtos(rows: SubmissionRow[], opts: { summary: boolean }): Promise<Submission[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const parentIds = rows.map((r) => r.parentSubmissionId).filter((x): x is string => !!x);
    const results = await this.dbs.db.select().from(learnGradingResults).where(inArray(learnGradingResults.submissionId, [...ids, ...parentIds]));
    const bySub = new Map<string, ResultRow>(results.map((r) => [r.submissionId, r]));
    const fixes = opts.summary ? new Map<string, Map<number, FixSummary>>() : await this.fixesFor(results.filter((r) => ids.includes(r.submissionId)).map((r) => r.id));
    const credits = await this.gateway.creditsCharged(results.map((r) => r.aiTaskId).filter((x): x is string => !!x));
    const tasks = await this.tasksByVersion(rows.map((r) => r.promptRefId).filter((x): x is string => !!x));
    const all = [...tasks.values()];
    const prompts = new Map<string, NonNullable<Submission['prompt']>>([
      ...(await this.tasks.promptDtos(all.filter((t): t is LoadedWritingTask => 'min_words' in t.def))),
      ...(await this.speakingTasks.promptDtos(all.filter((t): t is LoadedSpeakingTask => 'prep_sec' in t.def))),
    ]);
    // C5: Speaking – ghi âm (URL ký 10 phút), transcript STT, điểm phát âm
    const recIds = rows.map((r) => r.recordingId).filter((x): x is string => !!x);
    const recs = recIds.length ? await this.dbs.db.select({ id: learnRecordings.id, storageKey: learnRecordings.storageKey, transcript: learnRecordings.transcript }).from(learnRecordings).where(inArray(learnRecordings.id, recIds)) : [];
    const recById = new Map(recs.map((x) => [x.id, x]));
    const pron = opts.summary ? [] : await this.dbs.db.select().from(learnPronunciationScores).where(inArray(learnPronunciationScores.submissionId, ids));
    const pronBySub = new Map(pron.map((p) => [p.submissionId, p]));
    const urls = new Map<string, string | null>();
    if (!opts.summary) for (const x of recs) urls.set(x.id, await this.uploads.recordingUrl(x.storageKey));
    // D7: hướng dẫn + bài mẫu của tác giả – ẩn khi người dùng đang có đề Exam Mode chưa nộp (TOEIC S&W chấm từng câu giữa đề, §5.8)
    const inExam = new Set<string>();
    if (!opts.summary) for (const uid of new Set(rows.map((r) => r.userId))) if (await this.exam.activeExamAttempt(uid)) inExam.add(uid);
    const authorOf = (r: SubmissionRow): { author_explanation: Submission['author_explanation']; author_model_answer: string | null; author_meta: Submission['author_meta'] } => {
      const t = r.promptRefId ? tasks.get(r.promptRefId) : undefined;
      if (opts.summary || !t || inExam.has(r.userId)) return { author_explanation: null, author_model_answer: null, author_meta: null };
      const c = t.question.content as { explanation?: Submission['author_explanation']; listen_text?: unknown; answer_key?: { model_answer?: unknown; model_answer_pinyin?: unknown; listen_pinyin?: unknown } };
      const model = c.answer_key?.model_answer;
      const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
      // D8: câu nghe (HSKK nhắc lại/nghe trả lời, JLPT kể lại) + pinyin – bí mật trước khi nộp, mở ở trang kết quả
      const meta = { listen_text: str(c.listen_text), listen_pinyin: str(c.answer_key?.listen_pinyin), model_answer_pinyin: str(c.answer_key?.model_answer_pinyin) };
      return { author_explanation: c.explanation ?? null, author_model_answer: str(model), author_meta: meta.listen_text || meta.listen_pinyin || meta.model_answer_pinyin ? meta : null };
    };
    return rows.map((r) => {
      const res = bySub.get(r.id);
      const parentRes = r.parentSubmissionId ? bySub.get(r.parentSubmissionId) : undefined;
      const rec = r.recordingId ? recById.get(r.recordingId) : undefined;
      const transcript = transcriptText(rec?.transcript);
      const p = pronBySub.get(r.id);
      const band = (res?.criterionScores as Record<string, number> | null)?.pronunciation ?? null;
      return {
        id: r.id,
        program: r.programCode as Submission['program'],
        kind: r.kind,
        status: r.status,
        prompt: (r.promptRefId && prompts.get(r.promptRefId)) || null,
        text_body: opts.summary ? null : r.kind === 'speaking' || r.kind === 'impromptu' ? transcript || null : (r.textBody ?? null),
        outline: opts.summary ? null : ((r.outline as WritingOutline | null) ?? null),
        recording_url: r.recordingId ? (urls.get(r.recordingId) ?? null) : null,
        word_count: r.wordCount ?? null,
        duration_ms: r.durationMs ?? null,
        parent_submission_id: r.parentSubmissionId ?? null,
        result: res ? toGradingResultDto(res, { fixes: fixes.get(res.id), previousOverall: parentRes?.overallScore != null ? Number(parentRes.overallScore) : null, summary: opts.summary, pronunciation: p ? toPronunciationDto(p, transcript, band) : null, revealSuggestions: r.kind === 'speaking' || r.kind === 'impromptu' }) : null,
        credits_charged: res?.aiTaskId ? (credits.get(res.aiTaskId) ?? null) : null,
        error_code: r.status === 'failed' ? (r.error ?? 'internal') : null,
        ...authorOf(r),
        created_at: r.createdAt.toISOString(),
        graded_at: r.gradedAt ? r.gradedAt.toISOString() : null,
      };
    });
  }

  // ------------------------------------------------------------------ dữ liệu cá nhân
  /** Xoá mọi bài của người dùng (cascade kết quả/lần tự sửa/sổ lỗi). Một câu lệnh → tham chiếu parent trong cùng tập không vi phạm FK */
  async purgeUser(userId: string): Promise<number> {
    const res = (await this.dbs.db.execute(sql`delete from learn.submissions where user_id = ${userId} returning id`)) as unknown as unknown[];
    await this.dbs.db.delete(learnShadowingProgress).where(eq(learnShadowingProgress.userId, userId));
    return res.length;
  }

  /**
   * Vòng đời (§9, job ops.retention_cleanup): xoá bài có expires_at < now (theo lô). Bài làm lại còn hạn trỏ tới bài gốc hết hạn →
   * gỡ liên kết parent trước (giữ bài mới, mất so sánh band với bài đã xoá).
   */
  async purgeExpired(now: Date, batch = 500): Promise<{ deleted: number }> {
    let deleted = 0;
    for (;;) {
      const ids = (await this.dbs.db.select({ id: learnSubmissions.id }).from(learnSubmissions).where(and(isNotNull(learnSubmissions.expiresAt), lt(learnSubmissions.expiresAt, now))).limit(batch)).map((r) => r.id);
      if (ids.length === 0) break;
      await this.dbs.db.transaction(async (tx) => {
        await tx.update(learnSubmissions).set({ parentSubmissionId: null }).where(inArray(learnSubmissions.parentSubmissionId, ids));
        await tx.delete(learnSubmissions).where(inArray(learnSubmissions.id, ids));
      });
      deleted += ids.length;
      if (ids.length < batch) break;
    }
    return { deleted };
  }
}

/** learn.recordings.transcript ([{start_ms,end_ms,text,confidence}]) → văn bản; D8: tiếng Nhật/Trung ghép đoạn không chèn khoảng trắng (khớp transcript đã chấm) */
export function transcriptText(t: unknown): string {
  return Array.isArray(t) ? joinSpoken(t.map((s) => (s && typeof s === 'object' && typeof (s as { text?: unknown }).text === 'string' ? (s as { text: string }).text : ''))) : '';
}

function unsupported(path: string, message: string): ValidationFailed {
  return new ValidationFailed({ reason: 'unsupported', issues: [{ path, message }] });
}

/** Băm nội dung request để phát hiện Idempotency-Key dùng lại với body khác (409) */
function requestHash(v: unknown): string {
  return createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 32);
}
