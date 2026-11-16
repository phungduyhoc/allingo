import { Module } from '@nestjs/common';
import { IdempotencyService } from '../../shared/http/idempotency.js';
import { AiGatewayModule } from '../ai-gateway/index.js';
import { BillingModule } from '../billing/index.js';
import { CatalogModule } from '../catalog/index.js';
import { IamModule } from '../iam/index.js';
import { SpeechModule } from '../speech/index.js';
import { SubmissionsController } from './submissions.controller.js';
import { SubmissionsService } from './submissions.service.js';
import { UploadsController } from './uploads.controller.js';
import { UploadsService } from './uploads.service.js';
import { PhrasingService } from './writing/phrasing.service.js';
import { WritingGraderService } from './writing/writing-grader.service.js';
import { WritingTasksService } from './writing/writing-tasks.service.js';

/**
 * Module grading – Sprint 2: tải lên trực tiếp (`POST /uploads/presign`). C4: Writing – đề (`/programs/{p}/writing-tasks`),
 * bài nộp (`/submissions`, job `grade.writing`), Upgrade your phrasing. Speaking (grade.speaking) ở C5 – xem README.md.
 */
@Module({
  imports: [BillingModule, SpeechModule, CatalogModule, AiGatewayModule, IamModule],
  controllers: [UploadsController, SubmissionsController],
  providers: [UploadsService, IdempotencyService, SubmissionsService, WritingTasksService, WritingGraderService, PhrasingService],
  exports: [UploadsService, SubmissionsService],
})
export class GradingModule {}
