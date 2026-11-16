import { Controller, Get, Headers, HttpCode, Post } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  mySubmissionsQuerySchema,
  pageSchema,
  phrasingFixInputSchema,
  phrasingFixOutputSchema,
  programCodeSchema,
  submissionCreateSchema,
  submissionRedoSchema,
  submissionSchema,
  writingTaskSchema,
  writingTasksQuerySchema,
  type MySubmissionsQuery,
  type PhrasingFixInput,
  type SubmissionCreate,
  type SubmissionRedo,
  type WritingTasksQuery,
} from '@allingo/schemas';
import { CurrentUser, type AuthUser } from '../../shared/auth/auth.guard.js';
import { RateLimit } from '../../shared/http/rate-limit.js';
import { ApiZod, ZodBody, ZodParams, ZodQuery } from '../../shared/http/zod.js';
import { SubmissionsService } from './submissions.service.js';
import { PhrasingService } from './writing/phrasing.service.js';
import { WritingTasksService } from './writing/writing-tasks.service.js';

const programParam = z.object({ program: programCodeSchema });
const questionParam = z.object({ questionId: z.uuid() });
const submissionParam = z.object({ submissionId: z.uuid() });
const resultParam = z.object({ resultId: z.uuid() });

/** C4 – Writing: đề, nộp/làm lại/xem bài, lịch sử, Upgrade your phrasing (docs/spec/allingo-openapi.yaml v1.1 – tag Grading) */
@ApiTags('Grading')
@Controller()
export class SubmissionsController {
  constructor(
    private readonly submissions: SubmissionsService,
    private readonly tasks: WritingTasksService,
    private readonly phrasing: PhrasingService,
  ) {}

  @Get('programs/:program/writing-tasks')
  @ApiZod({ query: writingTasksQuerySchema, responses: { 200: pageSchema(writingTaskSchema) } })
  listTasks(@CurrentUser() user: AuthUser, @ZodParams(programParam) p: z.infer<typeof programParam>, @ZodQuery(writingTasksQuerySchema) q: WritingTasksQuery) {
    return this.tasks.list(user.id, p.program, q);
  }

  @Get('writing-tasks/:questionId')
  @ApiZod({ responses: { 200: writingTaskSchema, 404: 'empty' } })
  getTask(@CurrentUser() user: AuthUser, @ZodParams(questionParam) p: z.infer<typeof questionParam>) {
    return this.tasks.get(user.id, p.questionId);
  }

  @Post('submissions')
  @RateLimit('submit')
  @HttpCode(202)
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiZod({ body: submissionCreateSchema, responses: { 202: submissionSchema, 400: 'empty', 402: 'empty', 403: 'empty', 404: 'empty', 409: 'empty', 429: 'empty' } })
  create(@CurrentUser() user: AuthUser, @ZodBody(submissionCreateSchema) body: SubmissionCreate, @Headers('idempotency-key') idem?: string) {
    return this.submissions.create(user, body, idem);
  }

  @Get('submissions/:submissionId')
  @ApiZod({ responses: { 200: submissionSchema, 404: 'empty' } })
  get(@CurrentUser() user: AuthUser, @ZodParams(submissionParam) p: z.infer<typeof submissionParam>) {
    return this.submissions.get(user.id, p.submissionId);
  }

  @Post('submissions/:submissionId/redo')
  @RateLimit('submit')
  @HttpCode(202)
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiZod({ body: submissionRedoSchema, responses: { 202: submissionSchema, 400: 'empty', 402: 'empty', 403: 'empty', 404: 'empty', 429: 'empty' } })
  redo(@CurrentUser() user: AuthUser, @ZodParams(submissionParam) p: z.infer<typeof submissionParam>, @ZodBody(submissionRedoSchema) body: SubmissionRedo, @Headers('idempotency-key') idem?: string) {
    return this.submissions.redo(user, p.submissionId, body, idem);
  }

  @Get('me/submissions')
  @ApiZod({ query: mySubmissionsQuerySchema, responses: { 200: pageSchema(submissionSchema) } })
  mine(@CurrentUser() user: AuthUser, @ZodQuery(mySubmissionsQuerySchema) q: MySubmissionsQuery) {
    return this.submissions.list(user.id, q);
  }

  @Post('grading-results/:resultId/phrasing-fixes')
  @RateLimit('explain')
  @HttpCode(200)
  @ApiZod({ body: phrasingFixInputSchema, responses: { 200: phrasingFixOutputSchema, 400: 'empty', 402: 'empty', 403: 'empty', 404: 'empty', 429: 'empty' } })
  fix(@CurrentUser() user: AuthUser, @ZodParams(resultParam) p: z.infer<typeof resultParam>, @ZodBody(phrasingFixInputSchema) body: PhrasingFixInput) {
    return this.phrasing.fix(user.id, p.resultId, body);
  }
}
