import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { DOMAIN_EVENTS, JOB_NAMES, SPEAKING_RESPONSE_GRACE_MS, speechLocaleOf, unitCount, type GradeSpeakingHskkOutput, type GradeSpeakingIeltsOutput, type GradeSpeakingJlptOutput, type GradeSpeakingToeicOutput, type ProgramCode, type SpeakingTaskDef, type SubmissionGradedEvent } from '@allingo/schemas';
import { CLOCK, type Clock } from '../../../shared/clock/clock.module.js';
import { DbService } from '../../../shared/db/db.module.js';
import { OutboxService } from '../../../shared/events/outbox.service.js';
import { JobsService } from '../../../shared/queue/jobs.service.js';
import { getLogger } from '../../../shared/telemetry/logger.js';
import { AiGatewayService } from '../../ai-gateway/index.js';
import { FeatureGateService } from '../../billing/index.js';
import { EnrollmentsService, UsersService } from '../../iam/index.js';
import { pronunciationBandFromPa, SpeechAnalysisService, SpeechProviderError } from '../../speech/index.js';
import { UploadsService } from '../uploads.service.js';
import { failureCodeOf } from '../writing/writing-grader.service.js';
import type { NormalizedResult } from '../writing/writing-result.js';
import { normalizeHskkSpeaking, normalizeIeltsSpeaking, normalizeJlptSpeaking, normalizeToeicSpeaking, pronunciationReference, pronunciationRow, speakingVariables, type SpeechFacts } from './speaking-result.js';
import { SpeakingTasksService } from './speaking-tasks.service.js';

const { learnSubmissions, learnGradingResults, learnPronunciationScores, learnRecordings } = schema;

type SpeakingOutput = GradeSpeakingIeltsOutput | GradeSpeakingToeicOutput | GradeSpeakingJlptOutput | GradeSpeakingHskkOutput;

/** Chuẩn hoá đầu ra AI theo tác vụ – D8: JLPT thang 0–5 riêng (không band IELTS, không điểm TOEIC/JLPT); HSKK thang câu 0–4/0–10 + trần nhắc lại */
export function normalizeSpeaking(def: SpeakingTaskDef, data: SpeakingOutput, facts: SpeechFacts, pronBand: number | null): NormalizedResult & { connectors_used: string[] } {
  switch (def.ai_task) {
    case 'grade_speaking_ielts':
      return normalizeIeltsSpeaking(def, data as GradeSpeakingIeltsOutput, facts, pronBand);
    case 'grade_speaking_jlpt':
      return normalizeJlptSpeaking(def, data as GradeSpeakingJlptOutput, facts);
    case 'grade_speaking_hskk':
      return normalizeHskkSpeaking(def, data as GradeSpeakingHskkOutput, facts);
    default:
      return normalizeToeicSpeaking(def, data as GradeSpeakingToeicOutput, facts);
  }
}

/**
 * Job `grade.speaking` (hàng grading, jobId = submission id – §5.5): tải ghi âm (bucket riêng) → SpeechAnalysisService (WAV 16 kHz,
 * cắt ≤ 28 s, STT + đánh giá phát âm – §5.2 qua SpeechProvider) → lưu transcript vào learn.recordings → band Pronunciation từ PA
 * (IELTS) → AiGateway.runTask grade_speaking_* → persist cùng transaction trừ credit: grading_results + pronunciation_scores +
 * submission graded + outbox `submission.graded`. Không nhận dạng được lời nói → failed `no_speech` (không trừ credit, hoàn quota).
 */
