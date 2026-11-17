import { Module } from '@nestjs/common';
import { AiGatewayModule } from '../ai-gateway/core/ai-gateway.module.js';
import { BillingModule } from '../billing/index.js';
import { CatalogModule } from '../catalog/index.js';
import { GradingModule } from '../grading/index.js';
import { IamModule } from '../iam/index.js';
import { IdempotencyService } from '../../shared/http/idempotency.js';
import { AttemptsController } from './attempts.controller.js';
import { AttemptsService } from './attempts.service.js';
import { AttemptDiagnosisController } from './attempt-diagnosis.controller.js';
import { AttemptDiagnosisService } from './attempt-diagnosis.service.js';
import { AttemptInsightsService } from './attempt-insights.service.js';
import { NotesController } from './notes.controller.js';
import { NotesService } from './notes.service.js';
import { ToeicSwService } from './toeic-sw.service.js';
import { IeltsFullService } from './ielts-full.service.js';

@Module({
  imports: [CatalogModule, BillingModule, AiGatewayModule, IamModule, GradingModule],
  controllers: [AttemptsController, AttemptDiagnosisController, NotesController],
  providers: [AttemptsService, IdempotencyService, AttemptDiagnosisService, AttemptInsightsService, NotesService, ToeicSwService, IeltsFullService],
  exports: [AttemptsService, AttemptDiagnosisService, AttemptInsightsService, NotesService],
})
export class TestEngineModule {}
