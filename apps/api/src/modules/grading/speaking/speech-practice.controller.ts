import { Controller, Get, Headers, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  LOCALES,
  dictationCheckInputSchema,
  dictationItemSchema,
  dictationItemsQuerySchema,
  dictationResultSchema,
  impromptuDrawSchema,
  impromptuPromptSchema,
  pageSchema,
  programCodeSchema,
  pronunciationScoreInputSchema,
  pronunciationScoreSchema,
  shadowingScoreInputSchema,
  shadowingScoreSchema,
  speakingTaskSchema,
  speakingTasksQuerySchema,
  videoCreateSchema,
  videoDetailSchema,
  videoSchema,
  videoTranslateResultSchema,
  videosQuerySchema,
  type DictationCheckInput,
  type DictationItemsQuery,
  type ImpromptuDrawInput,
  type PronunciationScoreInput,
  type ShadowingScoreInput,
  type VideoCreateInput,
  type SpeakingTasksQuery,
  type VideosQuery,
} from '@allingo/schemas';
import { CurrentUser, type AuthUser } from '../../../shared/auth/auth.guard.js';
import { RateLimit } from '../../../shared/http/rate-limit.js';
import { ApiZod, ZodBody, ZodParams, ZodQuery } from '../../../shared/http/zod.js';
import { UserVideosService } from '../../catalog/index.js';
import { DictationService } from './dictation.service.js';
import { ShadowingService } from './shadowing.service.js';
import { SpeakingTasksService } from './speaking-tasks.service.js';

const programParam = z.object({ program: programCodeSchema });
const questionParam = z.object({ questionId: z.uuid() });
const videoParam = z.object({ videoId: z.uuid() });

const localeOf = (h?: string) => {
  const l = (h ?? '').slice(0, 2).toLowerCase();
  return (LOCALES as readonly string[]).includes(l) ? l : 'vi';
};

/** C5/C6 – đề Speaking, bộ câu shadowing + chấm phát âm, chép chính tả (docs/spec/allingo-openapi.yaml v1.1 – tag Speech/Grading) */
@ApiTags('Speech')
@Controller()
export class SpeechPracticeController {
  constructor(
    private readonly tasks: SpeakingTasksService,
    private readonly shadowing: ShadowingService,
    private readonly dictation: DictationService,
    private readonly userVideos: UserVideosService,
  ) {}

  @Get('programs/:program/speaking-tasks')
  @ApiZod({ query: speakingTasksQuerySchema, responses: { 200: pageSchema(speakingTaskSchema) } })
  listTasks(@CurrentUser() user: AuthUser, @ZodParams(programParam) p: z.infer<typeof programParam>, @ZodQuery(speakingTasksQuerySchema) q: SpeakingTasksQuery) {
    return this.tasks.list(user.id, p.program, q);
  }

  @Get('speaking-tasks/:questionId')
  @ApiZod({ responses: { 200: speakingTaskSchema, 404: 'empty' } })
  getTask(@CurrentUser() user: AuthUser, @ZodParams(questionParam) p: z.infer<typeof questionParam>) {
    return this.tasks.get(user.id, p.questionId);
  }

  /** Đợt 1 – quay đề Speaking ngẫu hứng (tag Grading theo spec); không tốn credit/quota – chấm khi nộp kind = impromptu */
  @ApiTags('Grading')
  @Post('impromptu/draw')
  @HttpCode(200)
  @ApiZod({ body: impromptuDrawSchema, responses: { 200: impromptuPromptSchema, 400: 'empty', 404: 'empty' } })
  draw(@CurrentUser() user: AuthUser, @ZodBody(impromptuDrawSchema) body: ImpromptuDrawInput) {
    return this.tasks.draw(user.id, body);
  }

  /** Đợt 1 – dán link YouTube + phụ đề có mốc → bộ câu của tôi (nháp, chỉ mình thấy); 201 kèm câu */
  @Post('videos')
  @HttpCode(201)
  @ApiZod({ body: videoCreateSchema, responses: { 201: videoDetailSchema, 400: 'empty', 409: 'empty', 422: 'empty' } })
  async createVideo(@CurrentUser() user: AuthUser, @ZodBody(videoCreateSchema) body: VideoCreateInput, @Headers('accept-language') lang?: string) {
    const id = await this.userVideos.create(user.id, body);
    return this.shadowing.getSet(user.id, id, localeOf(lang));
  }

  /** Đợt 1 – dịch phụ đề sang ngôn ngữ giải thích của người học (job; bản dịch dùng chung) */
  @Post('videos/:videoId/translate')
  @HttpCode(202)
  @ApiZod({ responses: { 202: videoTranslateResultSchema, 402: 'empty', 404: 'empty', 429: 'empty' } })
  translateVideo(@CurrentUser() user: AuthUser, @ZodParams(videoParam) p: z.infer<typeof videoParam>) {
    return this.userVideos.requestTranslate(user.id, p.videoId);
  }

  @Get('videos')
  @ApiZod({ query: videosQuerySchema, responses: { 200: pageSchema(videoSchema) } })
  videos(@CurrentUser() user: AuthUser, @ZodQuery(videosQuerySchema) q: VideosQuery) {
    return this.shadowing.listSets(user.id, q);
  }

  @Get('videos/:videoId')
  @ApiZod({ responses: { 200: videoDetailSchema, 404: 'empty' } })
  video(@CurrentUser() user: AuthUser, @ZodParams(videoParam) p: z.infer<typeof videoParam>, @Headers('accept-language') lang?: string) {
    return this.shadowing.getSet(user.id, p.videoId, localeOf(lang));
  }

  @Post('shadowing/score')
  @RateLimit('explain')
  @HttpCode(200)
  @ApiZod({ body: shadowingScoreInputSchema, responses: { 200: shadowingScoreSchema, 400: 'empty', 402: 'empty', 403: 'empty', 404: 'empty', 409: 'empty', 429: 'empty' } })
  scoreShadowing(@CurrentUser() user: AuthUser, @ZodBody(shadowingScoreInputSchema) body: ShadowingScoreInput) {
    return this.shadowing.scoreSentence(user, body);
  }

  @Post('pronunciation/score')
  @RateLimit('explain')
  @HttpCode(200)
  @ApiZod({ body: pronunciationScoreInputSchema, responses: { 200: pronunciationScoreSchema, 400: 'empty', 403: 'empty', 404: 'empty', 409: 'empty', 429: 'empty' } })
  scorePronunciation(@CurrentUser() user: AuthUser, @ZodBody(pronunciationScoreInputSchema) body: PronunciationScoreInput) {
    return this.shadowing.scoreReference(user, body);
  }

  @Get('programs/:program/dictation-items')
  @ApiZod({ query: dictationItemsQuerySchema, responses: { 200: z.object({ data: z.array(dictationItemSchema) }) } })
  dictationItems(@ZodParams(programParam) p: z.infer<typeof programParam>, @ZodQuery(dictationItemsQuerySchema) q: DictationItemsQuery) {
    return this.dictation.items(p.program, q);
  }

  @Post('dictation/check')
  @RateLimit('dictionary_ai')
  @HttpCode(200)
  @ApiZod({ body: dictationCheckInputSchema, responses: { 200: dictationResultSchema, 400: 'empty', 404: 'empty' } })
  dictationCheck(@ZodBody(dictationCheckInputSchema) body: DictationCheckInput) {
    return this.dictation.check(body);
  }
}
