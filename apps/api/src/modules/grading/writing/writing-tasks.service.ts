import { Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import {
  programDef,
  writingTaskOf,
  writingTasksOf,
  type WritingTask,
  type WritingTaskDef,
  type WritingTasksQuery,
  WRITING_TASKS,
  type ProgramCode,
} from '@allingo/schemas';
import { DbService } from '../../../shared/db/db.module.js';
import { decodeCursor, encodeCursor } from '../../../shared/http/cursor.js';
import { NotFound } from '../../../shared/http/errors.js';
import { FeatureFlagService } from '../../billing/index.js';
import { CatalogQueryService, type LoadedQuestion } from '../../catalog/index.js';
import type { EssayPrompt } from './writing-result.js';

const { learnSubmissions, learnGradingResults } = schema;

/** Đề essay đã nạp kèm cấu hình nhiệm vụ */
export interface LoadedWritingTask {
  question: LoadedQuestion;
  def: WritingTaskDef;
  prompt: EssayPrompt & { image_asset_id?: string; time_limit_sec?: number };
}

/**
 * C4 – đề Writing (catalog essay đã phát hành) cho người học: GET /programs/{program}/writing-tasks, GET /writing-tasks/{id}.
 * Đọc catalog qua CatalogQueryService (ranh giới module §5.1); `my_last` đọc learn.submissions (bảng của grading).
 */
/** Chương trình có nhiệm vụ Writing (theo WRITING_TASKS, giữ thứ tự xuất hiện) */
const WRITING_PROGRAMS: readonly ProgramCode[] = [...new Set(Object.values(WRITING_TASKS).map((d) => d.program))];

@Injectable()
export class WritingTasksService {
  constructor(
    private readonly dbs: DbService,
    private readonly catalog: CatalogQueryService,
    private readonly flags: FeatureFlagService,
  ) {}

  /** Câu essay + cấu hình nhiệm vụ; không phải essay / task_type lạ → null */
  static asWritingTask(q: LoadedQuestion): LoadedWritingTask | null {
    if (q.content.type !== 'essay') return null;
    const def = writingTaskOf(q.content.task_type);
    if (!def || def.program !== q.program_code) return null;
    const c = q.content;
    return {
      question: q,
      def,
      prompt: {
        stem: c.stem ?? '',
        image_description: c.image_description,
        keywords: c.keywords,
        request_text: c.request_text,
        bullets: c.bullets,
        word_limit: c.word_limit,
        image_asset_id: c.image_asset_id,
        time_limit_sec: c.time_limit_sec,
        question_number: c.question_number,
      },
    };
  }

  /** Chương trình đã ra mắt? (TOEIC luôn mở; IELTS theo ff.catalog.program.ielts) */
  private async launched(program: string, userId: string): Promise<boolean> {
    const def = programDef(program);
    if (!def) return false;
    return def.launch_flag === null || (await this.flags.isEnabled(def.launch_flag, { userId, program }));
  }

  async list(
    userId: string,
    program: string,
    q: WritingTasksQuery,
  ): Promise<{ data: WritingTask[]; next_cursor: string | null }> {
    if (!(await this.launched(program, userId))) return { data: [], next_cursor: null };
    const defs = writingTasksOf(program).filter((d) => !q.task_type || d.type === q.task_type);
    const sections = [...new Set(defs.map((d) => d.section_code))];
    // C7: câu thuộc đề đầy đủ (đề TOEIC Writing 8 câu) giữ nguyên vẹn cho Exam Mode – không vào danh sách luyện lẻ
    const bank = await this.catalog.publishedBank(program, sections, { excludeTestSetKinds: ['full'] });
    const loaded = await this.catalog.loadByVersionIds(bank.map((b) => b.question_version_id));
    const order = (t: LoadedWritingTask) => defs.findIndex((d) => d.type === t.def.type);
    const tasks = bank
      .map((b) => loaded.get(b.question_version_id))
      .filter((x): x is LoadedQuestion => !!x)
      .map((x) => WritingTasksService.asWritingTask(x))
      .filter((t): t is LoadedWritingTask => !!t && order(t) >= 0)
      .sort((a, b) => order(a) - order(b) || a.question.question_id.localeCompare(b.question.question_id));
    const offset = Math.max(0, Number(decodeCursor<{ o: number }>(q.cursor)?.o ?? 0) || 0);
    const page = tasks.slice(offset, offset + q.limit);
    const next = offset + q.limit < tasks.length ? encodeCursor({ o: offset + q.limit }) : null;
    return { data: await this.toDtos(page, userId), next_cursor: next };
  }

  async get(userId: string, questionId: string): Promise<WritingTask> {
    // Đợt 4: mọi chương trình có nhiệm vụ Writing (IELTS, TOEIC, HSK) – trước đây cứng ielts/toeic
    for (const program of WRITING_PROGRAMS) {
      const [q] = await this.catalog.loadPublishedByQuestionIds(program, [questionId]);
      const t = q ? WritingTasksService.asWritingTask(q) : null;
      if (t && (await this.launched(program, userId))) return (await this.toDtos([t], userId))[0]!;
    }
    throw new NotFound('writing_task', questionId);
  }

  /** Phiên bản đề theo question_version_id (nộp bài / làm lại / hiển thị bài đã nộp) – kể cả phiên bản cũ */
  async byVersion(versionId: string): Promise<LoadedWritingTask | null> {
    const q = (await this.catalog.loadByVersionIds([versionId])).get(versionId);
    return q ? WritingTasksService.asWritingTask(q) : null;
  }

  /** DTO đề (không my_last) cho Submission.prompt */
  async promptDtos(tasks: LoadedWritingTask[]): Promise<Map<string, Omit<WritingTask, 'my_last'>>> {
    const media = await this.catalog.mediaUrls(
      tasks.map((t) => t.prompt.image_asset_id).filter((x): x is string => !!x),
    );
    return new Map(tasks.map((t) => [t.question.question_version_id, this.base(t, media)]));
  }

  private base(
    t: LoadedWritingTask,
    media: Map<string, { url: string; expires_at: string | null }>,
  ): Omit<WritingTask, 'my_last'> {
    const img = t.prompt.image_asset_id ? media.get(t.prompt.image_asset_id) : undefined;
    return {
      question_id: t.question.question_id,
      question_version_id: t.question.question_version_id,
      program: t.def.program,
      section_code: t.question.section_code,
      task_type: t.def.type,
      stem: t.prompt.stem,
      image: img && img.url ? { url: img.url, expires_at: img.expires_at } : null,
      keywords: t.prompt.keywords ?? [],
      request_text: t.prompt.request_text ?? null,
      bullets: t.prompt.bullets ?? [],
      word_limit: {
        min: t.prompt.word_limit?.min && t.prompt.word_limit.min > 0 ? t.prompt.word_limit.min : t.def.min_words,
        max: t.prompt.word_limit?.max ?? t.def.max_words,
      },
      time_limit_sec: t.prompt.time_limit_sec ?? t.def.time_sec,
      scale: t.def.scale,
      max_score: t.def.max_score,
      topic_code: t.question.topic_code,
      difficulty: t.question.difficulty,
    };
  }

  private async toDtos(tasks: LoadedWritingTask[], userId: string): Promise<WritingTask[]> {
    if (tasks.length === 0) return [];
    const media = await this.catalog.mediaUrls(
      tasks.map((t) => t.prompt.image_asset_id).filter((x): x is string => !!x),
    );
    const last = await this.lastByQuestion(
      userId,
      tasks.map((t) => t.question.question_id),
    );
    return tasks.map((t) => ({ ...this.base(t, media), my_last: last.get(t.question.question_id) ?? null }));
  }

  /**
   * Lần nộp gần nhất theo đề (mọi phiên bản): bài mới nhất theo từng question_version_id (prompt_ref_id) của người học, rồi quy
   * phiên bản → question_id qua CatalogQueryService (không đọc bảng catalog trực tiếp – §5.1).
   */
  private async lastByQuestion(userId: string, questionIds: string[]): Promise<Map<string, WritingTask['my_last']>> {
    if (questionIds.length === 0) return new Map();
    const rows = await this.dbs.db
      .selectDistinctOn([learnSubmissions.promptRefId], {
        versionId: learnSubmissions.promptRefId,
        id: learnSubmissions.id,
        status: learnSubmissions.status,
        overall: learnGradingResults.overallScore,
        createdAt: learnSubmissions.createdAt,
      })
      .from(learnSubmissions)
      .leftJoin(learnGradingResults, eq(learnGradingResults.submissionId, learnSubmissions.id))
      .where(
        and(
          eq(learnSubmissions.userId, userId),
          eq(learnSubmissions.kind, 'writing'),
          eq(learnSubmissions.promptRefType, 'question'),
          sql`${learnSubmissions.promptRefId} is not null`,
        ),
      )
      .orderBy(learnSubmissions.promptRefId, desc(learnSubmissions.createdAt))
      .limit(500);
    const versions = await this.catalog.loadByVersionIds(rows.map((r) => r.versionId!).filter(Boolean));
    const wanted = new Set(questionIds);
    const out = new Map<string, NonNullable<WritingTask['my_last']>>();
    for (const r of rows) {
      const qid = versions.get(r.versionId!)?.question_id;
      if (!qid || !wanted.has(qid)) continue;
      const prev = out.get(qid);
      if (prev && prev.created_at >= r.createdAt.toISOString()) continue;
      out.set(qid, {
        submission_id: r.id,
        status: r.status,
        overall_score: r.overall === null ? null : Number(r.overall),
        created_at: r.createdAt.toISOString(),
      });
    }
    return out;
  }
}
