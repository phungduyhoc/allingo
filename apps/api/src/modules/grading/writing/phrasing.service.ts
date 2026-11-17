import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { schema } from '@allingo/db';
import {
  sentenceAround,
  type PhrasingFixInput,
  type PhrasingFixOutput,
  type UpgradePhrasingOutput,
} from '@allingo/schemas';
import { DbService } from '../../../shared/db/db.module.js';
import { ExamModeService } from '../../../shared/exam/exam-mode.js';
import {
  AppError,
  FeatureDisabled,
  InsufficientCredits,
  NotFound,
  ValidationFailed,
} from '../../../shared/http/errors.js';
import { AiGatewayService, AiTaskFailedError } from '../../ai-gateway/index.js';
import { CreditService, FeatureFlagService, FeatureGateService } from '../../billing/index.js';
import { UsersService } from '../../iam/index.js';
import { PHRASING_REVEAL_AFTER, WRITING_FLAG } from '../submissions.service.js';
import type { StoredError } from './writing-result.js';

const { learnSubmissions, learnGradingResults, learnPhrasingFixes } = schema;

/**
 * C4 – "Upgrade your phrasing" (POST /grading-results/{id}/phrasing-fixes): người học tự viết lại câu chứa một lỗi đã đánh dấu,
 * AI (upgrade_phrasing) chấm fixed/partly/not_yet. Đồng bộ (route p95 < 3 s). Khoá Exam Mode như mọi trợ giúp (§5.8); gate
 * `phrasing_fix` (quyền grade_writing + quota ngày + credit). Bản sửa gợi ý chỉ lộ khi fixed hoặc từ lần thứ PHRASING_REVEAL_AFTER
 * (quy tắc server – không dựa vào cờ reveal_suggestion của model).
 */
@Injectable()
export class PhrasingService {
  constructor(
    private readonly dbs: DbService,
    private readonly gateway: AiGatewayService,
    private readonly gate: FeatureGateService,
    private readonly credits: CreditService,
    private readonly flags: FeatureFlagService,
    private readonly exam: ExamModeService,
    private readonly users: UsersService,
  ) {}

  async fix(userId: string, resultId: string, input: PhrasingFixInput): Promise<PhrasingFixOutput> {
    const [row] = await this.dbs.db
      .select({
        result: learnGradingResults,
        sub: {
          userId: learnSubmissions.userId,
          program: learnSubmissions.programCode,
          text: learnSubmissions.textBody,
        },
      })
      .from(learnGradingResults)
      .innerJoin(learnSubmissions, eq(learnSubmissions.id, learnGradingResults.submissionId))
      .where(eq(learnGradingResults.id, resultId))
      .limit(1);
    if (!row || row.sub.userId !== userId) throw new NotFound('grading_result', resultId);
    const program = row.sub.program;
    if (!(await this.flags.isEnabled(WRITING_FLAG, { userId, program }))) throw new FeatureDisabled(WRITING_FLAG);
    await this.exam.assertNotInExam(userId);
    const errors = (Array.isArray(row.result.errors) ? row.result.errors : []) as StoredError[];
    const err = errors.find((e) => e.index === input.error_index);
    if (!err)
      throw new ValidationFailed({
        reason: 'invalid_error_index',
        issues: [{ path: 'error_index', message: `No error with index ${input.error_index}` }],
      });
    const text = row.sub.text ?? '';
    if (!text) throw new NotFound('submission_text', resultId);

    const [{ n: before } = { n: 0 }] = await this.dbs.db
      .select({ n: sql<number>`count(*)::int` })
      .from(learnPhrasingFixes)
      .where(
        and(eq(learnPhrasingFixes.gradingResultId, resultId), eq(learnPhrasingFixes.errorIndex, input.error_index)),
      );

    await this.gate.check(userId, program, 'phrasing_fix');
    const cost = await this.gateway.estimateCredits('upgrade_phrasing', program);
    const balance = await this.credits.balance(userId);
    if (balance < cost) throw new InsufficientCredits({ required: cost, balance });
    const ticket = await this.gate.consume(userId, program, 'phrasing_fix');

    const locale = (await this.users.findById(userId))?.explainLocale ?? 'vi';
    const original = err.span ? sentenceAround(text, err.span) : err.quote;
    let out: UpgradePhrasingOutput;
    try {
      const r = await this.gateway.runTask<UpgradePhrasingOutput>(
        {
          taskCode: 'upgrade_phrasing',
          userId,
          locale,
          program,
          variables: {
            error_type: err.type,
            error_explanation: err.explanation,
            attempts_so_far: before,
            original_sentence: original,
            hidden_suggestion: err.correction,
            user_rewrite: input.user_rewrite,
          },
          inputRef: { grading_result_id: resultId, error_index: input.error_index },
        },
        async (tx, res) => {
          await tx
            .insert(learnPhrasingFixes)
            .values({
              gradingResultId: resultId,
              errorIndex: input.error_index,
              userRewrite: input.user_rewrite,
              verdict: res.data.verdict,
              aiNote: res.data.note,
            });
        },
      );
      out = r.data;
    } catch (e) {
      await ticket.release();
      if (e instanceof AiTaskFailedError)
        throw new AppError('internal', 'AI could not check the rewrite, please try again', 503, {
          reason: e.reason === 'timeout' ? 'ai_timeout' : 'ai_failed',
          retry_after_sec: 5,
        });
      throw e;
    }
    const attempts = before + 1;
    const revealed = out.verdict === 'fixed' || attempts >= PHRASING_REVEAL_AFTER;
    return {
      verdict: out.verdict,
      note: out.note,
      remaining_issue: out.remaining_issue ?? null,
      suggestion: revealed ? err.correction : null,
      attempts,
      remaining_today: ticket.quota?.remaining ?? null,
    };
  }
}
