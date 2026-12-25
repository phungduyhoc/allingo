import { Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { lessonDetailSchema, lessonListQuerySchema, lessonStepCompleteSchema, lessonStepResultSchema, lessonSummarySchema, pageSchema, type LessonStepCompleteInput } from '@allingo/schemas';
import { CurrentUser, Public, type AuthedRequest, type AuthUser } from '../../shared/auth/auth.guard.js';
import { ExamLocked } from '../../shared/exam/exam-mode.js';
import { ApiZod, ZodBody, ZodParams, ZodQuery } from '../../shared/http/zod.js';
import { LessonsService } from './lessons.service.js';

const lessonParam = z.object({ lessonId: z.uuid() });
const stepParam = z.object({ lessonId: z.uuid(), stepNo: z.coerce.number().int().min(1).max(200) });

/**
 * Đợt 1 – bài học từng bước (tag Catalog theo spec). Chuyển từ CatalogController sang learning để ghép tiến độ người học
 * (`learn.lesson_progress`) – cùng lý do GET /vocab/lists ở S10. Đọc công khai: có phiên → tiến độ + khoá theo gói.
 */
@ApiTags('Catalog')
@Controller()
export class LessonsController {
  constructor(private readonly lessons: LessonsService) {}

  @Public()
  @Get('lessons')
  @ApiZod({ query: lessonListQuerySchema, responses: { 200: pageSchema(lessonSummarySchema) } })
  list(@Req() req: AuthedRequest, @ZodQuery(lessonListQuerySchema) q: z.infer<typeof lessonListQuerySchema>) {
    return this.lessons.list(req.user?.id ?? null, q);
  }

  @Public()
  @Get('lessons/:lessonId')
  @ApiZod({ responses: { 200: lessonDetailSchema, 404: 'empty' } })
  detail(@Req() req: AuthedRequest, @ZodParams(lessonParam) p: z.infer<typeof lessonParam>) {
    return this.lessons.detail(req.user?.id ?? null, p.lessonId);
  }

  /** Bước check trả đáp án + giải thích → khoá khi đang thi Exam Mode (CLAUDE.md §5.8, A310) */
  @Post('lessons/:lessonId/steps/:stepNo/complete')
  @HttpCode(200)
  @ExamLocked()
  @ApiZod({ body: lessonStepCompleteSchema, responses: { 200: lessonStepResultSchema, 400: 'empty', 403: 'empty', 404: 'empty', 409: 'empty' } })
  complete(@CurrentUser() user: AuthUser, @ZodParams(stepParam) p: z.infer<typeof stepParam>, @ZodBody(lessonStepCompleteSchema) body: LessonStepCompleteInput) {
    return this.lessons.completeStep(user.id, p.lessonId, p.stepNo, body);
  }
}
