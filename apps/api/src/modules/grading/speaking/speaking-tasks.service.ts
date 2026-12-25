import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { CJK_SPEAKING_FLAG, IMPROMPTU_PART_TASK, impromptuPartOfTask, impromptuPartsOf, isCjkSpeechLocale, programDef, SPEAKING_TASK_TYPES, SPEAKING_TASKS, speakingLanguageOf, speakingTaskOf, speakingTasksOf, speechLocaleOf, type ImpromptuDrawInput, type ImpromptuMeta, type ImpromptuPrompt, type ProgramCode, type SpeakingTask, type SpeakingTaskDef, type SpeakingTasksQuery } from '@allingo/schemas';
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
  prompt: SpeakingPrompt & { image_asset_id?: string; audio_asset_id?: string };
  /** Đợt 1 – có khối này = đề ngẫu hứng (POST /impromptu/draw), không vào danh sách đề luyện thường */
  impromptu: ImpromptuMeta | null;
}

/** D8: chương trình có nhiệm vụ Speaking (registry SPEAKING_TASKS) – GET /speaking-tasks/{id} dò theo thứ tự này */
const SPEAKING_PROGRAMS: readonly ProgramCode[] = [...new Set(SPEAKING_TASK_TYPES.map((t) => SPEAKING_TASKS[t].program))];

