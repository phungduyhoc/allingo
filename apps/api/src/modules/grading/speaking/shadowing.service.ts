import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { CJK_SPEAKING_FLAG, DOMAIN_EVENTS, isCjkSpeechLocale, speechLocaleOf, speechLocaleOfLanguage, unitCount, type PronunciationScore, type PronunciationScoreInput, type ShadowingScore, type ShadowingScoreInput, type Video, type VideoDetail, type VideosQuery } from '@allingo/schemas';
import { CLOCK, type Clock } from '../../../shared/clock/clock.module.js';
import type { AuthUser } from '../../../shared/auth/auth.guard.js';
import { DbService } from '../../../shared/db/db.module.js';
import { OutboxService } from '../../../shared/events/outbox.service.js';
import { decodeCursor, encodeCursor } from '../../../shared/http/cursor.js';
import { Conflict, FeatureDisabled, NotFound, ValidationFailed } from '../../../shared/http/errors.js';
import { FeatureFlagService, FeatureGateService } from '../../billing/index.js';
import { CatalogQueryService, type ShadowingSentenceRow, type ShadowingSetRow } from '../../catalog/index.js';
import { pronunciationBandFromPa, SpeechAnalysisService } from '../../speech/index.js';
import { UploadsService, type RecordingRow } from '../uploads.service.js';
import { pronunciationRow, toPronunciationDto, type SpeechFacts } from './speaking-result.js';

const { learnSubmissions, learnPronunciationScores, learnShadowingProgress } = schema;

export const SHADOWING_FLAG = 'ff.speech.shadowing';

/**
 * C6 – Shadowing & chấm phát âm (không AI sinh văn bản → không credit; gate `shadowing`: quyền Pro + quota):
 * - GET /videos, GET /videos/{id}: bộ câu đã phát hành (`source = tts`: audio mẫu từng câu qua GET /tts) + tiến độ người học.
 * - POST /shadowing/score: ghi âm lặp một câu → đánh giá phát âm theo văn bản câu (từ + âm vị) → submission `shadowing_sentence`
 *   (graded) + pronunciation_scores + learn.shadowing_progress (điểm cao nhất mỗi câu). Đồng bộ (câu ngắn, REST ≤ 28 s – A288).
 * - POST /pronunciation/score: như trên với `reference_text` tự do (bài phát âm), submission `pronunciation`.
 */
