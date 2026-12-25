import { Injectable } from '@nestjs/common';
import { and, desc, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { diagnoseAttempt, isIeltsModule, scoreByProgram, type DiagnosisQuestion, type IeltsModule } from '@allingo/scoring';
import {
  ATTEMPT_GRACE_SECONDS,
  isIeltsWsSection,
  numberMarks,
  type ExamFormat,
  type QuestionPublic,
  AUDIO_PLAY_EVENT_TYPES,
  DOMAIN_EVENTS,
  XP_RULES,
  attemptXp,
  gateForTestSetKind,
  attemptDraftStateSchema,
  grade,
  isAnswered,
  correctAnswerOf,
  marksOf,
  programDef,
  skillOfSection,
  timedDrillBudgetSeconds,
  type AnswerInput,
  type AttemptMediaList,
  type Attempt,
  type AttemptAnswerInput,
  type AttemptAnswersPut,
  type AttemptCreate,
  type AttemptDraftState,
  type AttemptEvent,
  type AttemptResult,
  type AttemptReview,
  type AttemptSummary,
  type GateKey,
  type LocalizedText,
  type ProgramCode,
  type ScoreBreakdown,
  type SkillBreakdown,
  type ToeicScaled,
  type ToeicSwDraft,
  type TranscriptHighlight,
} from '@allingo/schemas';
import { DbService, type DbOrTx } from '../../shared/db/db.module.js';
import { RedisService } from '../../shared/cache/redis.module.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { IdempotencyService } from '../../shared/http/idempotency.js';
import { Conflict, Forbidden, NotFound, ValidationFailed } from '../../shared/http/errors.js';
import { encodeCursor, decodeCursor } from '../../shared/http/cursor.js';
import { getLogger } from '../../shared/telemetry/logger.js';
import { CatalogQueryService, SearchService, type LoadedQuestion, type PracticeHistory } from '../catalog/index.js';
import { FeatureGateService } from '../billing/index.js';
import { AiGatewayService, ExplanationCacheService, explainChoiceKey } from '../ai-gateway/index.js';
import { EnrollmentsService, UsersService } from '../iam/index.js';
import { EXAM_LOCK_KEY } from '../../shared/exam/exam-mode.js';
import { NotesService } from './notes.service.js';
import { ToeicSwService } from './toeic-sw.service.js';
import { IeltsFullService } from './ielts-full.service.js';
import { evidenceSegments, listenWindowClosed, listeningTimings, lockedSkills, planTotalSec, skillPlan, skillWindows, type FormatSection } from './ielts-format.js';

type IeltsDraftFormat = NonNullable<AttemptDraftState['ielts_format']>;

const { learnAttempts, learnAttemptAnswers, catalogTestSets } = schema;
type AttemptRow = typeof learnAttempts.$inferSelect;

/**
 * Test Engine (master prompt §4.1 D): attempt có snapshot question_version, nháp idempotent, nộp idempotent, chấm bằng
 * packages/schemas.grade(), quy đổi điểm bằng packages/scoring, outbox attempt.graded, XP cho learning.
 */
/** Chế độ được xem đáp án ngay sau khi trả lời */
const FEEDBACK_MODES: ReadonlySet<string> = new Set(['practice', 'drill']);
/** "Câu sai gần đây" cho nguồn câu luyện (Sprint 4) */
const WRONG_RECENT_DAYS = 30;
/** Câu luyện khi tạo attempt từ section_id (POST /attempts) */
const SECTION_DRILL_COUNT = 10;

type TestSetInfo = { title: LocalizedText | null; kind: string } | null;

/** C3: audio một part Listening chưa có thời lượng (chưa xử lý xong) – cửa sổ phát mặc định */
const PART_AUDIO_FALLBACK_MS = 10 * 60_000;

@Injectable()
export class AttemptsService {
  private readonly logger = getLogger({ component: 'test-engine' });

  constructor(
    private readonly dbs: DbService,
    private readonly redis: RedisService,
    private readonly outbox: OutboxService,
    private readonly idem: IdempotencyService,
    private readonly catalog: CatalogQueryService,
    private readonly search: SearchService,
    private readonly gate: FeatureGateService,
    private readonly explanationCache: ExplanationCacheService,
    private readonly enrollments: EnrollmentsService,
    private readonly users: UsersService,
    private readonly gateway: AiGatewayService,
    private readonly notes: NotesService,
    private readonly sw: ToeicSwService,
    private readonly ieltsFull: IeltsFullService,
  ) {}

  // ------------------------------------------------------------------ tạo attempt
  async create(userId: string, input: AttemptCreate, idempotencyKey?: string): Promise<Attempt> {
    const existing = await this.idem.get<{ attempt_id: string }>(userId, idempotencyKey);
    if (existing) return this.get(userId, existing.attempt_id);

    let questions: LoadedQuestion[];
    let gateKey: GateKey;
    let contentIsFree = false;
    let timeLimitSec: number | null = null;
    let testSet: TestSetInfo = null;
    let ieltsFormat: IeltsDraftFormat | null = null;
    let toeicSw: ToeicSwDraft | null = null;
    if (input.test_set_id) {
      const ts = await this.catalog.requireTestSetPublished(input.test_set_id);
      if (ts.ts.programCode !== input.program) throw new ValidationFailed({ issues: [{ path: 'program', message: 'test set belongs to another program' }] });
      questions = await this.catalog.loadTestSetQuestions(input.test_set_id);
      // Gating S7: bảng FEATURE_GATES (packages/config/entitlements.ts) – đề miễn phí bỏ qua quyền nhưng vẫn tiêu quota
      gateKey = gateForTestSetKind(ts.ts.kind);
      contentIsFree = ts.ts.isFree;
      // exam: đồng hồ của đề; timed_drill: giới hạn theo Part (Sprint 4); practice/drill/diagnostic: không giới hạn
      timeLimitSec = input.mode === 'exam' ? (ts.ts.durationSec ?? null) : input.mode === 'timed_drill' ? await this.timedDrillBudget(questions) : null;
      testSet = { title: ts.ts.title, kind: ts.ts.kind };
      // C3: đề IELTS – chốt định dạng thi máy tính; Exam Mode đề full có đồng hồ theo kỹ năng → hạn chung = tổng các kỹ năng
      ieltsFormat = await this.ieltsFormatFor(input.program, input.test_set_id, ts.ts.kind, ts.ts.level ?? null, input.mode, questions);
      if (ieltsFormat?.clocks) timeLimitSec = planTotalSec(ieltsFormat.plan);
      // Kiểm tra quyền trước khi tải/đếm (403 sớm, không tiêu quota)
      await this.gate.check(userId, input.program, gateKey, { contentIsFree });
      // C7: đề TOEIC Speaking/Writing đầy đủ – chỉ Exam Mode, kill-switch chấm, quyền grade_*, đủ credit; đồng hồ theo bước
      const sw = await this.sw.prepare(userId, input.program, input.mode, questions);
      if (sw) {
        toeicSw = sw.draft;
        timeLimitSec = Math.max(ts.ts.durationSec ?? 0, sw.totalSec);
      }
      // Đợt 2: đề IELTS đầy đủ 4 kỹ năng – Listening/Reading theo đồng hồ kỹ năng (C3), rồi Writing/Speaking theo bước (ielts_ws)
      const autoClocks = !!ieltsFormat?.clocks && ieltsFormat.plan.length > 0;
      const ws = await this.ieltsFull.prepare(userId, input.program, ts.ts.kind, input.mode, questions, autoClocks);
      if (ws) {
        toeicSw = ws.draft;
        timeLimitSec = (autoClocks ? planTotalSec(ieltsFormat!.plan) : 0) + ws.totalSec;
      }
    } else if (input.section_id) {
      const section = await this.catalog.sectionById(input.section_id);
      if (!section || section.programCode !== input.program) throw new NotFound('section', input.section_id);
      questions = await this.catalog.randomQuestions(input.program, { section_code: section.code, count: SECTION_DRILL_COUNT, history: await this.practiceHistory(userId, input.program) });
      gateKey = 'part_drill';
      timeLimitSec = input.mode === 'timed_drill' ? await this.timedDrillBudget(questions) : null;
    } else {
      throw new ValidationFailed({ issues: [{ path: 'test_set_id', message: 'test_set_id or section_id is required' }] });
    }
    if (questions.length === 0) throw new ValidationFailed({ issues: [{ path: 'test_set_id', message: 'no published questions' }] });

    const ticket = await this.gate.consume(userId, input.program, gateKey, { contentIsFree });
    const quota = ticket.quota;
    try {
      const now = new Date();
      const expiresAt = timeLimitSec ? new Date(now.getTime() + timeLimitSec * 1000) : null;
      const draft: AttemptDraftState = {
        question_order: questions.map((q) => ({ question_id: q.question_id, question_version_id: q.question_version_id, section_code: q.section_code, group_key: q.group_key, order_no: q.order_no })),
        time_limit_sec: timeLimitSec,
        expires_at: expiresAt?.toISOString() ?? null,
        section_elapsed_sec: {},
        ui_state: {},
        events: [],
        audio_plays: {},
        answered_count: 0,
        last_saved_at: null,
        skill_started_at: {},
        listen_started_at: {},
        ielts_format: ieltsFormat,
        toeic_sw: toeicSw,
      };
      const attemptId = await this.dbs.db.transaction(async (tx) => {
        await this.enrollments.ensure(userId, input.program, tx);
        const [row] = await tx
          .insert(learnAttempts)
          .values({ userId, programCode: input.program, testSetId: input.test_set_id ?? null, sectionId: input.section_id ?? null, mode: input.mode, status: 'in_progress', draftState: draft, device: input.device ?? null, planTaskId: input.plan_task_id ?? null })
          .returning({ id: learnAttempts.id });
        await this.outbox.write(tx, { aggregateType: 'attempt', aggregateId: row!.id, eventType: DOMAIN_EVENTS.ATTEMPT_STARTED, payload: { attempt_id: row!.id, user_id: userId, program: input.program, mode: input.mode, test_set_id: input.test_set_id ?? null, question_count: questions.length } });
        return row!.id;
      });
      if (input.mode === 'exam') {
        const ttl = timeLimitSec ? timeLimitSec + ATTEMPT_GRACE_SECONDS + 60 : 4 * 3600;
        await this.redis.safe((r) => r.set(EXAM_LOCK_KEY(userId), attemptId, 'EX', ttl));
      }
      await this.idem.set(userId, idempotencyKey, { attempt_id: attemptId });
      this.logger.info({ attempt_id: attemptId, mode: input.mode, questions: questions.length, quota: quota?.used }, 'attempt created');
      return this.assemble(userId, attemptId, questions, { testSet });
    } catch (err) {
      await ticket.release();
      throw err;
    }
  }

  // ------------------------------------------------------------------ đọc
  private async ownedAttempt(userId: string, attemptId: string, db: DbOrTx = this.dbs.db, lock = false): Promise<AttemptRow> {
    const q = db.select().from(learnAttempts).where(eq(learnAttempts.id, attemptId)).limit(1);
    const [row] = lock ? await q.for('update') : await q;
    if (!row) throw new NotFound('attempt', attemptId);
    if (row.userId !== userId) throw new Forbidden();
    return row;
  }

  private draftOf(row: AttemptRow): AttemptDraftState {
    return attemptDraftStateSchema.parse(row.draftState ?? {});
  }

  async get(userId: string, attemptId: string): Promise<Attempt> {
    const row = await this.ownedAttempt(userId, attemptId);
    const draft = this.draftOf(row);
    const map = await this.catalog.loadByVersionIds(draft.question_order.map((q) => q.question_version_id));
    const questions = draft.question_order.map((o) => {
      const q = map.get(o.question_version_id);
      if (!q) throw new NotFound('question_version', o.question_version_id);
      return { ...q, group_key: o.group_key, order_no: o.order_no, section_code: o.section_code };
    });
    const ts = row.testSetId ? (await this.dbs.db.select({ title: catalogTestSets.title, kind: catalogTestSets.kind }).from(catalogTestSets).where(eq(catalogTestSets.id, row.testSetId)).limit(1))[0] : undefined;
    return this.assemble(userId, attemptId, questions, { testSet: ts ? { title: ts.title, kind: ts.kind } : null, row });
  }

  /**
   * Attempt cho client. KHÔNG BAO GIỜ trả transcript (passage audio_script, chữ Part 1/2) – kể cả sau khi nộp; transcript chỉ có
   * trong GET /review và trong `feedback[...].transcript` của practice/drill sau khi câu (cả nhóm) đã trả lời (Sprint 4).
   */
  private async assemble(userId: string, attemptId: string, questions: LoadedQuestion[], opts: { testSet: TestSetInfo; row?: AttemptRow }): Promise<Attempt> {
    const row = opts.row ?? (await this.ownedAttempt(userId, attemptId));
    const draft = this.draftOf(row);
    // S9: bài chẩn đoán thích ứng chỉ lộ các câu ĐÃ phục vụ (câu kế tiếp lấy qua POST /me/diagnostic/{id}/next)
    const servedIds = row.mode === 'diagnostic' ? new Set((draft.adaptive?.served ?? []).map((x) => x.question_id)) : null;
    const visible = servedIds ? questions.filter((q) => servedIds.has(q.question_id)) : questions;
    const fmt = draft.ielts_format ?? null;
    const nowMs = Date.now();
    // C3: Exam Mode – audio part đã hết cửa sổ phát không còn URL (nghe một lần, ràng buộc phía server)
    const closed = fmt && row.mode === 'exam' ? this.closedListenAssets(fmt, draft, nowMs) : new Set<string>();
    // D8: đề HSKK – audio câu nghe chỉ cấp URL trong cửa sổ nghe của bước đang làm (bước chưa tới/đã qua → không có URL)
    const stepAudio = draft.toeic_sw && row.mode === 'exam' && row.status === 'in_progress' ? this.sw.withheldAudio(draft.toeic_sw, this.swFirstStart(draft, row, nowMs), nowMs) : new Set<string>();
    const withheld = row.status === 'in_progress' ? new Set([...closed, ...stepAudio]) : new Set<string>();
    const publicQs = this.numbered(row.programCode, visible, await this.catalog.toPublic(visible, { revealTranscript: false }), withheld, draft.toeic_sw?.kind === 'ielts_ws');
    const answers = await this.dbs.db.select().from(learnAttemptAnswers).where(and(eq(learnAttemptAnswers.attemptId, attemptId), gte(learnAttemptAnswers.createdAt, row.startedAt)));
    const draftAnswers: AttemptAnswerInput[] = answers.filter((a) => a.answer).map((a) => ({ question_id: a.questionId, answer: a.answer as AnswerInput, time_spent_ms: a.timeSpentMs ?? undefined, flagged: a.flagged }));
    const sectionCodes = [...new Set(draft.question_order.map((q) => q.section_code))];
    const sections = row.testSetId ? await this.catalog.testSetSections(row.testSetId) : [];
    const now = new Date(nowMs);
    const testSet = row.testSetId ? { id: row.testSetId, title: opts.testSet?.title ?? {}, kind: opts.testSet?.kind ?? 'mini' } : null;
    // C3: đồng hồ theo kỹ năng (Exam Mode đề IELTS full) – hạn từng kỹ năng + khoá kỹ năng đã hết giờ/đã chuyển qua
    const windows = fmt?.clocks ? skillWindows(fmt.plan, row.startedAt, draft.skill_started_at ?? {}) : [];
    const locked = row.status === 'in_progress' ? this.lockedAutoSkills(draft, windows, nowMs) : new Set<string>();
    return {
      id: row.id,
      program: row.programCode as ProgramCode,
      mode: row.mode,
      status: row.status,
      test_set: testSet,
      sections: sectionCodes.map((code) => {
        const s = sections.find((x) => x.code === code);
        const skill = skillOfSection(row.programCode, code) ?? s?.skill ?? undefined;
        const w = skill ? windows.find((x) => x.skill === skill) : undefined;
        return {
          section_code: code,
          duration_sec: s?.test_duration_sec ?? s?.duration_sec ?? null,
          elapsed_sec: draft.section_elapsed_sec[code] ?? 0,
          locked: !!skill && locked.has(skill),
          ...(skill ? { skill } : {}),
          ...(fmt ? { ends_at: w ? w.end.toISOString() : null } : {}),
        };
      }),
      questions: publicQs,
      draft_answers: draftAnswers,
      started_at: row.startedAt.toISOString(),
      expires_at: draft.expires_at,
      server_time: now.toISOString(),
      ui_state: draft.ui_state,
      audio_plays: draft.audio_plays,
      ...(fmt ? { exam_format: this.examFormatOf(fmt, draft, row.mode === 'exam', closed) } : {}),
      ...(draft.toeic_sw ? { sw_format: this.sw.publicFormat(draft.toeic_sw, this.swFirstStart(draft, row, nowMs), nowMs) } : {}),
      ...(FEEDBACK_MODES.has(row.mode) ? { feedback: await this.practiceFeedback(questions, answers) } : {}),
    };
  }

  // ------------------------------------------------------------------ C3: định dạng IELTS trên máy tính
  /**
   * Định dạng thi IELTS cho attempt từ đề (null với chương trình khác/attempt không theo đề): module Reading = catalog.test_sets.level
   * (academic | general_training, mặc định academic; đề không có Reading → null), thời gian đọc trước/xem lại từ rules section,
   * audio từng part Listening (passage audio_script của part, dự phòng audio của câu) và kế hoạch đồng hồ theo kỹ năng – đồng hồ chỉ
   * bật ở Exam Mode với đề `full` (mini/drill giữ một đồng hồ chung như trước).
   */
  private async ieltsFormatFor(program: string, testSetId: string, kind: string, level: string | null, mode: string, questions: LoadedQuestion[]): Promise<IeltsDraftFormat | null> {
    if (program !== 'ielts') return null;
    const rows = await this.catalog.testSetSections(testSetId);
    const present = new Set(questions.map((q) => q.section_code));
    // Đợt 2: Writing/Speaking không chạy đồng hồ kỹ năng – đề 4 kỹ năng làm W/S theo bước (ielts_ws)
    const sections: FormatSection[] = rows.filter((s) => present.has(s.code) && !isIeltsWsSection(s.code)).map((s) => ({ code: s.code, skill: skillOfSection(program, s.code) ?? s.skill, duration_sec: s.test_duration_sec ?? s.duration_sec, rules: s.rules }));
    const partAssets = new Map<string, string[]>();
    for (const q of questions) {
      const sec = sections.find((s) => s.code === q.section_code);
      if (sec?.skill !== 'listening') continue;
      const asset = (q.passage?.kind === 'audio_script' ? q.passage.media_asset_id : null) ?? ('media' in q.content ? (q.content.media?.audio_asset_id ?? null) : null);
      if (!asset) continue;
      const list = partAssets.get(q.section_code) ?? [];
      if (!list.includes(asset)) list.push(asset);
      partAssets.set(q.section_code, list);
    }
    const durations = await this.catalog.audioDurations([...partAssets.values()].flat());
    const listening_parts = sections
      .filter((s) => s.skill === 'listening')
      .map((s) => {
        const ids = partAssets.get(s.code) ?? [];
        const ms = ids.map((id) => durations.get(id) ?? null);
        return { section_code: s.code, media_asset_id: ids[0] ?? null, asset_ids: ids, duration_ms: ids.length && ms.every((x) => x !== null) ? ms.reduce<number>((t, x) => t + (x ?? 0), 0) : null };
      });
    const partMs = new Map(listening_parts.map((p) => [p.section_code, p.duration_ms]));
    const { preread_sec, review_sec } = listeningTimings(sections);
    const hasReading = sections.some((s) => s.skill === 'reading');
    const module: IeltsModule | null = hasReading ? (isIeltsModule(level) ? level : 'academic') : null;
    return { module, preread_sec, review_sec, clocks: mode === 'exam' && kind === 'full', plan: skillPlan(sections, partMs), listening_parts };
  }

  /**
   * Đợt 2 – hết giờ phần tự chấm có đồng hồ kỹ năng (Listening/Reading của đề IELTS 4 kỹ năng): mốc bắt đầu muộn nhất của phần
   * Writing/Speaking theo bước. null khi đề không có đồng hồ kỹ năng.
   */
  private autoEndMs(draft: AttemptDraftState, row: Pick<AttemptRow, 'startedAt'>): number | null {
    const fmt = draft.ielts_format;
    if (!fmt?.clocks || !fmt.plan.length) return null;
    return skillWindows(fmt.plan, row.startedAt, draft.skill_started_at ?? {}).at(-1)!.end.getTime();
  }

  /** Mốc bắt đầu bước đầu của sw_format khi chưa ghi nhận (S&W: đầu attempt; IELTS 4 kỹ năng: hết giờ Reading – chưa tới → null) */
  private swFirstStart(draft: AttemptDraftState, row: Pick<AttemptRow, 'startedAt'>, nowMs = Date.now()): Date | null {
    return draft.toeic_sw ? this.sw.firstStartOf(draft.toeic_sw, row.startedAt, this.autoEndMs(draft, row), nowMs) : null;
  }

  /**
   * Kỹ năng tự chấm đã khoá: hết giờ (+ ân hạn) hoặc đã sang kỹ năng sau (C3); Đợt 2 – người học đã sang phần Writing (bước đầu có
   * mốc ghi nhận) → mọi kỹ năng Listening/Reading khoá.
   */
  private lockedAutoSkills(draft: AttemptDraftState, windows: ReturnType<typeof skillWindows>, nowMs: number): Set<string> {
    const locked = lockedSkills(windows, nowMs, ATTEMPT_GRACE_SECONDS);
    const sw = draft.toeic_sw;
    if (sw?.after_skills && sw.started_at[sw.steps[0]!.key]) for (const w of windows) locked.add(w.skill);
    return locked;
  }

  /** Asset Listening đã hết cửa sổ phát: part bắt đầu ở lần `audio_started` đầu tiên của bất kỳ asset nào trong part */
  private closedListenAssets(fmt: IeltsDraftFormat, draft: AttemptDraftState, nowMs: number): Set<string> {
    const out = new Set<string>();
    for (const p of fmt.listening_parts) {
      const started = this.partStartedAt(p.asset_ids, draft);
      if (listenWindowClosed(started ?? undefined, p.duration_ms, nowMs, PART_AUDIO_FALLBACK_MS)) for (const id of p.asset_ids) out.add(id);
    }
    return out;
  }

  private partStartedAt(assetIds: readonly string[], draft: AttemptDraftState): string | null {
    const times = assetIds.map((id) => draft.listen_started_at?.[id]).filter((x): x is string => !!x).sort();
    return times[0] ?? null;
  }

  private examFormatOf(fmt: IeltsDraftFormat, draft: AttemptDraftState, exam: boolean, closed: ReadonlySet<string>): ExamFormat {
    return {
      kind: 'ielts_cbt',
      module: fmt.module,
      preread_sec: fmt.preread_sec,
      review_sec: fmt.review_sec,
      listening_parts: fmt.listening_parts.map((p) => ({
        section_code: p.section_code,
        media_asset_id: p.media_asset_id,
        duration_ms: p.duration_ms,
        started_at: this.partStartedAt(p.asset_ids, draft),
        played: exam && p.asset_ids.length > 0 && p.asset_ids.every((id) => closed.has(id)),
      })),
    };
  }

  /**
   * C3/S167: số câu hỏi liên tục trong đề (`number_start`/`mark_count` theo registry marking – TOEIC mỗi câu một số) và ẩn URL audio
   * đã hết cửa sổ "nghe một lần" (`withheld`). `publicQs` cùng thứ tự với `loaded` (toPublic giữ thứ tự).
   */
  private numbered(program: string, loaded: readonly LoadedQuestion[], publicQs: QuestionPublic[], withheld: ReadonlySet<string>, perSkill = false): QuestionPublic[] {
    const marking = programDef(program)?.marking ?? 'per_question';
    // Đợt 2 – đề IELTS 4 kỹ năng (`perSkill`): mỗi kỹ năng đánh số riêng từ 1 (Listening 1–40, Reading 1–40 – mỗi phần một màn làm
    // bài như đề thật). Đề khác giữ đánh số liên tục (C3: đề kết hợp L+R đánh 1–80 trên một màn).
    const marks: Array<ReturnType<typeof numberMarks>[number] | undefined> = new Array<undefined>(loaded.length);
    const groups = new Map<string, number[]>();
    loaded.forEach((q, i) => {
      const k = perSkill ? (skillOfSection(program, q.section_code) ?? q.skill_code) : '';
      const list = groups.get(k) ?? [];
      list.push(i);
      groups.set(k, list);
    });
    for (const idx of groups.values()) {
      const m = numberMarks(idx.map((i) => loaded[i]!.content), marking);
      idx.forEach((i, j) => (marks[i] = m[j]));
    }
    return publicQs.map((q, i) => {
      const n = marks[i];
      const hide = withheld.size > 0;
      return {
        ...q,
        ...(n ? { number_start: n.number_start, mark_count: n.mark_count } : {}),
        ...(hide ? { media: q.media.filter((m) => !withheld.has(m.id)) } : {}),
        ...(hide && q.passage?.media_asset_id && withheld.has(q.passage.media_asset_id) ? { passage: { ...q.passage, media_url: null, media_expires_at: null } } : {}),
      };
    });
  }

  /**
   * Practice/drill: đáp án + đúng/sai cho câu ĐÃ trả lời để hiện ngay (Sprint 3). Exam/timed/diagnostic không bao giờ có.
   * Giải thích tác giả (explanation seed) theo vi/en nếu có; giải thích AI ở Review (S5).
   */
  private async practiceFeedback(questions: LoadedQuestion[], answers: Array<typeof learnAttemptAnswers.$inferSelect>) {
    const byQ = new Map(questions.map((q) => [q.question_id, q]));
    const answered = new Set(answers.filter((a) => isAnswered(a.answer ?? null)).map((a) => a.questionId));
    // Transcript nhóm (Part 3/4) chỉ hiện khi mọi câu của nhóm trong attempt đã trả lời – tránh lộ đáp án câu chưa làm
    const groupDone = (q: LoadedQuestion) => !q.group_key || questions.every((x) => x.group_key !== q.group_key || answered.has(x.question_id));
    const transcripts = await this.catalog.transcripts(questions.filter((q) => answered.has(q.question_id) && groupDone(q)));
    const out: NonNullable<Attempt['feedback']> = {};
    for (const a of answers) {
      const q = byQ.get(a.questionId);
      const answer = (a.answer) ?? null;
      if (!q || !isAnswered(answer)) continue;
      const g = grade(q.content, answer);
      const expl = (q.content as { explanation?: Record<string, string> }).explanation ?? null;
      out[a.questionId] = { is_correct: g.is_correct, correct_answer: correctAnswerOf(q.content), explanation: expl, transcript: transcripts.get(q.question_id) ?? null, details: g.details ?? null };
    }
    return out;
  }

  // ------------------------------------------------------------------ lưu nháp
  private assertOpen(row: AttemptRow, draft: AttemptDraftState): void {
    if (row.status !== 'in_progress') throw new Conflict('Attempt is not in progress', { status: row.status });
    if (draft.expires_at && Date.now() > new Date(draft.expires_at).getTime() + ATTEMPT_GRACE_SECONDS * 1000) throw new Conflict('Attempt has expired', { expires_at: draft.expires_at });
  }

  /**
   * Lưu nháp lô ≤ 100 câu, idempotent (cùng nội dung ghi đè). Tối ưu cho tải cao (Sprint 3): khoá dòng attempt,
   * 1 truy vấn kiểu câu (cache trong tiến trình), 1 truy vấn câu đã có, cập nhật từng câu đổi + 1 lệnh insert gộp, đếm bằng COUNT.
   */
  async saveAnswers(userId: string, attemptId: string, input: AttemptAnswersPut): Promise<void> {
    await this.dbs.db.transaction(async (tx) => {
      const row = await this.ownedAttempt(userId, attemptId, tx, true);
      const draft = this.draftOf(row);
      this.assertOpen(row, draft);
      const order = new Map(draft.question_order.map((q) => [q.question_id, q]));
      for (const a of input.answers) if (!order.has(a.question_id)) throw new ValidationFailed({ issues: [{ path: 'answers', message: `question ${a.question_id} not in attempt` }] });
      const types = await this.catalog.questionTypesByVersion([...new Set(input.answers.map((a) => order.get(a.question_id)!.question_version_id))], tx);
      for (const a of input.answers) {
        const t = types.get(order.get(a.question_id)!.question_version_id);
        if (t && t !== a.answer.type) throw new ValidationFailed({ issues: [{ path: 'answers', message: `answer type ${a.answer.type} does not match question type ${t}` }] });
      }
      // C3: Exam Mode đề IELTS full – bỏ đáp án của kỹ năng đã khoá (hết giờ/đã chuyển kỹ năng); cả lô đều thuộc kỹ năng khoá → 409
      // `section_locked` (lô trộn từ hàng đợi offline vẫn lưu phần hợp lệ). Lần lưu đầu của kỹ năng sau = thời điểm bắt đầu kỹ năng đó.
      const fmt = draft.ielts_format;
      let skillStarted = draft.skill_started_at ?? {};
      let accepted = input.answers;
      if (fmt?.clocks && row.mode === 'exam') {
        const nowMs = Date.now();
        const skillOf = (code: string) => fmt.plan.find((p) => p.sections.includes(code))?.skill ?? null;
        const locked = this.lockedAutoSkills(draft, skillWindows(fmt.plan, row.startedAt, skillStarted), nowMs);
        accepted = input.answers.filter((a) => {
          const sk = skillOf(order.get(a.question_id)!.section_code);
          return !sk || !locked.has(sk);
        });
        if (accepted.length === 0 && input.answers.length > 0) {
          const section = order.get(input.answers[0]!.question_id)!.section_code;
          throw new Conflict('Section time is over', { reason: 'section_locked', section_code: section });
        }
        if (accepted.length < input.answers.length) this.logger.warn({ attempt_id: attemptId, dropped: input.answers.length - accepted.length }, 'answers for locked section dropped');
        const first = fmt.plan[0]?.skill;
        for (const a of accepted) {
          const sk = skillOf(order.get(a.question_id)!.section_code);
          if (sk && sk !== first && !skillStarted[sk]) skillStarted = { ...skillStarted, [sk]: new Date(nowMs).toISOString() };
        }
      }
      // C7: đề TOEIC Speaking/Writing – khoá theo bước (chỉ đi tiếp), ghi âm phải của chính người học
      let swStarted = draft.toeic_sw?.started_at;
      if (draft.toeic_sw && row.mode === 'exam') {
        const r = await this.sw.acceptAnswers(userId, draft.toeic_sw, this.swFirstStart({ ...draft, skill_started_at: skillStarted }, row), accepted);
        accepted = r.accepted;
        swStarted = r.started_at;
      }
      // Lô có thể chứa cùng một câu nhiều lần → giữ bản cuối
      const latest = new Map(accepted.map((a) => [a.question_id, a]));
      // S11: partition pruning (created_at ≥ started_at) cho mọi truy vấn attempt_answers của attempt
      const sinceStart = gte(learnAttemptAnswers.createdAt, row.startedAt);
      const existing = latest.size
        ? await tx
            .select({ id: learnAttemptAnswers.id, questionId: learnAttemptAnswers.questionId })
            .from(learnAttemptAnswers)
            .where(and(eq(learnAttemptAnswers.attemptId, attemptId), sinceStart, inArray(learnAttemptAnswers.questionId, [...latest.keys()])))
        : [];
      const existingByQ = new Map(existing.map((e) => [e.questionId, e]));
      const inserts: Array<typeof learnAttemptAnswers.$inferInsert> = [];
      const updates: Array<{ id: string; answer: unknown; timeSpentMs: number | null; flagged: boolean | null }> = [];
      for (const a of latest.values()) {
        const e = existingByQ.get(a.question_id);
        if (e) updates.push({ id: e.id, answer: a.answer, timeSpentMs: a.time_spent_ms ?? null, flagged: a.flagged ?? null });
        else inserts.push({ attemptId, questionId: a.question_id, questionVersionId: order.get(a.question_id)!.question_version_id, answer: a.answer, timeSpentMs: a.time_spent_ms ?? null, flagged: a.flagged ?? false });
      }
      // S11: một UPDATE … FROM (VALUES …) thay cho N lệnh UPDATE (N+1). Không so khớp created_at (Date JS mất micro giây so với
      // timestamptz) – pruning bằng created_at ≥ started_at, khoá theo id + attempt_id.
      if (updates.length) {
        const values = sql.join(
          updates.map((u) => sql`(${u.id}::uuid, ${JSON.stringify(u.answer)}::jsonb, ${u.timeSpentMs}::int, ${u.flagged}::boolean)`),
          sql`, `,
        );
        await tx.execute(sql`
          UPDATE learn.attempt_answers AS t
          SET answer = v.answer, time_spent_ms = coalesce(v.time_spent_ms, t.time_spent_ms), flagged = coalesce(v.flagged, t.flagged)
          FROM (VALUES ${values}) AS v(id, answer, time_spent_ms, flagged)
          WHERE t.id = v.id AND t.attempt_id = ${attemptId}::uuid AND t.created_at >= ${row.startedAt.toISOString()}::timestamptz`);
      }
      if (inserts.length) await tx.insert(learnAttemptAnswers).values(inserts);
      const [cnt] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(learnAttemptAnswers)
        .where(and(eq(learnAttemptAnswers.attemptId, attemptId), sinceStart, sql`${learnAttemptAnswers.answer} is not null`));
      const next: AttemptDraftState = {
        ...draft,
        section_elapsed_sec: { ...draft.section_elapsed_sec, ...(input.section_elapsed_sec ?? {}) },
        ui_state: { ...draft.ui_state, ...(input.ui_state ?? {}) },
        answered_count: cnt?.n ?? 0,
        last_saved_at: new Date().toISOString(),
        skill_started_at: skillStarted,
        ...(draft.toeic_sw ? { toeic_sw: { ...draft.toeic_sw, started_at: swStarted ?? draft.toeic_sw.started_at } } : {}),
      };
      await tx.update(learnAttempts).set({ draftState: next }).where(eq(learnAttempts.id, attemptId));
    });
  }

  /**
   * Sự kiện phiên (tối đa 500 gần nhất). Audio (Sprint 4): `audio_started`/`audio_played` có `meta.question_id` thuộc attempt
   * và attempt đang làm → tăng `draft_state.audio_plays[question_id]` (thống kê cho Review/analytics, server không chặn phát).
   */
  async addEvent(userId: string, attemptId: string, ev: AttemptEvent): Promise<void> {
    await this.dbs.db.transaction(async (tx) => {
      const row = await this.ownedAttempt(userId, attemptId, tx, true);
      const draft = this.draftOf(row);
      const events = [...draft.events, { ...ev, at: ev.at ?? new Date().toISOString() }].slice(-500);
      const audioPlays = { ...draft.audio_plays };
      const qid = typeof ev.meta?.question_id === 'string' ? ev.meta.question_id : null;
      if (AUDIO_PLAY_EVENT_TYPES.has(ev.type) && row.status === 'in_progress' && qid && draft.question_order.some((o) => o.question_id === qid)) audioPlays[qid] = (audioPlays[qid] ?? 0) + 1;
      const at = new Date().toISOString();
      const fmt = draft.ielts_format;
      // C3: lần phát đầu tiên của audio part Listening (theo asset_id, hoặc question_id → audio part của câu) – mở cửa sổ "nghe một lần".
      // Giờ server (không tin `at` của client); đã ghi thì giữ nguyên.
      let listenStarted = draft.listen_started_at ?? {};
      if (fmt && row.status === 'in_progress' && AUDIO_PLAY_EVENT_TYPES.has(ev.type)) {
        const assetId = typeof ev.meta?.asset_id === 'string' ? ev.meta.asset_id : null;
        const section = qid ? draft.question_order.find((o) => o.question_id === qid)?.section_code : undefined;
        const part = fmt.listening_parts.find((p) => (assetId && p.asset_ids.includes(assetId)) || (!assetId && section && p.section_code === section));
        const target = part ? (assetId && part.asset_ids.includes(assetId) ? assetId : part.asset_ids[0]) : undefined;
        if (target && !listenStarted[target]) listenStarted = { ...listenStarted, [target]: at };
      }
      // C3: chuyển sang kỹ năng sau (sự kiện part_switch, meta.section_code) = bắt đầu kỹ năng đó → kỹ năng trước khoá
      let skillStarted = draft.skill_started_at ?? {};
      const switchTo = ev.type === 'part_switch' && typeof ev.meta?.section_code === 'string' ? ev.meta.section_code : null;
      if (fmt?.clocks && row.status === 'in_progress' && switchTo) {
        const sk = fmt.plan.find((p) => p.sections.includes(switchTo))?.skill;
        if (sk && sk !== fmt.plan[0]?.skill && !skillStarted[sk]) skillStarted = { ...skillStarted, [sk]: at };
      }
      // C7: step_start (meta.step) = bắt đầu bước kế tiếp của đề TOEIC Speaking/Writing (giờ server) → bước trước khoá
      let toeicSw = draft.toeic_sw ?? null;
      const stepKey = ev.type === 'step_start' && typeof ev.meta?.step === 'string' ? ev.meta.step : null;
      if (toeicSw && row.status === 'in_progress' && stepKey) toeicSw = { ...toeicSw, started_at: this.sw.startStep(toeicSw, this.swFirstStart({ ...draft, skill_started_at: skillStarted }, row), stepKey, at) };
      await tx
        .update(learnAttempts)
        .set({ draftState: { ...draft, events, audio_plays: audioPlays, listen_started_at: listenStarted, skill_started_at: skillStarted, toeic_sw: toeicSw }, tabLeaveCount: ev.type === 'tab_leave' || ev.type === 'focus_lost' ? sql`${learnAttempts.tabLeaveCount} + 1` : undefined })
        .where(eq(learnAttempts.id, attemptId));
    });
  }

  /**
   * GET /attempts/{id}/media (Sprint 4): URL ký mới cho mọi media của attempt (câu, lựa chọn, passage) – đề L&R 120′ dài hơn
   * TTL 10′ của URL ký. Chỉ chủ attempt; người khác → 404 (không lộ sự tồn tại). Mọi trạng thái (Review cần nghe lại).
   */
  async media(userId: string, attemptId: string): Promise<AttemptMediaList> {
    const [row] = await this.dbs.db.select({ userId: learnAttempts.userId, draftState: learnAttempts.draftState, mode: learnAttempts.mode, status: learnAttempts.status, startedAt: learnAttempts.startedAt }).from(learnAttempts).where(eq(learnAttempts.id, attemptId)).limit(1);
    if (!row || row.userId !== userId) throw new NotFound('attempt', attemptId);
    const draft = attemptDraftStateSchema.parse(row.draftState ?? {});
    // C3: Exam Mode đang làm – không cấp lại URL audio part Listening đã hết cửa sổ phát (nghe một lần)
    const closed = draft.ielts_format && row.mode === 'exam' && row.status === 'in_progress' ? this.closedListenAssets(draft.ielts_format, draft, Date.now()) : new Set<string>();
    // D8: đề HSKK – chỉ audio của bước đang trong cửa sổ nghe
    if (draft.toeic_sw && row.mode === 'exam' && row.status === 'in_progress') for (const id of this.sw.withheldAudio(draft.toeic_sw, this.swFirstStart(draft, row))) closed.add(id);
    const assetIds = (await this.catalog.assetIdsForVersions([...new Set(draft.question_order.map((q) => q.question_version_id))])).filter((id) => !closed.has(id));
    const urls = await this.catalog.mediaUrls(assetIds);
    return { data: [...urls.values()].filter((u) => u.url).map((u) => ({ id: u.id, kind: u.kind, url: u.url, expires_at: u.expires_at })) };
  }

  /**
   * Ngân sách timed_drill (v1.1 – S5): thời gian trả lời theo Part/per_question_sec + audio Listening của câu + pause_ms
   * + audio nhóm (passage Part 3/4) một lần mỗi nhóm – thời lượng từ catalog.media_assets.duration_ms.
   */
  private async timedDrillBudget(questions: LoadedQuestion[], perQuestionSec?: number): Promise<number> {
    const audioOf = (q: LoadedQuestion) => ('media' in q.content ? q.content.media?.audio_asset_id : undefined) ?? null;
    const durations = await this.catalog.audioDurations([...questions.map(audioOf), ...questions.map((q) => q.passage?.media_asset_id ?? null)].filter((x): x is string => !!x));
    return timedDrillBudgetSeconds(
      questions.map((q) => {
        const audio = audioOf(q);
        const group = q.passage?.media_asset_id ?? null;
        return {
          section_code: q.section_code,
          group_key: q.group_key ?? q.passage?.id ?? null,
          has_audio: !!audio,
          audio_ms: audio ? (durations.get(audio) ?? null) : null,
          has_group_audio: !!group,
          group_audio_ms: group ? (durations.get(group) ?? null) : null,
          pause_ms: 'media' in q.content ? (q.content.media?.pause_ms ?? null) : null,
        };
      }),
      perQuestionSec,
    );
  }

  // ------------------------------------------------------------------ nộp & chấm
  async submit(userId: string, attemptId: string, opts: { auto?: boolean } = {}): Promise<AttemptResult> {
    const first = this.draftOf(await this.ownedAttempt(userId, attemptId)).toeic_sw;
    // Đợt 2: đề IELTS 4 kỹ năng – L/R chấm ngay, Writing/Speaking chấm bất đồng bộ từng Task/Part
    if (first?.kind === 'ielts_ws') return this.submitIeltsFull(userId, attemptId, opts);
    // C7: đề TOEIC Speaking/Writing – chấm bất đồng bộ từng câu (module grading)
    if (first) return this.submitSw(userId, attemptId, opts);
    const result = await this.dbs.db.transaction(async (tx) => {
      const row = await this.ownedAttempt(userId, attemptId, tx, true);
      if (row.status === 'graded' || row.status === 'submitted') return this.resultFromRow(row, tx);
      if (row.status !== 'in_progress') throw new Conflict('Attempt cannot be submitted', { status: row.status });
      const draft0 = this.draftOf(row);
      // S9: bài chẩn đoán thích ứng – chỉ chấm các câu ĐÃ phục vụ (câu dự trữ của ngân hàng không tính là bỏ trống/sai)
      const served = row.mode === 'diagnostic' && draft0.adaptive?.served?.length ? new Set(draft0.adaptive.served.map((x) => x.question_id)) : null;
      const draft: AttemptDraftState = served ? { ...draft0, question_order: draft0.question_order.filter((o) => served.has(o.question_id)) } : draft0;
      const { breakdown, rawScore, maxScore, scaledValue, correctCount, unanswered, statUpdates, wrongIds } = await this.autoGrade(tx, row, draft, { auto: !!opts.auto });
      const timeSpent = Math.max(0, Math.round((Date.now() - row.startedAt.getTime()) / 1000));
      // Bảng XP: packages/config/xp.ts (S9) – chẩn đoán nhận thưởng hoàn thành chẩn đoán thay cho thưởng bài thường
      const xp = row.mode === 'diagnostic' ? XP_RULES.diagnostic_completed + correctCount * XP_RULES.question_correct : attemptXp({ mode: row.mode, questionCount: draft.question_order.length, correct: correctCount });
      breakdown.xp_earned = xp;

      await tx
        .update(learnAttempts)
        .set({ status: 'graded', submittedAt: new Date(), timeSpentSec: timeSpent, rawScore: String(Math.round(rawScore * 100) / 100), scaledScore: scaledValue !== null ? String(scaledValue) : null, scoreBreakdown: breakdown, draftState: { ...draft, last_saved_at: new Date().toISOString() } })
        .where(eq(learnAttempts.id, attemptId));
      const testSetKind = await this.testSetKindOf(tx, row.testSetId);
      // v1.1 – S9: plan_task_id / section_id / test_set_kind / answered cho learning (task tự done, huy hiệu)
      const payload = { attempt_id: attemptId, user_id: userId, program: row.programCode, mode: row.mode, test_set_id: row.testSetId, section_id: row.sectionId, test_set_kind: testSetKind, plan_task_id: row.planTaskId, answered: draft.question_order.length - unanswered, raw_score: rawScore, max_score: maxScore, scaled_score: scaledValue, correct: correctCount, total: draft.question_order.length, xp_earned: xp, auto_submitted: !!opts.auto, time_spent_sec: timeSpent, wrong_question_ids: wrongIds };
      await this.outbox.write(tx, { aggregateType: 'attempt', aggregateId: attemptId, eventType: DOMAIN_EVENTS.ATTEMPT_GRADED, payload });
      const previous = await this.previousScaled(tx, userId, row.programCode, attemptId, row.testSetId, scaledValue);
      // Thống kê cộng đồng (exposure/correct/avg_time_ms) cập nhật trong CÙNG transaction với kết quả (A39) – câu lệnh cuối,
      // khoá hàng catalog.questions ngắn nhất khi nhiều người nộp cùng đề
      await this.catalog.bumpQuestionStats(tx, statUpdates);
      return { payload, breakdown, rawScore, scaled: scaledValue, previous, xp, fresh: true as const };
    });

    if ('fresh' in result && result.fresh) {
      await this.redis.safe(async (r) => {
        const lock = await r.get(EXAM_LOCK_KEY(userId));
        if (lock === attemptId) await r.del(EXAM_LOCK_KEY(userId));
        return null;
      });
      this.outbox.emitLocal(DOMAIN_EVENTS.ATTEMPT_GRADED, result.payload);
      return this.toResult(attemptId, result.breakdown, result.rawScore, result.scaled, result.previous, result.xp);
    }
    return result as AttemptResult;
  }

  private async testSetLevelOf(tx: DbOrTx, testSetId: string | null): Promise<string | null> {
    if (!testSetId) return null;
    return (await tx.select({ level: catalogTestSets.level }).from(catalogTestSets).where(eq(catalogTestSets.id, testSetId)).limit(1))[0]?.level ?? null;
  }

  private async testSetKindOf(tx: DbOrTx, testSetId: string | null): Promise<string | null> {
    if (!testSetId) return null;
    return (await tx.select({ kind: catalogTestSets.kind }).from(catalogTestSets).where(eq(catalogTestSets.id, testSetId)).limit(1))[0]?.kind ?? null;
  }

  /**
   * Chấm tự động các câu của `draft.question_order` trong transaction nộp: ghi kết quả từng câu (attempt_answers), quy đổi điểm theo
   * chương trình, chẩn đoán theo quy tắc → score_breakdown (chưa có XP). Đợt 2: đề IELTS 4 kỹ năng gọi với phần Listening/Reading.
   */
  private async autoGrade(tx: DbOrTx, row: AttemptRow, draft: AttemptDraftState, opts: { auto: boolean }) {
    const attemptId = row.id;
      const versions = await this.catalog.loadByVersionIds(draft.question_order.map((q) => q.question_version_id), tx);
      // S11: partition pruning (created_at ≥ started_at)
      const answers = await tx.select().from(learnAttemptAnswers).where(and(eq(learnAttemptAnswers.attemptId, attemptId), gte(learnAttemptAnswers.createdAt, row.startedAt)));
      const answerByQ = new Map(answers.map((a) => [a.questionId, a]));

      const bySection: ScoreBreakdown['by_section'] = {};
      const byType: ScoreBreakdown['by_question_type'] = {};
      const bySub: ScoreBreakdown['by_subskill'] = {};
      const byTopic: ScoreBreakdown['by_topic'] = {};
      let rawScore = 0;
      let maxScore = 0;
      let unanswered = 0;
      let correctCount = 0;
      const statUpdates: Array<{ question_id: string; correct: boolean; time_ms: number | null }> = [];
      const diagInput: DiagnosisQuestion[] = [];
      const sectionTimes: Record<string, number[]> = {};
      const sectionCommunity: Record<string, number[]> = {};
      const skills: Record<string, { correct: number; total: number; marks: number; max_marks: number; times: number[]; community: number[]; by_subskill: Record<string, { correct: number; total: number }>; by_topic: Record<string, { correct: number; total: number }> }> = {};
      // C1: điểm thô theo registry chương trình (TOEIC: mỗi câu 1; IELTS: theo mục đánh số – markCount) + kỹ năng của phần thi
      const program = programDef(row.programCode);
      const marking = program?.marking ?? 'per_question';
      const sectionSkill = new Map<string, string>();
      const gradedRows: Array<{ id: string; is_correct: boolean | null; score: string }> = [];
      const missingRows: Array<typeof learnAttemptAnswers.$inferInsert> = [];

      const bump = (m: Record<string, { correct: number; total: number }>, k: string, ok: boolean | null) => {
        m[k] = m[k] ?? { correct: 0, total: 0 };
        m[k].total++;
        if (ok) m[k].correct++;
      };
      for (const o of draft.question_order) {
        const q = versions.get(o.question_version_id);
        if (!q) continue;
        const a = answerByQ.get(o.question_id);
        const answer = (a?.answer as AnswerInput | null) ?? null;
        if (!isAnswered(answer)) unanswered++;
        const g = grade(q.content, answer);
        const points = q.points || 1;
        const earned = (g.score ?? 0) * points;
        const mk = marksOf(q.content, g, marking);
        // C3: chương trình đếm theo mục (IELTS) – điểm thô = số câu hỏi đúng /40 (markCount), không theo points của câu catalog
        rawScore += marking === 'per_item' ? mk.earned : earned;
        maxScore += marking === 'per_item' ? mk.max : points;
        if (g.is_correct) correctCount++;
        if (a) gradedRows.push({ id: a.id, is_correct: g.is_correct, score: String(Math.round(earned * 100) / 100) });
        else missingRows.push({ attemptId, questionId: o.question_id, questionVersionId: o.question_version_id, answer: null, isCorrect: g.is_correct, score: '0', flagged: false });
        const sec = (bySection[o.section_code] ??= { correct: 0, total: 0, avg_time_ms: null, score: null, community_avg_time_ms: null, marks: 0, max_marks: 0 });
        sec.total++;
        if (g.is_correct) sec.correct++;
        sec.marks = (sec.marks ?? 0) + mk.earned;
        sec.max_marks = (sec.max_marks ?? 0) + mk.max;
        const time = a?.timeSpentMs ?? null;
        if (time !== null) (sectionTimes[o.section_code] ??= []).push(time);
        if (q.avg_time_ms !== null) (sectionCommunity[o.section_code] ??= []).push(q.avg_time_ms);
        bump(byType, q.question_type, g.is_correct);
        const bt = byType[q.question_type]!;
        bt.marks = (bt.marks ?? 0) + mk.earned;
        bt.max_marks = (bt.max_marks ?? 0) + mk.max;
        for (const sub of q.subskill_codes) bump(bySub, sub, g.is_correct);
        if (q.topic_code) bump(byTopic, q.topic_code, g.is_correct);
        // Theo kỹ năng: registry chương trình (TOEIC Part → listening/reading), mã lạ → skill của catalog.sections
        const skillCode = skillOfSection(row.programCode, o.section_code) ?? q.skill_code;
        sectionSkill.set(o.section_code, skillCode);
        const sk = (skills[skillCode] ??= { correct: 0, total: 0, marks: 0, max_marks: 0, times: [], community: [], by_subskill: {}, by_topic: {} });
        sk.total++;
        if (g.is_correct) sk.correct++;
        sk.marks += mk.earned;
        sk.max_marks += mk.max;
        if (time !== null) sk.times.push(time);
        if (q.avg_time_ms !== null) sk.community.push(q.avg_time_ms);
        for (const sub of q.subskill_codes) bump(sk.by_subskill, sub, g.is_correct);
        if (q.topic_code) bump(sk.by_topic, q.topic_code, g.is_correct);
        if (g.is_correct !== null) statUpdates.push({ question_id: q.question_id, correct: g.is_correct, time_ms: time });
        diagInput.push({ question_id: o.question_id, section_code: o.section_code, subskill_codes: q.subskill_codes, topic_code: q.topic_code ?? null, answered: isAnswered(answer), is_correct: g.is_correct, time_ms: time });
      }
      const mean = (xs: number[] | undefined) => (xs && xs.length ? Math.round(xs.reduce((x, y) => x + y, 0) / xs.length) : null);
      for (const [code, sec] of Object.entries(bySection)) {
        sec.avg_time_ms = mean(sectionTimes[code]);
        sec.community_avg_time_ms = mean(sectionCommunity[code]);
      }

      // Ghi kết quả từng câu: một UPDATE ... FROM (VALUES) + một INSERT gộp (đề 200 câu: 2 câu lệnh thay vì 200)
      if (gradedRows.length) {
        const values = sql.join(
          gradedRows.map((r) => sql`(${r.id}::uuid, ${r.is_correct}::boolean, ${r.score}::numeric)`),
          sql`, `,
        );
        await tx.execute(sql`update learn.attempt_answers aa set is_correct = v.is_correct, score = v.score from (values ${values}) as v(id, is_correct, score) where aa.attempt_id = ${attemptId}::uuid and aa.id = v.id and aa.created_at >= ${row.startedAt.toISOString()}::timestamptz`);
      }
      if (missingRows.length) await tx.insert(learnAttemptAnswers).values(missingRows);

      // Đợt 4: JLPT/HSK quy đổi theo cấp của đề (catalog.test_sets.level – 'N3', '3'…)
      const level = program?.scale.kind === 'points' ? await this.testSetLevelOf(tx, row.testSetId) : null;
      const scaled = this.scale(row.programCode, bySection, (code) => sectionSkill.get(code) ?? null, draft.ielts_format?.module ?? null, level);
      const bySkill: Record<string, SkillBreakdown> = {};
      for (const [code, sk] of Object.entries(skills)) {
        bySkill[code] = {
          correct: sk.correct,
          total: sk.total,
          marks: sk.marks,
          max_marks: sk.max_marks,
          scaled: scaled.skills[code]?.scaled ?? null,
          range: scaled.skills[code]?.range ?? null,
          avg_time_ms: mean(sk.times),
          community_avg_time_ms: mean(sk.community),
          by_subskill: sk.by_subskill,
          by_topic: sk.by_topic,
        };
      }
      const diagnosis = diagnoseAttempt(diagInput, { autoSubmitted: opts.auto });
      const breakdown: ScoreBreakdown = { by_section: bySection, by_question_type: byType, by_subskill: bySub, by_topic: byTopic, unanswered, scale: scaled.scale, timeout_wrong: diagnosis.timeout_wrong, diagnosis: diagnosis as unknown as Record<string, unknown>, auto_submitted: opts.auto, by_skill: bySkill, scaled: scaled.scaled };
    const answerById = new Map(answers.map((a) => [a.id, a.questionId]));
    // Câu sai (đã trả lời sai + bỏ trống) – trước Sprint 4 luôn rỗng vì đọc is_correct trước khi chấm (SPEC-ISSUES S36)
    const wrongIds = [...gradedRows.filter((r) => r.is_correct === false).map((r) => answerById.get(r.id)!), ...missingRows.filter((r) => r.isCorrect === false).map((r) => r.questionId)];
    return { breakdown, rawScore, maxScore, scaledValue: scaled.value, correctCount, unanswered, statUpdates, wrongIds };
  }

  /**
   * Đợt 2: nộp đề IELTS 4 kỹ năng – trong một transaction: chấm L/R như đề thường, mỗi Task/Part Writing/Speaking thành bài chấm AI
   * (IeltsFullService), attempt `submitted`; gỡ khoá Exam Mode, xếp job, hợp nhất ngay nếu không còn bài chờ chấm.
   */
  private async submitIeltsFull(userId: string, attemptId: string, opts: { auto?: boolean }): Promise<AttemptResult> {
    const out = await this.dbs.db.transaction(async (tx) => {
      const row = await this.ownedAttempt(userId, attemptId, tx, true);
      if (row.status === 'graded' || row.status === 'submitted') return null;
      if (row.status !== 'in_progress') throw new Conflict('Attempt cannot be submitted', { status: row.status });
      const draft = this.draftOf(row);
      const wsIds = IeltsFullService.wsQuestionIds(draft.toeic_sw!);
      const autoDraft: AttemptDraftState = { ...draft, question_order: draft.question_order.filter((o) => !wsIds.has(o.question_id)) };
      const g = await this.autoGrade(tx, row, autoDraft, { auto: !!opts.auto });
      const timeSpent = Math.max(0, Math.round((Date.now() - row.startedAt.getTime()) / 1000));
      const summary = { correct: g.correctCount, total: autoDraft.question_order.length, answered: autoDraft.question_order.length - g.unanswered, raw_score: Math.round(g.rawScore * 100) / 100, max_score: g.maxScore, wrong_question_ids: g.wrongIds, test_set_kind: await this.testSetKindOf(tx, row.testSetId) };
      const r = await this.ieltsFull.submit(tx, row, draft, { breakdown: g.breakdown, summary }, await this.sw.answersOf(tx, row), { auto: !!opts.auto, timeSpentSec: timeSpent });
      await this.catalog.bumpQuestionStats(tx, g.statUpdates);
      return r;
    });
    if (out) {
      await this.redis.safe(async (r) => {
        const lock = await r.get(EXAM_LOCK_KEY(userId));
        if (lock === attemptId) await r.del(EXAM_LOCK_KEY(userId));
        return null;
      });
      await out.dispatch();
      await this.ieltsFull.finalize(attemptId);
    }
    const row = await this.ownedAttempt(userId, attemptId);
    const res = await this.ieltsFull.resultOf(row);
    if (!res) throw new Conflict('Attempt is not graded yet', { status: row.status });
    return res;
  }

  /**
   * C7: nộp đề TOEIC Speaking/Writing – tạo bài chấm từng câu trong transaction nộp, attempt `submitted`, gỡ khoá Exam Mode, xếp job;
   * hợp nhất ngay nếu không còn câu chờ chấm (job inline đã xong / mọi câu bỏ trống). Kết quả: `toeic_sw.status = grading | graded`.
   */
  private async submitSw(userId: string, attemptId: string, opts: { auto?: boolean }): Promise<AttemptResult> {
    const out = await this.dbs.db.transaction(async (tx) => {
      const row = await this.ownedAttempt(userId, attemptId, tx, true);
      if (row.status === 'graded' || row.status === 'submitted') return null;
      if (row.status !== 'in_progress') throw new Conflict('Attempt cannot be submitted', { status: row.status });
      return this.sw.submit(tx, row, this.draftOf(row), await this.sw.answersOf(tx, row), { auto: !!opts.auto });
    });
    if (out) {
      await this.redis.safe(async (r) => {
        const lock = await r.get(EXAM_LOCK_KEY(userId));
        if (lock === attemptId) await r.del(EXAM_LOCK_KEY(userId));
        return null;
      });
      await out.dispatch();
      await this.sw.finalize(attemptId);
    }
    const row = await this.ownedAttempt(userId, attemptId);
    const res = await this.sw.resultOf(row);
    if (!res) throw new Conflict('Attempt is not graded yet', { status: row.status });
    return res;
  }

  private toResult(attemptId: string, b: ScoreBreakdown, rawScore: number, scaledScore: number | null, previous: AttemptResult['compared_to_previous'], xp: number): AttemptResult {
    return {
      attempt_id: attemptId,
      raw_score: rawScore,
      scaled_score: scaledScore,
      scale: b.scale,
      by_section: b.by_section,
      by_question_type: b.by_question_type,
      by_subskill: b.by_subskill,
      compared_to_previous: previous,
      diagnosis: b.diagnosis ?? null,
      xp_earned: xp,
      scaled: b.scaled ?? null,
      by_topic: b.by_topic ?? {},
      ...(b.by_skill ? { by_skill: b.by_skill } : {}),
    };
  }

  private async previousScaled(tx: DbOrTx, userId: string, program: string, attemptId: string, testSetId: string | null, currentScaled: number | null) {
    const [prev] = await tx
      .select({ id: learnAttempts.id, scaled: learnAttempts.scaledScore })
      .from(learnAttempts)
      .where(and(eq(learnAttempts.userId, userId), eq(learnAttempts.programCode, program), eq(learnAttempts.status, 'graded'), sql`${learnAttempts.id} <> ${attemptId}`, testSetId ? eq(learnAttempts.testSetId, testSetId) : sql`true`))
      .orderBy(desc(learnAttempts.submittedAt))
      .limit(1);
    if (!prev) return null;
    const prevScaled = prev.scaled !== null ? Number(prev.scaled) : null;
    return { previous_attempt_id: prev.id, scaled_delta: prevScaled !== null && currentScaled !== null ? Math.round((currentScaled - prevScaled) * 100) / 100 : null };
  }

  /**
   * Quy đổi điểm theo chương trình (C1 – @allingo/scoring `scoreByProgram`, thang theo registry): TOEIC Part 1–4 → Listening, Part
   * 5–7 → Reading, bảng ước tính Allingo (không phải bảng ETS), tổng 10–990 khi đủ hai kỹ năng, khoảng ±25; IELTS band theo số câu
   * đúng tính theo mục (sẵn cho C3); JLPT/HSK (Đợt 4) theo cấp của đề – điểm từng phần, tổng + đỗ/trượt ước tính khi đủ phần. Gán
   * `score` cho từng phần thi.
   */
  private scale(program: string, bySection: ScoreBreakdown['by_section'], skillOf: (sectionCode: string) => string | null, module: IeltsModule | null = null, level: string | null = null): { value: number | null; scale: Record<string, unknown>; scaled: ToeicScaled | null; skills: Record<string, { scaled: number | null; range: ToeicScaled['range'] }> } {
    const def = programDef(program);
    const marks = Object.fromEntries(Object.entries(bySection).map(([code, s]) => [code, { marks: s.marks ?? s.correct, max_marks: s.max_marks ?? s.total }]));
    // C3: IELTS Reading tra bảng Academic hoặc General Training theo module của đề
    const r = scoreByProgram({ program, kind: def?.scale.kind ?? 'points', bySection: marks, skillOf: (code) => skillOfSection(program, code) ?? skillOf(code), module, level });
    for (const [code, s] of Object.entries(bySection)) s.score = r.sections[code] ?? null;
    const t = r.toeic;
    const scaled: ToeicScaled | null = t ? { listening: t.listening, reading: t.reading, total: t.total, range: t.range, ranges: t.ranges, estimated: true } : null;
    return { value: r.value, scale: r.scale, scaled, skills: r.skills };
  }

  private async resultFromRow(row: AttemptRow, tx: DbOrTx): Promise<AttemptResult> {
    const b: ScoreBreakdown = (row.scoreBreakdown) ?? { by_section: {}, by_question_type: {}, by_subskill: {}, by_topic: {}, unanswered: 0, scale: {}, timeout_wrong: 0 };
    const scaledScore = row.scaledScore !== null ? Number(row.scaledScore) : null;
    const previous = await this.previousScaled(tx, row.userId, row.programCode, row.id, row.testSetId, scaledScore);
    // XP lưu trong score_breakdown lúc nộp (Sprint 4); attempt chấm trước đó không có → 0
    return this.toResult(row.id, b, Number(row.rawScore ?? 0), scaledScore, previous, b.xp_earned ?? 0);
  }

  /** Đợt 1 (S190): chấm lại câu lỗi kỹ thuật của đề TOEIC Speaking/Writing */
  async regrade(userId: string, attemptId: string) {
    const [row] = await this.dbs.db.select({ userId: learnAttempts.userId, b: learnAttempts.scoreBreakdown }).from(learnAttempts).where(eq(learnAttempts.id, attemptId)).limit(1);
    // Đợt 2: Task/Part Writing/Speaking của đề IELTS 4 kỹ năng
    if (row && row.userId === userId && row.b?.ielts_ws) return this.ieltsFull.regrade(userId, attemptId);
    return this.sw.regrade(userId, attemptId);
  }

  /**
   * Đợt 3 (B2B – báo cáo lớp, public API cho module b2b): tiến độ của nhiều người học – số lượt đã chấm, phút học, lần hoạt động cuối
   * trong [from, to), điểm quy đổi gần nhất của đề exam/diagnostic tính tới `to` (chương trình null = mọi chương trình).
   */
  async progressSummary(userIds: string[], program: string | null, from: Date, to: Date): Promise<Map<string, { attempts: number; study_minutes: number; last_active_at: string | null; latest_scaled: number | null }>> {
    const out = new Map<string, { attempts: number; study_minutes: number; last_active_at: string | null; latest_scaled: number | null }>();
    if (!userIds.length) return out;
    const prog = program ? eq(learnAttempts.programCode, program) : sql`true`;
    const activity = await this.dbs.db
      .select({ userId: learnAttempts.userId, n: sql<number>`count(*)::int`, sec: sql<number>`coalesce(sum(${learnAttempts.timeSpentSec}), 0)::int`, last: sql<Date | null>`max(${learnAttempts.submittedAt})` })
      .from(learnAttempts)
      .where(and(inArray(learnAttempts.userId, userIds), eq(learnAttempts.status, 'graded'), prog, gte(learnAttempts.submittedAt, from), lt(learnAttempts.submittedAt, to)))
      .groupBy(learnAttempts.userId);
    const latest = await this.dbs.db
      .selectDistinctOn([learnAttempts.userId], { userId: learnAttempts.userId, scaled: learnAttempts.scaledScore })
      .from(learnAttempts)
      .where(and(inArray(learnAttempts.userId, userIds), eq(learnAttempts.status, 'graded'), prog, inArray(learnAttempts.mode, ['exam', 'diagnostic']), isNotNull(learnAttempts.scaledScore), lt(learnAttempts.submittedAt, to)))
      .orderBy(learnAttempts.userId, desc(learnAttempts.submittedAt));
    const scaled = new Map(latest.map((r) => [r.userId, r.scaled === null ? null : Number(r.scaled)]));
    for (const id of userIds) {
      const a = activity.find((x) => x.userId === id);
      out.set(id, { attempts: a?.n ?? 0, study_minutes: Math.round((a?.sec ?? 0) / 60), last_active_at: a?.last ? new Date(a.last).toISOString() : null, latest_scaled: scaled.get(id) ?? null });
    }
    return out;
  }

  async result(userId: string, attemptId: string): Promise<AttemptResult> {
    const row = await this.ownedAttempt(userId, attemptId);
    // C7: đề TOEIC Speaking/Writing – đang chấm (`submitted`) vẫn trả 200 với tiến độ từng câu
    if (row.status === 'submitted' || row.status === 'graded') {
      // Đợt 2: đề IELTS 4 kỹ năng – đang chấm W/S vẫn trả band L/R + tiến độ Task/Part
      const ws = await this.ieltsFull.resultOf(row);
      if (ws) return ws;
      const sw = await this.sw.resultOf(row);
      if (sw) return sw;
    }
    if (row.status !== 'graded') throw new Conflict('Attempt is not graded yet', { status: row.status });
    return this.resultFromRow(row, this.dbs.db);
  }

  // ------------------------------------------------------------------ review
  async review(userId: string, attemptId: string, filter: { only_wrong?: boolean; flagged?: boolean; section?: string } = {}): Promise<AttemptReview> {
    const onlyWrong = filter.only_wrong === true;
    const row = await this.ownedAttempt(userId, attemptId);
    const draft0 = this.draftOf(row);
    // Đợt 2: đề IELTS 4 kỹ năng – xem lại Listening/Reading ngay khi nộp (Writing/Speaking có trang bài chấm riêng – GET /submissions/{id})
    const ws = draft0.toeic_sw?.kind === 'ielts_ws' ? IeltsFullService.wsQuestionIds(draft0.toeic_sw) : null;
    if (row.status !== 'graded' && !(ws && row.status === 'submitted')) throw new Conflict('Attempt is not graded yet', { status: row.status });
    const draft: AttemptDraftState = ws ? { ...draft0, question_order: draft0.question_order.filter((o) => !ws.has(o.question_id)) } : draft0;
    const versions = await this.catalog.loadByVersionIds(draft.question_order.map((q) => q.question_version_id));
    // S11: partition pruning – câu trả lời luôn tạo sau started_at của attempt (created_at = now() khi ghi)
    const answers = await this.dbs.db.select().from(learnAttemptAnswers).where(and(eq(learnAttemptAnswers.attemptId, attemptId), gte(learnAttemptAnswers.createdAt, row.startedAt)));
    const answerByQ = new Map(answers.map((a) => [a.questionId, a]));
    const user = await this.users.findById(userId);
    const locale = user?.explainLocale ?? 'vi';
    const ordered = draft.question_order.map((o) => ({ o, q: versions.get(o.question_version_id)! })).filter((x) => x.q);
    const loaded = ordered.map((x) => ({ ...x.q, group_key: x.o.group_key, order_no: x.o.order_no, section_code: x.o.section_code }));
    // Sau khi nộp: trả đủ chữ (Part 1/2) + passage audio_script + transcript tô sáng (Sprint 4)
    const publicQs = this.numbered(row.programCode, loaded, await this.catalog.toPublic(loaded, { revealTranscript: true }), new Set(), !!ws);
    const transcripts: Map<string, TranscriptHighlight> = await this.catalog.transcripts(loaded);
    // C3: segment chứa trích đoạn đáp án – giao diện tô và tua tới mốc thời gian
    for (const [qid, t] of transcripts) {
      const hits = evidenceSegments(t.evidence, t.segments);
      if (hits.length) transcripts.set(qid, { ...t, evidence_segments: hits });
    }
    // Cache giải thích chỉ hợp lệ với phiên bản prompt explain_mcq đang phục vụ người dùng (S5 – A57)
    const explainVersion = await this.gateway.currentPromptVersionId('explain_mcq', row.programCode, userId);
    // Ghi chú của người học theo câu (S6 – ReviewItem.note)
    const notes = await this.notes.latestByQuestion(userId, ordered.map((x) => x.o.question_id));
    // S11: một lượt MGET + một truy vấn DB cho mọi giải thích đã cache (trước: N+1 – mỗi câu GET Redis + SELECT + UPDATE hit_count)
    // C2: dạng nhiều mục – khoá cache = mã băm câu trả lời (cùng quy tắc POST /ai/explain)
    const chosenOf = (qid: string, type: string) => {
      const ans = (answerByQ.get(qid)?.answer as AnswerInput | null) ?? null;
      return explainChoiceKey(type, ans && ans.type === 'mcq_single' ? ans.selected : null, ans);
    };
    const explanations = explainVersion ? await this.explanationCache.getMany(ordered.map((x) => ({ questionVersionId: x.q.question_version_id, chosenOption: chosenOf(x.o.question_id, x.q.content.type) })), locale, explainVersion) : new Map();
    const items = [];
    for (let i = 0; i < ordered.length; i++) {
      const { o, q } = ordered[i]!;
      const a = answerByQ.get(o.question_id);
      const answer = (a?.answer as AnswerInput | null) ?? null;
      const g = grade(q.content, answer);
      if (onlyWrong && g.is_correct !== false) continue;
      if (filter.flagged && !a?.flagged) continue;
      if (filter.section && o.section_code !== filter.section) continue;
      const chosen = chosenOf(o.question_id, q.content.type);
      const explanation = explanations.get(`${q.question_version_id}:${chosen ?? '_'}`) ?? null;
      items.push({
        question: publicQs[i]!,
        your_answer: answer,
        correct_answer: correctAnswerOf(q.content),
        is_correct: g.is_correct,
        score: g.score,
        time_spent_ms: a?.timeSpentMs ?? null,
        flagged: a?.flagged ?? false,
        details: g.details ?? null,
        explanation: explanation ? { ...explanation.content, locale, cached: true, ai_task_id: null, prompt_version_id: explanation.promptVersionId } : null,
        // D7: giải thích của tác giả của đúng phiên bản đã làm (toPublic bỏ trường này; Review chỉ mở sau khi chấm)
        author_explanation: q.content.explanation ?? null,
        transcript_highlight: transcripts.get(q.question_id) ?? null,
        error_entry_id: null,
        community_correct_rate: q.exposure_count > 0 ? Math.round((q.correct_count / q.exposure_count) * 1000) / 10 : null,
        community_avg_time_ms: q.avg_time_ms,
        audio_plays: draft.audio_plays[o.question_id] ?? 0,
        note: notes.get(o.question_id) ?? null,
      });
    }
    return { attempt_id: attemptId, items };
  }

  // ------------------------------------------------------------------ danh sách
  async listMine(userId: string, q: { program?: string; mode?: string; status?: string; from?: string; to?: string; cursor?: string; limit: number }): Promise<{ data: AttemptSummary[]; next_cursor: string | null }> {
    const c = decodeCursor<{ started_at: string; id: string }>(q.cursor);
    const rows = await this.dbs.db
      .select({ a: learnAttempts, title: catalogTestSets.title })
      .from(learnAttempts)
      .leftJoin(catalogTestSets, eq(catalogTestSets.id, learnAttempts.testSetId))
      .where(
        and(
          eq(learnAttempts.userId, userId),
          q.program ? eq(learnAttempts.programCode, q.program) : sql`true`,
          q.mode ? eq(learnAttempts.mode, q.mode as never) : sql`true`,
          q.status ? eq(learnAttempts.status, q.status as never) : sql`true`,
          q.from ? sql`${learnAttempts.startedAt} >= ${`${q.from}T00:00:00Z`}::timestamptz` : sql`true`,
          q.to ? sql`${learnAttempts.startedAt} < (${`${q.to}T00:00:00Z`}::timestamptz + interval '1 day')` : sql`true`,
          c ? sql`(${learnAttempts.startedAt}, ${learnAttempts.id}) < (${new Date(c.started_at)}, ${c.id}::uuid)` : sql`true`,
        ),
      )
      .orderBy(desc(learnAttempts.startedAt), desc(learnAttempts.id))
      .limit(q.limit + 1);
    const page = rows.slice(0, q.limit);
    return {
      data: page.map((r) => ({ id: r.a.id, program: r.a.programCode, mode: r.a.mode, status: r.a.status, test_set_title: (r.title) ?? null, raw_score: r.a.rawScore !== null ? Number(r.a.rawScore) : null, scaled_score: r.a.scaledScore !== null ? Number(r.a.scaledScore) : null, started_at: r.a.startedAt.toISOString(), submitted_at: r.a.submittedAt?.toISOString() ?? null })),
      next_cursor: rows.length > q.limit ? encodeCursor({ started_at: page.at(-1)!.a.startedAt.toISOString(), id: page.at(-1)!.a.id }) : null,
    };
  }

  /**
   * Lịch sử luyện của người học (nguồn câu luyện – Sprint 4): câu đã làm (có trả lời hoặc đã chấm) và câu làm SAI trong
   * WRONG_RECENT_DAYS ngày. Test-engine sở hữu learn.attempts/attempt_answers nên truy vấn ở đây rồi chuyển cho catalog (§5.1).
   */
  async practiceHistory(userId: string, program: string): Promise<PracticeHistory> {
    const rows = await this.dbs.db
      .select({
        questionId: learnAttemptAnswers.questionId,
        wrongRecent: sql<boolean>`bool_or(${learnAttemptAnswers.isCorrect} = false and coalesce(${learnAttempts.submittedAt}, ${learnAttemptAnswers.createdAt}) > now() - make_interval(days => ${WRONG_RECENT_DAYS}))`,
      })
      .from(learnAttemptAnswers)
      .innerJoin(learnAttempts, eq(learnAttempts.id, learnAttemptAnswers.attemptId))
      .where(and(eq(learnAttempts.userId, userId), eq(learnAttempts.programCode, program), sql`(${learnAttemptAnswers.answer} is not null or ${learnAttemptAnswers.isCorrect} is not null)`))
      .groupBy(learnAttemptAnswers.questionId);
    return { seen: rows.map((r) => r.questionId), wrongRecent: rows.filter((r) => r.wrongRecent).map((r) => r.questionId) };
  }

  /**
   * Practice/drill từ ngân hàng (GET /practice/questions): ưu tiên câu chưa làm → sai gần đây → ngẫu nhiên, giữ trọn nhóm passage.
   * `timed=true` → mode timed_drill, hạn = Σ giây theo Part (hoặc per_question_sec × số câu), không feedback trước khi nộp;
   * ngược lại mode drill, không giới hạn giờ, đáp án hiện ngay.
   */
  async practice(userId: string, q: { program: ProgramCode; section?: string; question_type?: string; topic?: string; subskill?: string; count: number; timed: boolean; per_question_sec?: number; q?: string }): Promise<Attempt> {
    // Từ khoá → tập câu khớp (Meilisearch/PG, chỉ câu đã phát hành); bộ lọc khác vẫn áp ở DB
    const onlyQuestionIds = q.q ? (await this.search.searchQuestions(q.q, { program: q.program, section_code: q.section, question_type: q.question_type, topic: q.topic }, 200)).map((h) => h.id) : undefined;
    const history = await this.practiceHistory(userId, q.program);
    const questions = await this.catalog.randomQuestions(q.program, { section_code: q.section, question_type: q.question_type, topic: q.topic, subskill: q.subskill, count: q.count, onlyQuestionIds, history });
    if (questions.length === 0) throw new NotFound('questions');
    await this.gate.consume(userId, q.program, 'part_drill');
    const timeLimitSec = q.timed ? await this.timedDrillBudget(questions, q.per_question_sec) : null;
    const draft: AttemptDraftState = {
      question_order: questions.map((x) => ({ question_id: x.question_id, question_version_id: x.question_version_id, section_code: x.section_code, group_key: x.group_key, order_no: x.order_no })),
      time_limit_sec: timeLimitSec,
      expires_at: timeLimitSec ? new Date(Date.now() + timeLimitSec * 1000).toISOString() : null,
      section_elapsed_sec: {},
      ui_state: {},
      events: [],
      audio_plays: {},
      answered_count: 0,
      last_saved_at: null,
    };
    const mode = q.timed ? 'timed_drill' : 'drill';
    const sectionId = q.section ? ((await this.catalog.sectionByCode(q.program, q.section))?.id ?? null) : null;
    const attemptId = await this.dbs.db.transaction(async (tx) => {
      await this.enrollments.ensure(userId, q.program, tx);
      const [row] = await tx.insert(learnAttempts).values({ userId, programCode: q.program, sectionId, mode, status: 'in_progress', draftState: draft }).returning({ id: learnAttempts.id });
      await this.outbox.write(tx, { aggregateType: 'attempt', aggregateId: row!.id, eventType: DOMAIN_EVENTS.ATTEMPT_STARTED, payload: { attempt_id: row!.id, user_id: userId, program: q.program, mode, test_set_id: null, question_count: questions.length } });
      return row!.id;
    });
    this.logger.info({ attempt_id: attemptId, mode, questions: questions.length, time_limit_sec: timeLimitSec }, 'practice attempt created');
    return this.assemble(userId, attemptId, questions, { testSet: null });
  }

  /**
   * S10 – "làm lại câu sai" (sổ lỗi): attempt `timed_drill` từ ĐÚNG các câu đã chọn (bản phát hành hiện hành, câu đã gỡ bỏ qua),
   * giới hạn giờ theo Part như timed_drill, tiêu quota `part_drill`; `plan_task_id` (task review_errors) để learning tự done task.
   */
  async createFromQuestions(userId: string, input: { program: ProgramCode; questionIds: string[]; planTaskId?: string | null }): Promise<Attempt> {
    const questions = await this.catalog.loadPublishedByQuestionIds(input.program, input.questionIds);
    if (questions.length === 0) throw new NotFound('questions');
    const ticket = await this.gate.consume(userId, input.program, 'part_drill');
    try {
      const timeLimitSec = await this.timedDrillBudget(questions);
      const draft: AttemptDraftState = {
        question_order: questions.map((x) => ({ question_id: x.question_id, question_version_id: x.question_version_id, section_code: x.section_code, group_key: x.group_key, order_no: x.order_no })),
        time_limit_sec: timeLimitSec,
        expires_at: new Date(Date.now() + timeLimitSec * 1000).toISOString(),
        section_elapsed_sec: {},
        ui_state: {},
        events: [],
        audio_plays: {},
        answered_count: 0,
        last_saved_at: null,
      };
      const sectionCodes = [...new Set(questions.map((q) => q.section_code))];
      const sectionId = sectionCodes.length === 1 ? questions[0]!.section_id : null;
      const attemptId = await this.dbs.db.transaction(async (tx) => {
        await this.enrollments.ensure(userId, input.program, tx);
        const [row] = await tx.insert(learnAttempts).values({ userId, programCode: input.program, sectionId, mode: 'timed_drill', status: 'in_progress', draftState: draft, planTaskId: input.planTaskId ?? null }).returning({ id: learnAttempts.id });
        await this.outbox.write(tx, { aggregateType: 'attempt', aggregateId: row!.id, eventType: DOMAIN_EVENTS.ATTEMPT_STARTED, payload: { attempt_id: row!.id, user_id: userId, program: input.program, mode: 'timed_drill', test_set_id: null, question_count: questions.length, source: 'error_log' } });
        return row!.id;
      });
      this.logger.info({ attempt_id: attemptId, questions: questions.length, time_limit_sec: timeLimitSec }, 'error drill attempt created');
      return this.assemble(userId, attemptId, questions, { testSet: null });
    } catch (err) {
      await ticket.release();
      throw err;
    }
  }

  /**
   * S10 – câu SAI/bỏ trống của một attempt đã chấm (learning dựng sổ lỗi): phiên bản đã làm, Part, dạng, subskill, chủ đề,
   * thời gian, câu trả lời. Không trả đáp án đúng (learning chỉ lưu tham chiếu). null nếu attempt chưa chấm.
   */
  async wrongAnswersOf(attemptId: string): Promise<{
    attempt: { id: string; userId: string; program: string; mode: string; submittedAt: Date | null; autoSubmitted: boolean };
    items: Array<{ attempt_answer_id: string | null; question_id: string; question_version_id: string; section_code: string; skill_code: string; question_type: string; subskill_codes: string[]; topic_code: string | null; time_spent_ms: number | null; answered: boolean; community_avg_time_ms: number | null }>;
  } | null> {
    const [row] = await this.dbs.db.select().from(learnAttempts).where(eq(learnAttempts.id, attemptId)).limit(1);
    if (!row || row.status !== 'graded') return null;
    const draft = this.draftOf(row);
    const answers = await this.dbs.db.select().from(learnAttemptAnswers).where(and(eq(learnAttemptAnswers.attemptId, attemptId), gte(learnAttemptAnswers.createdAt, row.startedAt)));
    const byQ = new Map(answers.map((a) => [a.questionId, a]));
    const wrong = draft.question_order.filter((o) => byQ.get(o.question_id)?.isCorrect === false);
    const versions = await this.catalog.loadByVersionIds(wrong.map((o) => o.question_version_id));
    const items = [];
    for (const o of wrong) {
      const q = versions.get(o.question_version_id);
      const a = byQ.get(o.question_id)!;
      if (!q) continue;
      items.push({
        attempt_answer_id: a.id,
        question_id: o.question_id,
        question_version_id: o.question_version_id,
        section_code: o.section_code,
        skill_code: skillOfSection(row.programCode, o.section_code) ?? q.skill_code,
        question_type: q.question_type,
        subskill_codes: q.subskill_codes,
        topic_code: q.topic_code ?? null,
        time_spent_ms: a.timeSpentMs ?? null,
        answered: isAnswered((a.answer) ?? null),
        community_avg_time_ms: q.avg_time_ms,
      });
    }
    const breakdown = row.scoreBreakdown as { auto_submitted?: boolean } | null;
    return { attempt: { id: row.id, userId: row.userId, program: row.programCode, mode: row.mode, submittedAt: row.submittedAt ?? null, autoSubmitted: !!breakdown?.auto_submitted }, items };
  }

  /** S10 – câu trả lời (đã chấm) theo id để hiển thị sổ lỗi: answer + thời gian; id lỏng (bảng partition) */
  async answersByIds(userId: string, answerIds: string[]): Promise<Map<string, { answer: unknown; time_spent_ms: number | null; question_version_id: string }>> {
    if (!answerIds.length) return new Map();
    const rows = await this.dbs.db
      .select({ id: learnAttemptAnswers.id, answer: learnAttemptAnswers.answer, time: learnAttemptAnswers.timeSpentMs, qv: learnAttemptAnswers.questionVersionId })
      .from(learnAttemptAnswers)
      .innerJoin(learnAttempts, eq(learnAttempts.id, learnAttemptAnswers.attemptId))
      .where(and(eq(learnAttempts.userId, userId), inArray(learnAttemptAnswers.id, answerIds)));
    return new Map(rows.map((r) => [r.id, { answer: r.answer, time_spent_ms: r.time ?? null, question_version_id: r.qv }]));
  }

  /** Job: tự nộp attempt exam quá hạn (worker, mỗi phút) */
  async expireOverdue(limit = 100): Promise<number> {
    const rows = await this.dbs.db
      .select({ id: learnAttempts.id, userId: learnAttempts.userId })
      .from(learnAttempts)
      .where(and(eq(learnAttempts.status, 'in_progress'), sql`(${learnAttempts.draftState} ->> 'expires_at') is not null`, sql`(${learnAttempts.draftState} ->> 'expires_at')::timestamptz + make_interval(secs => ${ATTEMPT_GRACE_SECONDS}) < now()`))
      .limit(limit);
    let n = 0;
    for (const r of rows) {
      try {
        await this.submit(r.userId, r.id, { auto: true });
        n++;
      } catch (err) {
        this.logger.warn({ attempt_id: r.id, err: (err as Error).message }, 'auto-submit failed');
      }
    }
    return n;
  }

  /** Dùng cho learning (XP) & analytics: đọc nhanh attempt ids theo user */
  async countGraded(userId: string, program: string): Promise<number> {
    const [r] = await this.dbs.db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(learnAttempts).where(and(eq(learnAttempts.userId, userId), eq(learnAttempts.programCode, program), eq(learnAttempts.status, 'graded')));
    return r?.n ?? 0;
  }

  /**
   * Thứ tự (1-based) của attempt trong các bài ĐÃ CHẤM của người học theo submitted_at (summary sau mỗi 3 bài – S5);
   * null nếu attempt không thuộc người dùng hoặc chưa chấm.
   */
  async gradedPosition(userId: string, program: string, attemptId: string): Promise<number | null> {
    const rows = await this.dbs.db.execute<{ pos: number | null }>(sql`
      select (select count(*)::int from learn.attempts a2
               where a2.user_id = a.user_id and a2.program_code = a.program_code and a2.status = 'graded'
                 and (a2.submitted_at, a2.id) <= (a.submitted_at, a.id)) as pos
        from learn.attempts a
       where a.id = ${attemptId}::uuid and a.user_id = ${userId}::uuid and a.program_code = ${program} and a.status = 'graded'`);
    return rows[0]?.pos ?? null;
  }

  /**
   * S9 – một bước bài chẩn đoán thích ứng (learning gọi): trong MỘT transaction khoá hàng attempt (chống bấm đúp), nạp câu theo
   * snapshot, gọi `step` (thuần – learning quyết định câu kế tiếp) rồi lưu câu trả lời (nếu có) + `draft_state.adaptive`.
   * Chỉ mode `diagnostic`; attempt đã nộp → `step` vẫn được gọi với `open = false` để trả kết quả, mọi ghi bị từ chối.
   */
  async adaptiveStep<T>(
    userId: string,
    attemptId: string,
    step: (ctx: { attempt: { id: string; program: string; status: string; testSetId: string | null; open: boolean }; draft: AttemptDraftState; questions: Map<string, LoadedQuestion> }) => { answer?: AttemptAnswerInput; adaptive?: AttemptDraftState['adaptive']; result: T },
  ): Promise<T> {
    return this.dbs.db.transaction(async (tx) => {
      const row = await this.ownedAttempt(userId, attemptId, tx, true);
      if (row.mode !== 'diagnostic') throw new ValidationFailed({ issues: [{ path: 'attemptId', message: 'attempt is not a diagnostic attempt' }] });
      const draft = this.draftOf(row);
      const loaded = await this.catalog.loadByVersionIds(draft.question_order.map((q) => q.question_version_id), tx);
      const questions = new Map<string, LoadedQuestion>();
      for (const o of draft.question_order) {
        const q = loaded.get(o.question_version_id);
        if (q) questions.set(o.question_id, { ...q, group_key: o.group_key, order_no: o.order_no, section_code: o.section_code });
      }
      const open = row.status === 'in_progress';
      const out = step({ attempt: { id: row.id, program: row.programCode, status: row.status, testSetId: row.testSetId, open }, draft, questions });
      if (!out.answer && out.adaptive === undefined) return out.result;
      if (!open) throw new Conflict('Attempt is not in progress', { status: row.status });
      if (out.answer) {
        const a = out.answer;
        const o = draft.question_order.find((x) => x.question_id === a.question_id);
        if (!o) throw new ValidationFailed({ issues: [{ path: 'question_id', message: 'question not in attempt' }] });
        const q = questions.get(a.question_id);
        if (q && q.question_type !== a.answer.type) throw new ValidationFailed({ issues: [{ path: 'answer', message: `answer type ${a.answer.type} does not match question type ${q.question_type}` }] });
        const [existing] = await tx.select({ id: learnAttemptAnswers.id }).from(learnAttemptAnswers).where(and(eq(learnAttemptAnswers.attemptId, attemptId), eq(learnAttemptAnswers.questionId, a.question_id))).limit(1);
        if (existing) await tx.update(learnAttemptAnswers).set({ answer: a.answer, timeSpentMs: a.time_spent_ms ?? undefined }).where(eq(learnAttemptAnswers.id, existing.id));
        else await tx.insert(learnAttemptAnswers).values({ attemptId, questionId: a.question_id, questionVersionId: o.question_version_id, answer: a.answer, timeSpentMs: a.time_spent_ms ?? null, flagged: false });
      }
      const answered = out.adaptive?.served.filter((x) => x.correct !== null).length ?? draft.answered_count;
      await tx.update(learnAttempts).set({ draftState: { ...draft, adaptive: out.adaptive ?? draft.adaptive ?? null, answered_count: answered, last_saved_at: new Date().toISOString() } }).where(eq(learnAttempts.id, attemptId));
      return out.result;
    });
  }

  /** Attempt rút gọn của người dùng (learning: gắn kết quả vào task lộ trình) – null nếu không thuộc người dùng */
  async brief(userId: string, attemptId: string): Promise<{ id: string; program: string; mode: string; status: string; testSetId: string | null; sectionId: string | null; planTaskId: string | null; submittedAt: Date | null } | null> {
    const [r] = await this.dbs.db
      .select({ id: learnAttempts.id, userId: learnAttempts.userId, program: learnAttempts.programCode, mode: learnAttempts.mode, status: learnAttempts.status, testSetId: learnAttempts.testSetId, sectionId: learnAttempts.sectionId, planTaskId: learnAttempts.planTaskId, submittedAt: learnAttempts.submittedAt })
      .from(learnAttempts)
      .where(eq(learnAttempts.id, attemptId))
      .limit(1);
    if (!r || r.userId !== userId) return null;
    return { id: r.id, program: r.program, mode: r.mode, status: r.status, testSetId: r.testSetId ?? null, sectionId: r.sectionId ?? null, planTaskId: r.planTaskId ?? null, submittedAt: r.submittedAt ?? null };
  }

  /** Tổng số câu đã trả lời trong các bài đã chấm (huy hiệu 1.000 câu – S9) */
  async answeredTotal(userId: string): Promise<number> {
    // S11: LATERAL theo từng attempt (index attempt_id + run-time partition pruning created_at ≥ started_at) – bản JOIN cũ bị
    // planner chọn hash join + parallel seq scan toàn bộ attempt_answers (≈ 280 ms/2 triệu dòng mỗi lần chấm bài – report-S11)
    const rows = await this.dbs.db.execute<{ n: number }>(sql`
      select coalesce(sum(c.n), 0)::int as n from learn.attempts a
       cross join lateral (select count(*) as n from learn.attempt_answers aa where aa.attempt_id = a.id and aa.created_at >= a.started_at and aa.answer is not null) c
       where a.user_id = ${userId}::uuid and a.status = 'graded'`);
    return Number(rows[0]?.n ?? 0);
  }

  /** Số bài đã chấm theo loại đề (huy hiệu đề full đầu tiên – S9) */
  async gradedCountByKind(userId: string, kind: string): Promise<number> {
    const rows = await this.dbs.db.execute<{ n: number }>(sql`
      select count(*)::int as n from learn.attempts a join catalog.test_sets ts on ts.id = a.test_set_id
       where a.user_id = ${userId}::uuid and a.status = 'graded' and ts.kind = ${kind}::catalog.test_set_kind`);
    return Number(rows[0]?.n ?? 0);
  }

  /** Đã có bài đã chấm hoặc câu trả lời được lưu trong ngày [from, to) – "đã học hôm nay" cho nhắc học (S9) */
  async activeBetween(userId: string, from: Date, to: Date): Promise<boolean> {
    const rows = await this.dbs.db.execute<{ hit: number }>(sql`
      select 1 as hit from learn.attempts a
       where a.user_id = ${userId}::uuid and ((a.submitted_at >= ${from.toISOString()}::timestamptz and a.submitted_at < ${to.toISOString()}::timestamptz)
          or ((a.draft_state ->> 'last_saved_at') is not null and (a.draft_state ->> 'last_saved_at')::timestamptz >= ${from.toISOString()}::timestamptz and (a.draft_state ->> 'last_saved_at')::timestamptz < ${to.toISOString()}::timestamptz))
       limit 1`);
    return rows.length > 0;
  }

  async statsSource(userId: string, program: string) {
    return this.dbs.db
      .select({ id: learnAttempts.id, mode: learnAttempts.mode, scaled: learnAttempts.scaledScore, raw: learnAttempts.rawScore, breakdown: learnAttempts.scoreBreakdown, submittedAt: learnAttempts.submittedAt, timeSpentSec: learnAttempts.timeSpentSec })
      .from(learnAttempts)
      .where(and(eq(learnAttempts.userId, userId), eq(learnAttempts.programCode, program), eq(learnAttempts.status, 'graded'), inArray(learnAttempts.mode, ['exam', 'practice', 'diagnostic', 'drill', 'timed_drill'])))
      .orderBy(desc(learnAttempts.submittedAt))
      .limit(100);
  }
}
