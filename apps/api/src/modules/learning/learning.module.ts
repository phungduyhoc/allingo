import { Module } from '@nestjs/common';
import { ENV } from '../../config/env.js';
import { BillingModule } from '../billing/index.js';
import { CatalogModule } from '../catalog/index.js';
import { IamModule } from '../iam/index.js';
import { TestEngineModule } from '../test-engine/index.js';
import { AiGatewayModule } from '../ai-gateway/index.js';
import { LearningController } from './learning.controller.js';
import { AttemptSummaryService } from './attempt-summary.service.js';
import { SrsService } from './srs.service.js';
import { VocabController } from './vocab.controller.js';
import { ThreadsService } from './tutor/threads.service.js';
import { TutorController } from './tutor/tutor.controller.js';
import { GamificationService } from './gamification/gamification.service.js';
import { PlanService } from './plan/plan.service.js';
import { PlanAdjustService } from './plan/plan-adjust.service.js';
import { PlanController } from './plan/plan.controller.js';
import { DiagnosticService } from './diagnostic/diagnostic.service.js';
import { DiagnosticController } from './diagnostic/diagnostic.controller.js';
import { LearningJobsService } from './learning-jobs.service.js';
import { ErrorLogService } from './errors/error-log.service.js';
import { ErrorsController } from './errors/errors.controller.js';
import { ForecastService } from './forecast/forecast.service.js';
import { LessonsController } from './lessons.controller.js';
import { LessonsService } from './lessons.service.js';
import { createVoiceRoomProvider, VOICE_ROOM_PROVIDER } from './voice/livekit.js';
import { LivekitWebhookController, MeVoiceSessionsController, VoiceRealtimeController } from './voice/voice.controller.js';
import { VoiceSessionsService } from './voice/voice-sessions.service.js';

/**
 * learning: tiến bộ, tóm tắt (S5), gia sư AI /ai/threads* + tra từ & thẻ SRS (S6), S9: bài chẩn đoán thích ứng, lộ trình tuần
 * (PlanGenerator @allingo/planner), check-in + plan_adjust, streak/XP/huy hiệu; S10: ôn tập FSRS-5 + bộ từ, sổ lỗi (outbox attempt.graded),
 * dự báo điểm v0. Đợt 1: bài học từng bước (GET /lessons*, POST /lessons/{id}/steps/{n}/complete). Đợt 5: voice realtime (ADR-0049 –
 * /ai/realtime/*, /me/voice-sessions, /webhooks/livekit; agent ở src/voice-agent.ts).
 */
@Module({
  imports: [IamModule, TestEngineModule, AiGatewayModule, CatalogModule, BillingModule],
  controllers: [LearningController, TutorController, VocabController, PlanController, DiagnosticController, ErrorsController, LessonsController, VoiceRealtimeController, MeVoiceSessionsController, LivekitWebhookController],
  providers: [AttemptSummaryService, ThreadsService, SrsService, GamificationService, PlanService, PlanAdjustService, DiagnosticService, LearningJobsService, ErrorLogService, ForecastService, LessonsService, VoiceSessionsService, { provide: VOICE_ROOM_PROVIDER, inject: [ENV], useFactory: createVoiceRoomProvider }],
  exports: [AttemptSummaryService, ThreadsService, SrsService, GamificationService, PlanService, PlanAdjustService, DiagnosticService, LearningJobsService, ErrorLogService, ForecastService, VoiceSessionsService, VOICE_ROOM_PROVIDER],
})
export class LearningModule {}
