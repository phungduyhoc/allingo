import { Module } from '@nestjs/common';
import { IdempotencyService } from '../../shared/http/idempotency.js';
import { AiGatewayModule } from '../ai-gateway/index.js';
import { BillingModule } from '../billing/index.js';
import { CatalogModule } from '../catalog/index.js';
import { IamModule } from '../iam/index.js';
import { SpeechModule } from '../speech/index.js';
import { DictationService } from './speaking/dictation.service.js';
import { ShadowingService } from './speaking/shadowing.service.js';
import { SpeakingGraderService } from './speaking/speaking-grader.service.js';
import { SpeakingTasksService } from './speaking/speaking-tasks.service.js';
import { SpeechPracticeController } from './speaking/speech-practice.controller.js';
import { SubmissionsController } from './submissions.controller.js';
import { SubmissionsService } from './submissions.service.js';
import { UploadsController } from './uploads.controller.js';
import { UploadsService } from './uploads.service.js';
import { AttemptGradingService } from './attempt-grading.service.js';
import { PhrasingService } from './writing/phrasing.service.js';
import { WritingGraderService } from './writing/writing-grader.service.js';
import { WritingTasksService } from './writing/writing-tasks.service.js';

/**
 * Module grading – Sprint 2: tải lên trực tiếp (`POST /uploads/presign`). C4: Writing – đề, bài nộp (job `grade.writing`), Upgrade
 * your phrasing. C5/C6: Speaking (job `grade.speaking`: STT + phát âm + grade_speaking_*), shadowing/chấm phát âm, chép chính tả.
 */
@Module({
  imports: [BillingModule, SpeechModule, CatalogModule, AiGatewayModule, IamModule],
  controllers: [UploadsController, SubmissionsController, SpeechPracticeController],
  providers: [UploadsService, IdempotencyService, SubmissionsService, AttemptGradingService, WritingTasksService, WritingGraderService, PhrasingService, SpeakingTasksService, SpeakingGraderService, ShadowingService, DictationService],
  exports: [UploadsService, SubmissionsService, AttemptGradingService],
})
export class GradingModule {}