/**
 * C5 – đề Speaking (catalog `speaking` đã phát hành): GET /programs/{program}/speaking-tasks, GET /speaking-tasks/{id}.
 * Không trả `image_description`/answer_key; `reading_text` (TOEIC đọc to) là đề nên được trả.
 * D8: luyện nói JLPT (phần thi `speaking` chỉ luyện tập) – cần thêm cờ ra mắt `ff.grading.speaking_cjk`; KHÔNG trả `listen_text`
 * (đoạn nghe của bài kể lại – chỉ trả `audio` URL ký); chữ tiếng Nhật giữ chú âm `{漢字|かな}` (web hiển thị furigana).
 * D8 – HSKK: ngân hàng luyện (câu không thuộc đề `full`) của 6 dạng `hskk_*` – cùng cờ CJK; nghe nhắc lại/nghe trả lời chỉ có
 * `audio` (câu nghe bí mật tới khi nộp – Submission.author_meta), trả lời câu hỏi có `questions` + `questions_pinyin`, nhìn tranh có `image`.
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
      prompt: {
        stem: c.stem ?? '',
        questions: c.questions,
        cue_points: c.cue_points,
        reading_text: c.reading_text,
        info_text: c.info_text,
        situation: c.situation,
        listener: c.listener,
        listen_text: c.listen_text,
        questions_pinyin: c.questions_pinyin,
        image_description: c.image_description,
        prep_seconds: c.prep_seconds,
        response_seconds: c.response_seconds,
        image_asset_id: c.image_asset_id,
        audio_asset_id: c.media?.audio_asset_id,
        question_number: c.question_number,
        level: q.difficulty,
      },
      impromptu: c.impromptu ?? null,
    };
  }

  private async launched(program: string, userId: string): Promise<boolean> {
    const def = programDef(program);
    if (!def) return false;
    return def.launch_flag === null || (await this.flags.isEnabled(def.launch_flag, { userId, program }));
  }

  /** D8: đề Speaking dùng được = chương trình đã ra mắt + (tiếng Nhật/Trung) cờ ra mắt tối `ff.grading.speaking_cjk` */
  private async available(program: string, userId: string): Promise<boolean> {
    if (!(await this.launched(program, userId))) return false;
    return !isCjkSpeechLocale(speechLocaleOf(program)) || (await this.flags.isEnabled(CJK_SPEAKING_FLAG, { userId, program }));
  }

  async list(userId: string, program: string, q: SpeakingTasksQuery): Promise<{ data: SpeakingTask[]; next_cursor: string | null }> {
    if (!(await this.available(program, userId))) return { data: [], next_cursor: null };
    const defs = speakingTasksOf(program).filter((d) => !q.task_type || d.type === q.task_type);
    // C7: câu thuộc đề đầy đủ (đề TOEIC Speaking 11 câu) giữ nguyên vẹn cho Exam Mode – không vào danh sách luyện lẻ
    const bank = await this.catalog.publishedBank(program, [...new Set(defs.map((d) => d.section_code))], { excludeTestSetKinds: ['full'] });
    const loaded = await this.catalog.loadByVersionIds(bank.map((b) => b.question_version_id));
    const order = (t: LoadedSpeakingTask) => defs.findIndex((d) => d.type === t.def.type);
    const tasks = bank
      .map((b) => loaded.get(b.question_version_id))
      .filter((x): x is LoadedQuestion => !!x)
      .map((x) => SpeakingTasksService.asSpeakingTask(x))
      // Đợt 1: đề ngẫu hứng chỉ đến qua POST /impromptu/draw
      .filter((t): t is LoadedSpeakingTask => !!t && order(t) >= 0 && !t.impromptu)
      .sort((a, b) => order(a) - order(b) || a.question.question_id.localeCompare(b.question.question_id));
    const offset = Math.max(0, Number(decodeCursor<{ o: number }>(q.cursor)?.o ?? 0) || 0);
    const page = tasks.slice(offset, offset + q.limit);
    return { data: await this.toDtos(page, userId), next_cursor: offset + q.limit < tasks.length ? encodeCursor({ o: offset + q.limit }) : null };
  }

  async get(userId: string, questionId: string): Promise<SpeakingTask> {
    // D8: mọi chương trình có nhiệm vụ Speaking (IELTS, TOEIC, JLPT luyện tập) – trước đây chỉ ielts/toeic
    for (const program of SPEAKING_PROGRAMS) {
      const [q] = await this.catalog.loadPublishedByQuestionIds(program, [questionId]);
      const t = q ? SpeakingTasksService.asSpeakingTask(q) : null;
      if (t && (await this.available(program, userId))) return (await this.toDtos([t], userId))[0]!;
    }
    throw new NotFound('speaking_task', questionId);
  }

  /**
   * Đợt 1 – quay đề ngẫu hứng: câu speaking đã phát hành có khối `impromptu` của chương trình (đã ra mắt), lọc Part/nhóm chủ đề,
   * chọn ngẫu nhiên, tránh `exclude` khi còn đề khác. `topic_groups` = nhóm còn đề của Part đang lọc (chip trên web).
   */
  async draw(userId: string, input: ImpromptuDrawInput): Promise<ImpromptuPrompt> {
    const program = input.program;
    if (!(await this.launched(program, userId))) throw new NotFound('impromptu_prompt', program);
    const parts = input.part ? [input.part] : impromptuPartsOf(program);
    const types = new Set(parts.map((p) => IMPROMPTU_PART_TASK[p]));
    const defs = speakingTasksOf(program).filter((d) => types.has(d.type));
    const bank = await this.catalog.publishedBank(program, [...new Set(defs.map((d) => d.section_code))], { excludeTestSetKinds: ['full'] });
    const loaded = await this.catalog.loadByVersionIds(bank.map((b) => b.question_version_id));
    const pool = bank
      .map((b) => loaded.get(b.question_version_id))
      .filter((x): x is LoadedQuestion => !!x)
      .map((x) => SpeakingTasksService.asSpeakingTask(x))
      .filter((t): t is LoadedSpeakingTask & { impromptu: ImpromptuMeta } => !!t && !!t.impromptu && types.has(t.def.type));
    const topicGroups = [...new Set(pool.map((t) => t.impromptu.topic_group))].sort();
    const matching = pool.filter((t) => !input.topic_group || t.impromptu.topic_group === input.topic_group);
    if (!matching.length) throw new NotFound('impromptu_prompt', input.topic_group ?? input.part ?? program);
    const excluded = new Set(input.exclude);
    const fresh = matching.filter((t) => !excluded.has(t.question.question_version_id));
    const choices = fresh.length ? fresh : matching;
    const pick = choices[randomInt(choices.length)]!;
    const meta = pick.impromptu;
    return {
      prompt_id: pick.question.question_version_id,
      question_id: pick.question.question_id,
      program,
      part: impromptuPartOfTask(pick.def.type)!,
      task_type: pick.def.type,
      topic_group: meta.topic_group,
      text: pick.prompt.stem,
      questions: pick.prompt.questions ?? [],
      cue_card: pick.prompt.cue_points ?? [],
      prep_seconds: pick.prompt.prep_seconds ?? pick.def.prep_sec,
      answer_seconds: pick.prompt.response_seconds ?? pick.def.response_sec,
      framework: meta.framework ? { name: meta.framework.name, hints: meta.framework.hints } : null,
      useful_phrases: meta.useful_phrases,
      connectors: meta.connectors,
      scale: pick.def.scale,
      max_score: pick.def.max_score,
      topic_groups: topicGroups,
    };
  }

  async byVersion(versionId: string): Promise<LoadedSpeakingTask | null> {
    const q = (await this.catalog.loadByVersionIds([versionId])).get(versionId);
    return q ? SpeakingTasksService.asSpeakingTask(q) : null;
  }

  /** Phiên bản đang phát hành của đề (chương trình đã ra mắt) – null khi đề đã gỡ / chương trình chưa mở (D8: / cờ CJK tắt) */
  async currentVersion(userId: string, t: LoadedSpeakingTask): Promise<string | null> {
    if (!(await this.available(t.def.program, userId))) return null;
    const [q] = await this.catalog.loadPublishedByQuestionIds(t.def.program, [t.question.question_id]);
    return q?.question_version_id ?? null;
  }

  /** Ảnh đề + (D8) audio đoạn nghe của bài kể lại – URL ký; asset chưa sẵn sàng → không có URL */
  private mediaOf(tasks: LoadedSpeakingTask[]) {
    return this.catalog.mediaUrls(tasks.flatMap((t) => [t.prompt.image_asset_id, t.prompt.audio_asset_id]).filter((x): x is string => !!x));
  }

  async promptDtos(tasks: LoadedSpeakingTask[]): Promise<Map<string, Omit<SpeakingTask, 'my_last'>>> {
    const media = await this.mediaOf(tasks);
    return new Map(tasks.map((t) => [t.question.question_version_id, this.base(t, media)]));
  }

  private base(t: LoadedSpeakingTask, media: Map<string, { url: string; expires_at: string | null }>): Omit<SpeakingTask, 'my_last'> {
    const img = t.prompt.image_asset_id ? media.get(t.prompt.image_asset_id) : undefined;
    const audio = t.prompt.audio_asset_id ? media.get(t.prompt.audio_asset_id) : undefined;
    // `listen_text` (đoạn nghe của bài kể lại) KHÔNG có trong DTO – chỉ audio
    return {
      question_id: t.question.question_id,
      question_version_id: t.question.question_version_id,
      program: t.def.program,
      section_code: t.question.section_code,
      task_type: t.def.type,
      language: speakingLanguageOf(t.def.program),
      stem: t.prompt.stem,
      questions: t.prompt.questions ?? [],
      // D8 – HSKK: pinyin câu hỏi (chỉ khi đề có)
      ...(t.prompt.questions_pinyin?.length ? { questions_pinyin: t.prompt.questions_pinyin } : {}),
      cue_points: t.prompt.cue_points ?? [],
      reading_text: t.prompt.reading_text ?? null,
      info_text: t.prompt.info_text ?? null,
      situation: t.prompt.situation ?? null,
      listener: t.prompt.listener ?? null,
      audio: audio && audio.url ? { url: audio.url, expires_at: audio.expires_at } : null,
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
    const media = await this.mediaOf(tasks);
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