@Injectable()
export class SpeakingGraderService implements OnModuleInit {
  private readonly logger = getLogger({ component: 'grading.speaking' });

  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly dbs: DbService,
    private readonly jobs: JobsService,
    private readonly gateway: AiGatewayService,
    private readonly gate: FeatureGateService,
    private readonly tasks: SpeakingTasksService,
    private readonly uploads: UploadsService,
    private readonly speech: SpeechAnalysisService,
    private readonly users: UsersService,
    private readonly enrollments: EnrollmentsService,
    private readonly outbox: OutboxService,
  ) {}

  onModuleInit(): void {
    this.jobs.register('grading', JOB_NAMES.GRADE_SPEAKING, (p) => this.grade(String(p.submission_id)));
  }

  async grade(submissionId: string): Promise<{ status: string; overall_score?: number | null; error_code?: string }> {
    const [row] = await this.dbs.db.select().from(learnSubmissions).where(eq(learnSubmissions.id, submissionId)).limit(1);
    if (!row) return { status: 'missing' };
    if (row.status === 'graded' || row.status === 'failed' || row.status === 'cancelled') return { status: row.status };
    const [existing] = await this.dbs.db.select({ overall: learnGradingResults.overallScore }).from(learnGradingResults).where(eq(learnGradingResults.submissionId, row.id)).limit(1);
    if (existing) {
      await this.dbs.db.update(learnSubmissions).set({ status: 'graded', gradedAt: row.gradedAt ?? new Date(this.clock.now()), error: null }).where(eq(learnSubmissions.id, row.id));
      return { status: 'graded', overall_score: existing.overall === null ? null : Number(existing.overall) };
    }
    await this.dbs.db.update(learnSubmissions).set({ status: 'processing' }).where(and(eq(learnSubmissions.id, row.id), inArray(learnSubmissions.status, ['queued', 'processing'])));
    const program = row.programCode as ProgramCode;
    try {
      const task = row.promptRefId ? await this.tasks.byVersion(row.promptRefId) : null;
      if (!task) throw new Error('speaking task version not found');
      const [rec] = row.recordingId ? await this.dbs.db.select().from(learnRecordings).where(eq(learnRecordings.id, row.recordingId)).limit(1) : [];
      if (!rec) throw new Error('recording not found');
      const { def, prompt } = task;
      const data = await this.uploads.recordingBuffer(rec);
      // Đợt 1 (S194): chỉ chấm trong thời gian nói của câu + dung sai (ghi âm dài hơn – phần thừa bỏ qua, như phòng thi)
      const maxMs = (prompt.response_seconds ?? def.response_sec) * 1000 + SPEAKING_RESPONSE_GRACE_MS;
      // D8: locale STT/PA theo ngôn ngữ đích của chương trình (registry target_language)
      const speechLocale = speechLocaleOf(def.program);
      // D8: đọc to tiếng Nhật – văn bản mẫu là đoạn đọc BỎ chú âm {漢字|かな}
      const reference = pronunciationReference(def, prompt);
      const analysis = await this.speech.analyze({ data, mime: rec.mimeType, locale: speechLocale, referenceText: reference, maxMs });
      await this.uploads.saveTranscript(rec.id, { segments: analysis.transcript.segments, confidence: analysis.transcript.confidence, durationMs: analysis.durationMs });
      await this.dbs.db.update(learnSubmissions).set({ durationMs: analysis.durationMs, wordCount: unitCount(analysis.transcript.text) }).where(eq(learnSubmissions.id, row.id));
      if (!analysis.transcript.text.trim() || !analysis.assessment) throw new NoSpeechError();
      const facts: SpeechFacts = { durationMs: analysis.durationMs, transcript: analysis.transcript.text, sttConfidence: analysis.transcript.confidence, assessment: analysis.assessment, provider: analysis.provider, locale: speechLocale, scripted: reference !== null };
      const pronBand = def.ai_task === 'grade_speaking_ielts' ? pronunciationBandFromPa({ accuracy: analysis.assessment.accuracy, fluency: analysis.assessment.fluency, prosody: analysis.assessment.prosody }).band : null;
      const locale = (await this.users.findById(row.userId))?.explainLocale ?? 'vi';
      // IELTS: band mục tiêu; D8 JLPT: cấp mục tiêu (dự phòng khi đề không gắn cấp N5–N1)
      const enrollment = program === 'ielts' || program === 'jlpt' ? await this.enrollments.get(row.userId, program).catch(() => null) : null;
      const targetBand = program === 'ielts' && enrollment?.targetScore != null ? Number(enrollment.targetScore) : null;
      const variables = speakingVariables(def, prompt, facts, { targetBand, pronunciationBand: pronBand, level: program === 'jlpt' ? (enrollment?.targetLevel ?? null) : null });
      let normalized: (NormalizedResult & { connectors_used: string[] }) | null = null;
      await this.gateway.runTask<SpeakingOutput>(
        { taskCode: def.ai_task, userId: row.userId, variables, locale, program, inputRef: { submission_id: row.id, question_version_id: row.promptRefId, task_type: def.type }, creditsCost: def.credits ?? undefined },
        async (tx, r) => {
          normalized = normalizeSpeaking(def, r.data, facts, pronBand);
          const now = new Date(this.clock.now());
          await tx.insert(learnGradingResults).values({
            submissionId: row.id,
            rubricCode: normalized.rubric_code,
            overallScore: String(normalized.overall),
            criterionScores: normalized.criterion_scores,
            feedback: { ...normalized.feedback, connectors_used: normalized.connectors_used },
            errors: normalized.errors,
            modelAnswer: normalized.model_answer,
            modelAnswerMeta: normalized.model_answer_meta,
            confidence: normalized.confidence,
            promptVersionId: r.promptVersionId,
            aiTaskId: r.aiTaskId,
            gradedAt: now,
          });
          const pr = pronunciationRow(facts);
          if (pr) await tx.insert(learnPronunciationScores).values({ submissionId: row.id, ...pr });
          await tx.update(learnSubmissions).set({ status: 'graded', gradedAt: now, error: null }).where(eq(learnSubmissions.id, row.id));
          await this.outbox.write(tx, { aggregateType: 'submission', aggregateId: row.id, eventType: DOMAIN_EVENTS.SUBMISSION_GRADED, payload: { submission_id: row.id, user_id: row.userId, attempt_id: row.attemptId ?? null, question_version_id: row.promptRefId ?? null, program, kind: row.kind, task_type: def.type, rubric_code: normalized.rubric_code, overall_score: normalized.overall, confidence: normalized.confidence, ai_task_id: r.aiTaskId } });
        },
      );
      const overall = (normalized as (NormalizedResult & { connectors_used: string[] }) | null)?.overall ?? null;
      this.emit(row.userId, { submission_id: row.id, attempt_id: row.attemptId ?? null, question_version_id: row.promptRefId ?? null, status: 'graded', overall_score: overall, error_code: null });
      return { status: 'graded', overall_score: overall };
    } catch (err) {
      const code = err instanceof NoSpeechError ? 'no_speech' : err instanceof SpeechProviderError ? (err.reason === 'unsupported_input' ? 'unsupported_audio' : 'speech_failed') : failureCodeOf(err);
      this.logger.warn({ submission_id: row.id, code, err: (err as Error).message?.slice(0, 200) }, 'speaking grading failed');
      await this.dbs.db.update(learnSubmissions).set({ status: 'failed', error: code }).where(eq(learnSubmissions.id, row.id));
      await this.gate.refund(row.userId, program, 'grade_speaking').catch((e: Error) => this.logger.warn({ err: e.message }, 'quota refund failed'));
      await this.outbox.write(this.dbs.db, { aggregateType: 'submission', aggregateId: row.id, eventType: DOMAIN_EVENTS.SUBMISSION_FAILED, payload: { submission_id: row.id, user_id: row.userId, attempt_id: row.attemptId ?? null, program, error_code: code } });
      this.emit(row.userId, { submission_id: row.id, attempt_id: row.attemptId ?? null, status: 'failed', overall_score: null, error_code: code });
      return { status: 'failed', error_code: code };
    }
  }

  private emit(userId: string, payload: SubmissionGradedEvent): void {
    this.outbox.emitLocal(DOMAIN_EVENTS.SUBMISSION_GRADED, { user_id: userId, ...payload });
  }
}

class NoSpeechError extends Error {
  constructor() {
    super('no speech recognised');
  }
}