@Injectable()
export class ShadowingService {
  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly dbs: DbService,
    private readonly catalog: CatalogQueryService,
    private readonly flags: FeatureFlagService,
    private readonly gate: FeatureGateService,
    private readonly uploads: UploadsService,
    private readonly speech: SpeechAnalysisService,
    private readonly outbox: OutboxService,
  ) {}

  private toVideo(v: ShadowingSetRow, progress: { done: number } | null, viewerId: string | null = null): Video {
    return {
      id: v.id,
      youtube_id: v.youtubeId ?? null,
      source: v.source === 'tts' ? 'tts' : 'youtube',
      title: v.title,
      channel: v.channel ?? null,
      duration_sec: v.durationSec ?? null,
      category: v.category,
      level: v.level ?? null,
      language: v.language,
      voice: v.voice ?? null,
      sentence_count: v.sentence_count,
      // Bộ TTS tự biên soạn có bản dịch sẵn; video người dán chỉ có sau POST /videos/{id}/translate
      has_translation: v.source === 'tts',
      status: v.status,
      mine: !!viewerId && v.submittedBy === viewerId,
      progress: v.sentence_count > 0 && progress ? Math.min(1, Math.round((progress.done / v.sentence_count) * 1000) / 1000) : 0,
    };
  }

  private async progressOf(userId: string): Promise<Map<string, { done: number; best: Record<string, number> }>> {
    const rows = await this.dbs.db.select().from(learnShadowingProgress).where(eq(learnShadowingProgress.userId, userId));
    return new Map(rows.map((r) => [r.videoId, { done: r.sentencesDone, best: (r.bestScores ?? {}) as Record<string, number> }]));
  }

  async listSets(userId: string, q: VideosQuery): Promise<{ data: Video[]; next_cursor: string | null }> {
    const sets = await this.catalog.shadowingSets(q.program, { category: q.category, q: q.q, viewerId: userId });
    const progress = await this.progressOf(userId);
    const offset = Math.max(0, Number(decodeCursor<{ o: number }>(q.cursor)?.o ?? 0) || 0);
    const page = sets.slice(offset, offset + q.limit);
    return { data: page.map((s) => this.toVideo(s, progress.get(s.id) ?? null, userId)), next_cursor: offset + q.limit < sets.length ? encodeCursor({ o: offset + q.limit }) : null };
  }

  async getSet(userId: string, id: string, locale: string): Promise<VideoDetail> {
    const found = await this.catalog.shadowingSet(id, userId);
    if (!found) throw new NotFound('video', id);
    const progress = (await this.progressOf(userId)).get(id) ?? null;
    const translated = found.sentences.length > 0 && found.sentences.every((s) => !!((s.translations ?? {}) as Record<string, string>)[locale]);
    return {
      ...this.toVideo(found.set, progress, userId),
      has_translation: found.set.source === 'tts' || translated,
      sentences: found.sentences.map((s: ShadowingSentenceRow) => {
        const tr = (s.translations ?? {}) as Record<string, string>;
        return { id: s.id, order_no: s.sortOrder, start_ms: s.startMs, end_ms: s.endMs, text: s.text, ipa: s.ipa ?? null, reading: s.reading ?? null, translation: tr[locale] ?? tr.en ?? tr.vi ?? null, best_score: progress?.best[s.id] ?? null };
      }),
    };
  }

  /**
   * Kiểm chung: kill-switch → (D8) cờ ra mắt tối chấm tiếng Nhật/Trung `ff.grading.speaking_cjk` theo LOCALE chấm (không theo
   * chương trình – video tiếng Anh của người học JLPT vẫn chấm được) → quyền + quota (vé) → ghi âm của người học đã tải lên, chưa dùng
   */
  private async prepare(user: AuthUser, program: string, recordingId: string, locale: string): Promise<{ rec: RecordingRow; release: () => Promise<void> }> {
    if (!(await this.flags.isEnabled(SHADOWING_FLAG, { userId: user.id, program }))) throw new FeatureDisabled(SHADOWING_FLAG);
    if (isCjkSpeechLocale(locale) && !(await this.flags.isEnabled(CJK_SPEAKING_FLAG, { userId: user.id, program }))) throw new FeatureDisabled(CJK_SPEAKING_FLAG);
    await this.gate.check(user.id, program, 'shadowing');
    const rec = await this.uploads.recordingFor(user.id, recordingId);
    if (!rec) throw new NotFound('recording', recordingId);
    if (!(await this.uploads.recordingUploaded(rec))) throw new ValidationFailed({ reason: 'recording_not_uploaded', issues: [{ path: 'recording_id', message: 'Upload the recording before scoring' }] });
    const [used] = await this.dbs.db.select({ id: learnSubmissions.id }).from(learnSubmissions).where(eq(learnSubmissions.recordingId, rec.id)).limit(1);
    if (used) throw new Conflict('Recording already scored', { reason: 'recording_in_use', submission_id: used.id });
    const ticket = await this.gate.consume(user.id, program, 'shadowing');
    return { rec, release: () => ticket.release() };
  }

  private async analyse(rec: RecordingRow, reference: string, locale: string): Promise<SpeechFacts> {
    const a = await this.speech.analyze({ data: await this.uploads.recordingBuffer(rec), mime: rec.mimeType, locale, referenceText: reference });
    await this.uploads.saveTranscript(rec.id, { segments: a.transcript.segments, confidence: a.transcript.confidence, durationMs: a.durationMs });
    if (!a.assessment) throw new ValidationFailed({ reason: 'no_speech', issues: [{ path: 'recording_id', message: 'No speech recognised – try recording again closer to the microphone' }] });
    // Shadowing / chấm phát âm luôn có câu mẫu → báo được thanh điệu (zh-CN)
    return { durationMs: a.durationMs, transcript: a.transcript.text, sttConfidence: a.transcript.confidence, assessment: a.assessment, provider: a.provider, locale, scripted: true };
  }

  private async persist(user: AuthUser, input: { program: string; kind: 'shadowing_sentence' | 'pronunciation'; refType: 'video_sentence' | 'exercise'; refId: string | null; rec: RecordingRow; facts: SpeechFacts }, extra?: (tx: Parameters<Parameters<DbService['db']['transaction']>[0]>[0], submissionId: string) => Promise<void>): Promise<string> {
    const now = new Date(this.clock.now());
    const days = await this.uploads.retentionDays(user);
    return this.dbs.db.transaction(async (tx) => {
      const [s] = await tx
        .insert(learnSubmissions)
        .values({ userId: user.id, programCode: input.program, kind: input.kind, promptRefType: input.refType, promptRefId: input.refId, recordingId: input.rec.id, durationMs: input.facts.durationMs, wordCount: unitCount(input.facts.transcript), status: 'graded', createdAt: now, gradedAt: now, expiresAt: new Date(now.getTime() + days * 86_400_000) })
        .returning({ id: learnSubmissions.id });
      const pr = pronunciationRow(input.facts);
      if (pr) await tx.insert(learnPronunciationScores).values({ submissionId: s!.id, ...pr });
      if (extra) await extra(tx, s!.id);
      await this.outbox.write(tx, { aggregateType: 'submission', aggregateId: s!.id, eventType: DOMAIN_EVENTS.PRONUNCIATION_SCORED, payload: { submission_id: s!.id, user_id: user.id, program: input.program, kind: input.kind, overall: input.facts.assessment?.pronScore ?? null } });
      return s!.id;
    });
  }

  /** Band Pronunciation IELTS (ước tính từ PA) chỉ có nghĩa với tiếng Anh – D8: ja/zh → null */
  private dto(facts: SpeechFacts, reference: string): PronunciationScore {
    const pr = pronunciationRow(facts)!;
    const band = (facts.locale ?? 'en-US').startsWith('en') ? pronunciationBandFromPa({ accuracy: facts.assessment!.accuracy, fluency: facts.assessment!.fluency, prosody: facts.assessment!.prosody }).band : null;
    return toPronunciationDto(pr, facts.transcript || reference, band);
  }

  /**
   * D8: locale chấm một bộ câu: giọng TTS (vd ja-JP-NanamiNeural → ja-JP) → ngôn ngữ video (`catalog.videos.language`, video người
   * dán theo chương trình: jlpt → ja) → ngôn ngữ đích của chương trình.
   */
  private sentenceLocale(set: { voice: string | null; language: string | null; programCode: string }): string {
    return set.voice?.match(/^[a-z]{2,3}-[A-Z]{2}/)?.[0] ?? speechLocaleOfLanguage(set.language) ?? speechLocaleOf(set.programCode);
  }

  async scoreSentence(user: AuthUser, input: ShadowingScoreInput): Promise<ShadowingScore> {
    const found = await this.catalog.shadowingSentence(input.video_sentence_id, user.id);
    if (!found) throw new NotFound('video_sentence', input.video_sentence_id);
    const program = found.set.programCode;
    const locale = this.sentenceLocale(found.set);
    const { rec, release } = await this.prepare(user, program, input.recording_id, locale);
    let facts: SpeechFacts;
    try {
      facts = await this.analyse(rec, found.sentence.text, locale);
    } catch (err) {
      await release();
      throw err;
    }
    const score = facts.assessment!.pronScore;
    let best = score;
    let progress = 0;
    const submissionId = await this.persist(user, { program, kind: 'shadowing_sentence', refType: 'video_sentence', refId: found.sentence.id, rec, facts }, async (tx) => {
      const [cur] = await tx.select().from(learnShadowingProgress).where(and(eq(learnShadowingProgress.userId, user.id), eq(learnShadowingProgress.videoId, found.set.id))).for('update');
      const scores = { ...((cur?.bestScores ?? {}) as Record<string, number>) };
      best = Math.max(scores[found.sentence.id] ?? 0, score);
      scores[found.sentence.id] = best;
      const done = Object.keys(scores).length;
      await tx
        .insert(learnShadowingProgress)
        .values({ userId: user.id, videoId: found.set.id, sentencesDone: done, bestScores: scores, updatedAt: new Date(this.clock.now()) })
        .onConflictDoUpdate({ target: [learnShadowingProgress.userId, learnShadowingProgress.videoId], set: { sentencesDone: done, bestScores: scores, updatedAt: new Date(this.clock.now()) } });
      const set = await this.catalog.shadowingSet(found.set.id);
      progress = set && set.set.sentence_count > 0 ? Math.min(1, Math.round((done / set.set.sentence_count) * 1000) / 1000) : 0;
    });
    return { ...this.dto(facts, found.sentence.text), submission_id: submissionId, best_score: best, progress };
  }

  async scoreReference(user: AuthUser, input: PronunciationScoreInput): Promise<PronunciationScore> {
    const program = input.language.startsWith('ja') ? 'jlpt' : input.language.startsWith('zh') ? 'hsk' : 'toeic';
    const { rec, release } = await this.prepare(user, program, input.recording_id, input.language);
    let facts: SpeechFacts;
    try {
      facts = await this.analyse(rec, input.reference_text, input.language);
    } catch (err) {
      await release();
      throw err;
    }
    await this.persist(user, { program, kind: 'pronunciation', refType: 'exercise', refId: input.exercise_id ?? null, rec, facts });
    return this.dto(facts, input.reference_text);
  }
}
