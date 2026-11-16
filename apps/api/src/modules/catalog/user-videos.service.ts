import { Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, count, eq, ne, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import { JOB_NAMES, parseSubtitles, VIDEO_MAX_SEC, youtubeIdOf, type SegmentTranslateOutput, type VideoCreateInput, type VideoTranslateResult } from '@allingo/schemas';
import { DbService } from '../../shared/db/db.module.js';
import { PersonalDataRegistry } from '../../shared/events/personal-data.registry.js';
import { AppError, Conflict, NotFound, ValidationFailed } from '../../shared/http/errors.js';
import { JobsService } from '../../shared/queue/jobs.service.js';
import { getLogger } from '../../shared/telemetry/logger.js';
// Đường dẫn core (không qua index) – tránh vòng import ai-gateway/index → ai-features → catalog (như dictionary.service)
import { AiGatewayService } from '../ai-gateway/core/ai-gateway.service.js';
import { FeatureGateService } from '../billing/index.js';
import { UsersService } from '../iam/index.js';
import { YoutubeMetadataService } from './youtube-metadata.service.js';

const { catalogVideos, catalogVideoSentences } = schema;
type VideoRow = typeof catalogVideos.$inferSelect;

const PROGRAM_LANG: Record<string, string> = { toeic: 'en', ielts: 'en', jlpt: 'ja', hsk: 'zh' };
const LOCALE_NAMES: Record<string, string> = { vi: 'Vietnamese', en: 'English', ja: 'Japanese', ko: 'Korean', th: 'Thai' };
/** Video nháp tối đa mỗi người (A327) */
export const USER_VIDEO_DRAFT_LIMIT = 20;
/** Số câu mỗi lần gọi segment_translate */
const TRANSLATE_BATCH = 30;
/** Dung sai mốc phụ đề so với độ dài video */
const SUBTITLE_SLACK_MS = 5_000;

const unprocessable = (reason: string, message: string) => new AppError('validation_failed', message, 422, { reason });

/**
 * Đợt 1 – video YouTube người học dán + phụ đề (ADR-0016: chỉ nhúng). catalog sở hữu catalog.videos/video_sentences nên tạo bộ câu
 * và dịch ở đây; grading/ShadowingService đọc qua CatalogQueryService (bản nháp chỉ chủ video thấy).
 */
@Injectable()
export class UserVideosService implements OnModuleInit {
  private readonly logger = getLogger({ component: 'catalog.user-videos' });

  constructor(
    private readonly dbs: DbService,
    private readonly youtube: YoutubeMetadataService,
    private readonly gate: FeatureGateService,
    private readonly gateway: AiGatewayService,
    private readonly jobs: JobsService,
    private readonly users: UsersService,
    private readonly personalData: PersonalDataRegistry,
  ) {}

  onModuleInit(): void {
    this.jobs.register('content', JOB_NAMES.VIDEO_TRANSLATE, async (p) => this.translateJob(String(p.video_id), String(p.locale), String(p.user_id)));
    // Xoá theo yêu cầu: video nháp của người dùng (cùng câu – cascade); video đã phát hành giữ cho thư viện chung, bỏ liên kết người dán
    this.personalData.register('catalog.user_videos', (userId) => this.purgeUser(userId));
  }

  /** Tạo (hoặc cập nhật bản nháp của chính mình) bộ câu từ link YouTube + phụ đề có mốc. Trả video_id. */
  async create(userId: string, input: VideoCreateInput): Promise<string> {
    const ytId = youtubeIdOf(input.youtube_url);
    if (!ytId) throw new ValidationFailed({ reason: 'invalid_youtube_url', issues: [{ path: 'youtube_url', message: 'Not a YouTube video link' }] });
    const cues = parseSubtitles(input.subtitles);
    if (!cues.length) throw new ValidationFailed({ reason: 'subtitles_invalid', issues: [{ path: 'subtitles', message: 'No timed cue found (WebVTT/SRT expected)' }] });
    const lastEnd = cues.at(-1)!.end_ms;
    const meta = await this.youtube.fetch(ytId, { title: input.title ?? null, durationSec: Math.ceil(lastEnd / 1000) });
    if (!meta) throw unprocessable('video_not_found', 'YouTube video not found');
    if (!meta.embeddable) throw unprocessable('not_embeddable', 'This video does not allow embedding');
    if (meta.durationSec > VIDEO_MAX_SEC) throw unprocessable('video_too_long', `Videos must be at most ${VIDEO_MAX_SEC / 60} minutes`);
    if (lastEnd > meta.durationSec * 1000 + SUBTITLE_SLACK_MS) throw new ValidationFailed({ reason: 'subtitles_out_of_range', issues: [{ path: 'subtitles', message: 'Subtitle timestamps exceed the video length' }] });

    return this.dbs.db.transaction(async (tx) => {
      const [existing] = await tx.select().from(catalogVideos).where(and(eq(catalogVideos.programCode, input.program), eq(catalogVideos.youtubeId, ytId))).for('update').limit(1);
      let videoId: string;
      if (existing) {
        if (existing.status === 'published') return existing.id;
        if (existing.submittedBy !== userId) throw new Conflict('This video is waiting for review', { reason: 'video_in_review', video_id: existing.id });
        await tx.update(catalogVideos).set({ title: input.title ?? existing.title, level: input.level ?? existing.level, durationSec: meta.durationSec, channel: meta.channel, segmentJob: { source: 'pasted_subtitles', cues: cues.length, imported_at: new Date().toISOString() } }).where(eq(catalogVideos.id, existing.id));
        await tx.delete(catalogVideoSentences).where(eq(catalogVideoSentences.videoId, existing.id));
        videoId = existing.id;
      } else {
        const [{ n }] = (await tx.select({ n: count() }).from(catalogVideos).where(and(eq(catalogVideos.submittedBy, userId), ne(catalogVideos.status, 'published')))) as [{ n: number }];
        if (Number(n) >= USER_VIDEO_DRAFT_LIMIT) throw new Conflict('Too many draft videos', { reason: 'video_limit', limit: USER_VIDEO_DRAFT_LIMIT });
        const [row] = await tx
          .insert(catalogVideos)
          .values({ programCode: input.program, youtubeId: ytId, source: 'youtube', title: input.title ?? meta.title, channel: meta.channel, durationSec: meta.durationSec, language: PROGRAM_LANG[input.program] ?? 'en', category: 'user_link', level: input.level ?? null, status: 'draft', submittedBy: userId, segmentJob: { source: 'pasted_subtitles', cues: cues.length, imported_at: new Date().toISOString() } })
          .returning({ id: catalogVideos.id });
        videoId = row!.id;
      }
      await tx.insert(catalogVideoSentences).values(cues.map((c, i) => ({ videoId, sortOrder: i + 1, startMs: c.start_ms, endMs: c.end_ms, text: c.text, translations: {} })));
      return videoId;
    });
  }

  /** Video người học xem được: đã phát hành hoặc bản nháp của chính mình */
  private async visible(userId: string, videoId: string): Promise<VideoRow> {
    const [v] = await this.dbs.db.select().from(catalogVideos).where(eq(catalogVideos.id, videoId)).limit(1);
    if (!v || (v.status !== 'published' && v.submittedBy !== userId)) throw new NotFound('video', videoId);
    return v;
  }

  /** POST /videos/{id}/translate – thiếu bản dịch ngôn ngữ người học → tiêu 1 lượt `video_translate` + job; đủ rồi → done */
  async requestTranslate(userId: string, videoId: string): Promise<VideoTranslateResult> {
    const v = await this.visible(userId, videoId);
    const locale = (await this.users.findById(userId))?.explainLocale ?? 'vi';
    const [{ missing }] = (await this.dbs.db
      .select({ missing: sql<number>`count(*) filter (where not (${catalogVideoSentences.translations} ? ${locale}))`.mapWith(Number) })
      .from(catalogVideoSentences)
      .where(eq(catalogVideoSentences.videoId, videoId))) as [{ missing: number }];
    if (!missing) return { video_id: videoId, locale, status: 'done', job_id: null };
    const ticket = await this.gate.consume(userId, v.programCode, 'video_translate');
    try {
      const r = await this.jobs.dispatch('content', JOB_NAMES.VIDEO_TRANSLATE, `${videoId}:${locale}`, { video_id: videoId, locale, user_id: userId });
      return { video_id: videoId, locale, status: 'queued', job_id: r.jobId };
    } catch (err) {
      await ticket.release();
      throw err;
    }
  }

  /** Job: dịch các câu còn thiếu theo lô (segment_translate), ghi translations[locale] – bản dịch dùng chung */
  async translateJob(videoId: string, locale: string, userId: string): Promise<{ translated: number }> {
    const [v] = await this.dbs.db.select().from(catalogVideos).where(eq(catalogVideos.id, videoId)).limit(1);
    if (!v) return { translated: 0 };
    const rows = await this.dbs.db.select().from(catalogVideoSentences).where(eq(catalogVideoSentences.videoId, videoId)).orderBy(asc(catalogVideoSentences.sortOrder));
    const todo = rows.filter((r) => !((r.translations ?? {}) as Record<string, string>)[locale]);
    let translated = 0;
    for (let i = 0; i < todo.length; i += TRANSLATE_BATCH) {
      const batch = todo.slice(i, i + TRANSLATE_BATCH);
      const r = await this.gateway.runTask<SegmentTranslateOutput>({
        taskCode: 'segment_translate',
        userId,
        program: v.programCode,
        chargeCredits: false,
        locale,
        // Câu phụ đề là văn bản người dán → template đặt trong <user_input>; tiêu đề/thể loại là dữ liệu (<data>)
        variables: { video_title: v.title.slice(0, 200), category: v.category, source_lang: v.language, target_lang: locale, target_locale_name: LOCALE_NAMES[locale] ?? 'Vietnamese', context_summary: '', sentences: batch.map((s, idx) => ({ index: idx, text: s.text.slice(0, 500) })) },
        inputRef: { purpose: 'video_translate', video_id: videoId, locale, sentences: batch.length },
      });
      for (const t of r.data.translations) {
        const s = batch[t.index];
        if (!s || !t.text) continue;
        await this.dbs.db.update(catalogVideoSentences).set({ translations: sql`${catalogVideoSentences.translations} || ${JSON.stringify({ [locale]: t.text })}::jsonb` }).where(eq(catalogVideoSentences.id, s.id));
        translated++;
      }
    }
    this.logger.info({ video_id: videoId, locale, translated }, 'video subtitles translated');
    return { translated };
  }

  async purgeUser(userId: string): Promise<number> {
    const drafts = await this.dbs.db.delete(catalogVideos).where(and(eq(catalogVideos.submittedBy, userId), ne(catalogVideos.status, 'published'))).returning({ id: catalogVideos.id });
    await this.dbs.db.update(catalogVideos).set({ submittedBy: null }).where(eq(catalogVideos.submittedBy, userId));
    return drafts.length;
  }
}
