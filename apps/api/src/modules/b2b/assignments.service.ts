import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { and, count, desc, eq, inArray, isNotNull, lt, lte, or, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { type Assignment, type AssignmentInput, type ClassReport, type MyAssignment } from '@allingo/schemas';
import { ENV, type Env } from '../../config/env.js';
import type { AuthUser } from '../../shared/auth/auth.guard.js';
import { type DbOrTx } from '../../shared/db/db.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { UserDirectory } from '../../shared/events/user-directory.js';
import { decodeCursor, encodeCursor } from '../../shared/http/cursor.js';
import { ValidationFailed } from '../../shared/http/errors.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { CatalogQueryService } from '../catalog/index.js';
import { NotificationService } from '../growth/index.js';
import { AttemptsService } from '../test-engine/index.js';
import { OrgAccessService } from './org-access.service.js';
import type { RequestMeta } from './orgs.service.js';

const { learnAssignments, learnAssignmentSubmissions, iamOrgMemberships, iamClasses, iamOrganizations } = schema;
type AssignmentRow = typeof learnAssignments.$inferSelect;

const DAY = 86_400_000;
/** Ngày theo giờ VN (UTC+7) → mốc UTC đầu ngày */
const vnDayStart = (isoDate: string) => new Date(Date.parse(`${isoDate}T00:00:00+07:00`));
const vnToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

/**
 * Đợt 3 – giao bài & báo cáo lớp (ADR-0045, A344–A347):
 * - giao bài: đề (test_set), bài học (lesson), Writing/Speaking lẻ (question) – nội dung đã phát hành, cùng chương trình với lớp;
 *   học viên của lớp nhận thông báo in-app/push;
 * - tự hoàn thành: sự kiện attempt.graded (test_set_id), submission.graded (question của bài nộp lẻ), lesson.completed của học viên
 *   thuộc lớp, sau thời điểm giao → upsert learn.assignment_submissions (vai trò service – lọc tường minh theo người học + lớp);
 * - báo cáo: học viên × hoàn thành bài giao + tiến độ học (test-engine public API) + CSV.
 */
@Injectable()
export class AssignmentsService {
  private readonly logger = getLogger({ component: 'b2b.assignments' });

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly access: OrgAccessService,
    private readonly catalog: CatalogQueryService,
    private readonly attempts: AttemptsService,
    private readonly notify: NotificationService,
    private readonly directory: UserDirectory,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ giao bài
  /** Kiểm tham chiếu: đã phát hành, đúng loại, cùng chương trình với lớp (lớp không đặt chương trình → theo nội dung) */
  private async validateRef(input: AssignmentInput, classProgram: string | null): Promise<string> {
    const bad = (message: string) =>
      new ValidationFailed({ reason: 'invalid_ref', issues: [{ path: 'ref_id', message }] });
    if (input.ref_type === 'test_set') {
      const ts = await this.catalog.requireTestSetPublished(input.ref_id).catch(() => null);
      if (!ts) throw bad('test set not found or not published');
      const kindOk =
        input.task_type === 'full_test' ? ts.ts.kind === 'full' : ['part_drill', 'mini'].includes(ts.ts.kind);
      if (!kindOk) throw bad(`test set kind ${ts.ts.kind} does not match ${input.task_type}`);
      if (classProgram && ts.ts.programCode !== classProgram) throw bad('test set belongs to another program');
      return ts.ts.programCode;
    }
    if (input.ref_type === 'lesson') {
      const l = await this.catalog.lessonWithSteps(input.ref_id);
      if (!l) throw bad('lesson not found or not published');
      if (classProgram && l.lesson.programCode !== classProgram) throw bad('lesson belongs to another program');
      return l.lesson.programCode;
    }
    const programs = classProgram ? [classProgram] : ['toeic', 'ielts', 'jlpt', 'hsk'];
    for (const p of programs) {
      const [q] = await this.catalog.loadPublishedByQuestionIds(p, [input.ref_id]);
      if (!q) continue;
      const type = q.content.type;
      if (
        (input.task_type === 'writing' && type === 'essay') ||
        (input.task_type === 'speaking' && type === 'speaking')
      )
        return p;
      throw bad(`question type ${type} does not match ${input.task_type}`);
    }
    throw bad('question not found or not published');
  }

  async create(user: AuthUser, classId: string, input: AssignmentInput, meta: RequestMeta = {}): Promise<Assignment> {
    const scope = await this.access.forClass(user, classId, ['org_admin', 'teacher', 'platform_admin']);
    await this.validateRef(input, scope.cls.programCode ?? null);
    const { row, learners } = await this.access.run(scope, async (tx) => {
      const [created] = await tx
        .insert(learnAssignments)
        .values({
          orgId: scope.orgId,
          classId,
          createdBy: user.id,
          title: input.title,
          taskType: input.task_type,
          refType: input.ref_type,
          refId: input.ref_id,
          dueAt: input.due_at ? new Date(input.due_at) : null,
        })
        .returning();
      const ls = await tx
        .select({ userId: iamOrgMemberships.userId })
        .from(iamOrgMemberships)
        .where(and(eq(iamOrgMemberships.classId, classId), eq(iamOrgMemberships.role, 'learner')));
      await this.audit.log(
        {
          action: 'b2b.assignment.create',
          actorUserId: user.id,
          actorRole: scope.role,
          entityType: 'assignment',
          entityId: created!.id,
          after: { class_id: classId, task_type: input.task_type, ref_type: input.ref_type },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      return { row: created!, learners: ls.map((l) => l.userId) };
    });
    const web = this.env.WEB_PUBLIC_URL.replace(/\/+$/, '');
    for (const learnerId of learners) {
      await this.notify
        .send(learnerId, 'b2b.assignment_new', {
          title: row.title,
          class_name: scope.cls.name,
          due_at: row.dueAt?.toISOString() ?? '',
          link: `${web}/vi/assignments`,
        })
        .catch((err: Error) =>
          this.logger.warn({ assignment_id: row.id, err: err.message.slice(0, 200) }, 'assignment notification failed'),
        );
    }
    return (await this.access.run(scope, (tx) => this.dtos(tx, [row])))[0]!;
  }

  private async dtos(tx: DbOrTx, rows: AssignmentRow[]): Promise<Assignment[]> {
    if (!rows.length) return [];
    const classIds = [...new Set(rows.map((r) => r.classId))];
    const learners = await tx
      .select({ classId: iamOrgMemberships.classId, userId: iamOrgMemberships.userId })
      .from(iamOrgMemberships)
      .where(and(inArray(iamOrgMemberships.classId, classIds), eq(iamOrgMemberships.role, 'learner')));
    const done = await tx
      .select({ assignmentId: learnAssignmentSubmissions.assignmentId, userId: learnAssignmentSubmissions.userId })
      .from(learnAssignmentSubmissions)
      .where(
        and(
          inArray(
            learnAssignmentSubmissions.assignmentId,
            rows.map((r) => r.id),
          ),
          isNotNull(learnAssignmentSubmissions.completedAt),
        ),
      );
    return rows.map((r) => {
      const current = new Set(learners.filter((l) => l.classId === r.classId).map((l) => l.userId));
      return {
        id: r.id,
        class_id: r.classId,
        title: r.title,
        task_type: r.taskType,
        ref_type: r.refType ?? null,
        ref_id: r.refId ?? null,
        due_at: r.dueAt?.toISOString() ?? null,
        created_at: r.createdAt.toISOString(),
        completed_count: done.filter((d) => d.assignmentId === r.id && current.has(d.userId)).length,
        learner_count: current.size,
      };
    });
  }

  async listForClass(
    user: AuthUser,
    classId: string,
    q: { cursor?: string; limit: number },
  ): Promise<{ data: Assignment[]; next_cursor: string | null }> {
    const scope = await this.access.forClass(user, classId, ['org_admin', 'teacher', 'platform_admin']);
    return this.access.run(scope, async (tx) => {
      const cur = decodeCursor<{ t: string; id: string }>(q.cursor);
      const rows = await tx
        .select()
        .from(learnAssignments)
        .where(
          and(
            eq(learnAssignments.classId, classId),
            cur
              ? or(
                  lt(learnAssignments.createdAt, new Date(cur.t)),
                  and(eq(learnAssignments.createdAt, new Date(cur.t)), lt(learnAssignments.id, cur.id)),
                )
              : undefined,
          ),
        )
        .orderBy(desc(learnAssignments.createdAt), desc(learnAssignments.id))
        .limit(q.limit + 1);
      const page = rows.slice(0, q.limit);
      const last = page.at(-1);
      return {
        data: await this.dtos(tx, page),
        next_cursor:
          rows.length > q.limit && last ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id }) : null,
      };
    });
  }

  // ------------------------------------------------------------------ bài của tôi
  async mine(
    user: AuthUser,
    q: { status: 'pending' | 'done' | 'all'; cursor?: string; limit: number },
  ): Promise<{ data: MyAssignment[]; next_cursor: string | null }> {
    // Người học có thể thuộc nhiều tổ chức → vai trò service, lọc tường minh theo lớp mà CHÍNH người gọi là học viên
    return this.access.service(async (tx) => {
      const cur = decodeCursor<{ t: string; id: string }>(q.cursor);
      const rows = await tx
        .select({
          a: learnAssignments,
          className: iamClasses.name,
          program: iamClasses.programCode,
          orgName: iamOrganizations.name,
          completedAt: learnAssignmentSubmissions.completedAt,
          result: learnAssignmentSubmissions.resultRef,
        })
        .from(learnAssignments)
        .innerJoin(
          iamOrgMemberships,
          and(
            eq(iamOrgMemberships.classId, learnAssignments.classId),
            eq(iamOrgMemberships.userId, user.id),
            eq(iamOrgMemberships.role, 'learner'),
          ),
        )
        .innerJoin(iamClasses, eq(iamClasses.id, learnAssignments.classId))
        .innerJoin(iamOrganizations, eq(iamOrganizations.id, learnAssignments.orgId))
        .leftJoin(
          learnAssignmentSubmissions,
          and(
            eq(learnAssignmentSubmissions.assignmentId, learnAssignments.id),
            eq(learnAssignmentSubmissions.userId, user.id),
          ),
        )
        .where(
          and(
            q.status === 'done'
              ? isNotNull(learnAssignmentSubmissions.completedAt)
              : q.status === 'pending'
                ? sql`${learnAssignmentSubmissions.completedAt} is null`
                : undefined,
            cur
              ? or(
                  lt(learnAssignments.createdAt, new Date(cur.t)),
                  and(eq(learnAssignments.createdAt, new Date(cur.t)), lt(learnAssignments.id, cur.id)),
                )
              : undefined,
          ),
        )
        .orderBy(desc(learnAssignments.createdAt), desc(learnAssignments.id))
        .limit(q.limit + 1);
      const page = rows.slice(0, q.limit);
      const last = page.at(-1);
      const now = Date.now();
      return {
        data: page.map((r) => ({
          id: r.a.id,
          title: r.a.title,
          task_type: r.a.taskType,
          ref_type: r.a.refType ?? null,
          ref_id: r.a.refId ?? null,
          program: r.program ?? null,
          due_at: r.a.dueAt?.toISOString() ?? null,
          class: { id: r.a.classId, name: r.className },
          org: { id: r.a.orgId, name: r.orgName },
          status: r.completedAt ? 'done' : r.a.dueAt && r.a.dueAt.getTime() < now ? 'overdue' : 'pending',
          completed_at: r.completedAt?.toISOString() ?? null,
          result: (r.result as Record<string, unknown> | null) ?? null,
        })),
        next_cursor:
          rows.length > q.limit && last ? encodeCursor({ t: last.a.createdAt.toISOString(), id: last.a.id }) : null,
      };
    });
  }

  // ------------------------------------------------------------------ tự hoàn thành
  /** Bài giao (ref) đang mở cho người học: thuộc lớp người học là học viên, giao trước thời điểm hoàn thành → ghi hoàn thành */
  private async complete(
    userId: string,
    refType: 'test_set' | 'lesson' | 'question',
    refIds: string[],
    result: Record<string, unknown>,
  ): Promise<number> {
    if (!refIds.length) return 0;
    return this.access.service(async (tx) => {
      const open = await tx
        .select({ id: learnAssignments.id })
        .from(learnAssignments)
        .innerJoin(
          iamOrgMemberships,
          and(
            eq(iamOrgMemberships.classId, learnAssignments.classId),
            eq(iamOrgMemberships.userId, userId),
            eq(iamOrgMemberships.role, 'learner'),
          ),
        )
        .where(
          and(
            eq(learnAssignments.refType, refType),
            inArray(learnAssignments.refId, refIds),
            lte(learnAssignments.createdAt, new Date()),
          ),
        );
      if (!open.length) return 0;
      await tx
        .insert(learnAssignmentSubmissions)
        .values(open.map((a) => ({ assignmentId: a.id, userId, resultRef: result, completedAt: new Date() })))
        .onConflictDoUpdate({
          target: [learnAssignmentSubmissions.assignmentId, learnAssignmentSubmissions.userId],
          set: {
            resultRef: sql`excluded.result_ref`,
            completedAt: sql`coalesce(${learnAssignmentSubmissions.completedAt}, excluded.completed_at)`,
          },
        });
      return open.length;
    });
  }

  private safe(label: string, fn: () => Promise<unknown>): Promise<void> {
    return fn().then(
      () => undefined,
      (err: Error) =>
        this.logger.warn({ err: err.message.slice(0, 200), event: label }, 'assignment completion failed'),
    );
  }

  @OnEvent('local.attempt.graded')
  onAttemptGraded(p: {
    user_id?: string;
    test_set_id?: string | null;
    attempt_id?: string;
    scaled_score?: number | null;
  }): Promise<void> {
    if (!p?.user_id || !p.test_set_id) return Promise.resolve();
    return this.safe('attempt.graded', () =>
      this.complete(p.user_id!, 'test_set', [p.test_set_id!], {
        attempt_id: p.attempt_id ?? null,
        scaled_score: p.scaled_score ?? null,
      }),
    );
  }

  @OnEvent('outbox.attempt.graded')
  onAttemptGradedOutbox(ev: { payload?: Parameters<AssignmentsService['onAttemptGraded']>[0] }): Promise<void> {
    return this.onAttemptGraded(ev?.payload ?? {});
  }

  @OnEvent('local.submission.graded')
  async onSubmissionGraded(p: {
    user_id?: string;
    submission_id?: string;
    attempt_id?: string | null;
    question_version_id?: string | null;
    overall_score?: number | null;
    status?: string;
  }): Promise<void> {
    // Bài nộp trong đề (attempt) tính theo đề – chỉ bài luyện lẻ ĐÃ CHẤM xong khớp bài giao Writing/Speaking
    if (!p?.user_id || p.attempt_id || !p.question_version_id || (p.status && p.status !== 'graded')) return;
    const versionId = p.question_version_id;
    await this.safe('submission.graded', async () => {
      const q = (await this.catalog.loadByVersionIds([versionId])).get(versionId);
      if (q)
        await this.complete(p.user_id!, 'question', [q.question_id], {
          submission_id: p.submission_id ?? null,
          overall_score: p.overall_score ?? null,
        });
    });
  }

  @OnEvent('outbox.submission.graded')
  onSubmissionGradedOutbox(ev: { payload?: Parameters<AssignmentsService['onSubmissionGraded']>[0] }): Promise<void> {
    return this.onSubmissionGraded(ev?.payload ?? {});
  }

  @OnEvent('local.lesson.completed')
  onLessonCompleted(p: { user_id?: string; lesson_id?: string; score?: number | null }): Promise<void> {
    if (!p?.user_id || !p.lesson_id) return Promise.resolve();
    return this.safe('lesson.completed', () =>
      this.complete(p.user_id!, 'lesson', [p.lesson_id!], { lesson_id: p.lesson_id, score: p.score ?? null }),
    );
  }

  @OnEvent('outbox.lesson.completed')
  onLessonCompletedOutbox(ev: { payload?: Parameters<AssignmentsService['onLessonCompleted']>[0] }): Promise<void> {
    return this.onLessonCompleted(ev?.payload ?? {});
  }

  // ------------------------------------------------------------------ báo cáo lớp
  async report(user: AuthUser, classId: string, q: { from?: string; to?: string }): Promise<ClassReport> {
    const scope = await this.access.forClass(user, classId, ['org_admin', 'teacher', 'platform_admin']);
    const to = q.to ?? vnToday();
    const from = q.from ?? new Date(vnDayStart(to).getTime() - 29 * DAY + 7 * 3600_000).toISOString().slice(0, 10);
    const fromAt = vnDayStart(from);
    const toAt = new Date(vnDayStart(to).getTime() + DAY);
    if (fromAt.getTime() >= toAt.getTime() || toAt.getTime() - fromAt.getTime() > 366 * DAY)
      throw new ValidationFailed({
        reason: 'invalid_range',
        issues: [{ path: 'from', message: 'from must be before to and the range at most 366 days' }],
      });
    const data = await this.access.run(scope, async (tx) => {
      const learners = await tx
        .select({ userId: iamOrgMemberships.userId })
        .from(iamOrgMemberships)
        .where(and(eq(iamOrgMemberships.classId, classId), eq(iamOrgMemberships.role, 'learner')));
      const assignments = await tx
        .select({ id: learnAssignments.id })
        .from(learnAssignments)
        .where(and(eq(learnAssignments.classId, classId), lt(learnAssignments.createdAt, toAt)));
      const done = assignments.length
        ? await tx
            .select({ userId: learnAssignmentSubmissions.userId, n: count() })
            .from(learnAssignmentSubmissions)
            .where(
              and(
                inArray(
                  learnAssignmentSubmissions.assignmentId,
                  assignments.map((a) => a.id),
                ),
                isNotNull(learnAssignmentSubmissions.completedAt),
                lt(learnAssignmentSubmissions.completedAt, toAt),
              ),
            )
            .groupBy(learnAssignmentSubmissions.userId)
        : [];
      return {
        learners: learners.map((l) => l.userId),
        total: assignments.length,
        done: new Map(done.map((d) => [d.userId, d.n])),
      };
    });
    const progress = await this.attempts.progressSummary(data.learners, scope.cls.programCode ?? null, fromAt, toAt);
    const contacts = new Map((await this.directory.contacts(data.learners)).map((c) => [c.id, c]));
    const rows = data.learners
      .map((id) => {
        const p = progress.get(id);
        const doneN = data.done.get(id) ?? 0;
        return {
          user_id: id,
          display_name: contacts.get(id)?.displayName ?? null,
          assignments_done: doneN,
          assignments_total: data.total,
          completion_rate: data.total ? Math.round((doneN / data.total) * 1000) / 10 : null,
          latest_scaled: p?.latest_scaled ?? null,
          attempts: p?.attempts ?? 0,
          study_minutes: p?.study_minutes ?? 0,
          last_active_at: p?.last_active_at ?? null,
        };
      })
      .sort((a, b) => (a.display_name ?? '').localeCompare(b.display_name ?? '', 'vi'));
    const rates = rows.map((r) => r.completion_rate).filter((x): x is number => x !== null);
    const scores = rows.map((r) => r.latest_scaled).filter((x): x is number => x !== null);
    const avg = (xs: number[]) =>
      xs.length ? Math.round((xs.reduce((t, x) => t + x, 0) / xs.length) * 10) / 10 : null;
    return {
      class: { id: classId, name: scope.cls.name, program: scope.cls.programCode ?? null },
      from,
      to,
      summary: {
        learners: rows.length,
        assignments: data.total,
        avg_completion: avg(rates),
        avg_scaled: avg(scores),
        active_learners: rows.filter((r) => r.attempts > 0).length,
      },
      learners: rows,
    };
  }
}
