import { Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { programDef, speakingTaskOf, speakingTasksOf, type SpeakingTask, type SpeakingTaskDef, type SpeakingTasksQuery } from '@allingo/schemas';
import { DbService } from '../../../shared/db/db.module.js';
import { decodeCursor, encodeCursor } from '../../../shared/http/cursor.js';
import { NotFound } from '../../../shared/http/errors.js';
import { FeatureFlagService } from '../../billing/index.js';
import { CatalogQueryService, type LoadedQuestion } from '../../catalog/index.js';
import type { SpeakingPrompt } from './speaking-result.js';

const { learnSubmissions, learnGradingResults } = schema;

export interface LoadedSpeakingTask {
  question: LoadedQuestion;
  def: SpeakingTaskDef;
  prompt: SpeakingPrompt & { image_asset_id?: string };
}

/**
 * C5 – đề Speaking (catalog `speaking` đã phát hành): GET /programs/{program}/speaking-tasks, GET /speaking-tasks/{id}.
 * Không trả `image_description`/answer_key; `reading_text` (TOEIC đọc to) là đề nên được trả.
 */
@Injectable()
export class SpeakingTasksService {
  constructor(
    private readonly dbs: DbService,
    private readonly catalog: CatalogQueryService,
    private readonly flags: FeatureFlagService,
  ) {}

  static asSpeakingTask(q: LoadedQuestion): LoadedSpeakingTask | null {
    if (q.content.type !== 'speaking') return null;
    const def = speakingTaskOf(q.content.task_type);
    if (!def || def.program !== q.program_code) return null;
    const c = q.content;
    return {
      question: q,
      def,
      prompt: { stem: c.stem ?? '', questions: c.questions, cue_points: c.cue_points, reading_text: c.reading_text, info_text: c.info_text, image_description: c.image_description, prep_seconds: c.prep_seconds, response_seconds: c.response_seconds, image_asset_id: c.image_asset_id, question_number: c.question_number },
    };
  }

  private async launched(program: string, userId: string): Promise<boolean> {
    const def = programDef(program);
    if (!def) return false;
    return def.launch_flag === null || (await this.flags.isEnabled(def.launch_flag, { userId, program }));
  }

  async list(userId: string, program: string, q: SpeakingTasksQuery): Promise<{ data: SpeakingTask[]; next_cursor: string | null }> {
    if (!(await this.launched(program, userId))) return { data: [], next_cursor: null };
    const defs = speakingTasksOf(program).filter((d) => !q.task_type || d.type === q.task_type);
    // C7: câu thuộc đề đầy đủ (đề TOEIC Speaking 11 câu) giữ nguyên vẹn cho Exam Mode – không vào danh sách luyện lẻ
    const bank = await this.catalog.publishedBank(program, [...new Set(defs.map((d) => d.section_code))], { excludeTestSetKinds: ['full'] });
    const loaded = await this.catalog.loadByVersionIds(bank.map((b) => b.question_version_id));
    const order = (t: LoadedSpeakingTask) => defs.findIndex((d) => d.type === t.def.type);
    const tasks = bank
      .map((b) => loaded.get(b.question_version_id))
      .filter((x): x is LoadedQuestion => !!x)
      .map((x) => SpeakingTasksService.asSpeakingTask(x))
      .filter((t): t is LoadedSpeakingTask => !!t && order(t) >= 0)
      .sort((a, b) => order(a) - order(b) || a.question.question_id.localeCompare(b.question.question_id));
    const offset = Math.max(0, Number(decodeCursor<{ o: number }>(q.cursor)?.o ?? 0) || 0);
    const page = tasks.slice(offset, offset + q.limit);
    return { data: await this.toDtos(page, userId), next_cursor: offset + q.limit < tasks.length ? encodeCursor({ o: offset + q.limit }) : null };
  }

  async get(userId: string, questionId: string): Promise<SpeakingTask> {
    for (const program of ['ielts', 'toeic'] as const) {
      const [q] = await this.catalog.loadPublishedByQuestionIds(program, [questionId]);
      const t = q ? SpeakingTasksService.asSpeakingTask(q) : null;
      if (t && (await this.launched(program, userId))) return (await this.toDtos([t], userId))[0]!;
    }
    throw new NotFound('speaking_task', questionId);
  }

  async byVersion(versionId: string): Promise<LoadedSpeakingTask | null> {
    const q = (await this.catalog.loadByVersionIds([versionId])).get(versionId);
    return q ? SpeakingTasksService.asSpeakingTask(q) : null;
  }

  async promptDtos(tasks: LoadedSpeakingTask[]): Promise<Map<string, Omit<SpeakingTask, 'my_last'>>> {
    const media = await this.catalog.mediaUrls(tasks.map((t) => t.prompt.image_asset_id).filter((x): x is string => !!x));
    return new Map(tasks.map((t) => [t.question.question_version_id, this.base(t, media)]));
  }

  private base(t: LoadedSpeakingTask, media: Map<string, { url: string; expires_at: string | null }>): Omit<SpeakingTask, 'my_last'> {
    const img = t.prompt.image_asset_id ? media.get(t.prompt.image_asset_id) : undefined;
    return {
      question_id: t.question.question_id,
      question_version_id: t.question.question_version_id,
      program: t.def.program,
      section_code: t.question.section_code,
      task_type: t.def.type,
      stem: t.prompt.stem,
      questions: t.prompt.questions ?? [],
      cue_points: t.prompt.cue_points ?? [],
      reading_text: t.prompt.reading_text ?? null,
      info_text: t.prompt.info_text ?? null,
      image: img && img.url ? { url: img.url, expires_at: img.expires_at } : null,
      prep_seconds: t.prompt.prep_seconds ?? t.def.prep_sec,
      response_seconds: t.prompt.response_seconds ?? t.def.response_sec,
      scale: t.def.scale,
      max_score: t.def.max_score,
      topic_code: t.question.topic_code,
      difficulty: t.question.difficulty,
    };
  }

  private async toDtos(tasks: LoadedSpeakingTask[], userId: string): Promise<SpeakingTask[]> {
    if (tasks.length === 0) return [];
    const media = await this.catalog.mediaUrls(tasks.map((t) => t.prompt.image_asset_id).filter((x): x is string => !!x));
    const last = await this.lastByQuestion(userId, tasks.map((t) => t.question.question_id));
    return tasks.map((t) => ({ ...this.base(t, media), my_last: last.get(t.question.question_id) ?? null }));
  }

  /** Lần nộp gần nhất theo đề (mọi phiên bản) – phiên bản → question_id qua catalog (§5.1) */
  private async lastByQuestion(userId: string, questionIds: string[]): Promise<Map<string, NonNullable<SpeakingTask['my_last']>>> {
    const rows = await this.dbs.db
      .selectDistinctOn([learnSubmissions.promptRefId], { versionId: learnSubmissions.promptRefId, id: learnSubmissions.id, status: learnSubmissions.status, overall: learnGradingResults.overallScore, createdAt: learnSubmissions.createdAt })
      .from(learnSubmissions)
      .leftJoin(learnGradingResults, eq(learnGradingResults.submissionId, learnSubmissions.id))
      .where(and(eq(learnSubmissions.userId, userId), eq(learnSubmissions.kind, 'speaking'), sql`${learnSubmissions.promptRefId} is not null`))
      .orderBy(learnSubmissions.promptRefId, desc(learnSubmissions.createdAt))
      .limit(500);
    const versions = await this.catalog.loadByVersionIds(rows.map((r) => r.versionId!).filter(Boolean));
    const wanted = new Set(questionIds);
    const out = new Map<string, NonNullable<SpeakingTask['my_last']>>();
    for (const r of rows) {
      const qid = versions.get(r.versionId!)?.question_id;
      if (!qid || !wanted.has(qid)) continue;
      const prev = out.get(qid);
      if (prev && prev.created_at >= r.createdAt.toISOString()) continue;
      out.set(qid, { submission_id: r.id, status: r.status, overall_score: r.overall === null ? null : Number(r.overall), created_at: r.createdAt.toISOString() });
    }
    return out;
  }
}
