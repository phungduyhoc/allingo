import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module.js';
import { DbModule } from '../shared/db/db.module.js';
import { RedisModule } from '../shared/cache/redis.module.js';
import { ConfigBusModule } from '../shared/cache/config-bus.js';
import { QueueModule } from '../shared/queue/queue.module.js';
import { JobsModule } from '../shared/queue/jobs.service.js';
import { ClockModule } from '../shared/clock/clock.module.js';
import { StorageModule } from '../shared/storage/storage.module.js';
import { EventsModule } from '../shared/events/outbox.service.js';
import { NotifyModule } from '../shared/notify/mailer.service.js';
import { SharedAuthModule } from '../shared/auth/auth.module.js';
import { RealtimeModule } from '../shared/realtime/realtime.gateway.js';
import { ExamModeModule } from '../shared/exam/exam-mode.js';
import { IamModule } from '../modules/iam/index.js';
import { CatalogModule } from '../modules/catalog/index.js';
import { BillingModule } from '../modules/billing/index.js';
import { AiGatewayModule } from '../modules/ai-gateway/index.js';
import { TestEngineModule } from '../modules/test-engine/index.js';
import { LearningModule } from '../modules/learning/index.js';
import { SpeechModule } from '../modules/speech/index.js';

/**
 * Đợt 5 (ADR-0049) – Nest context cho tiến trình agent giọng nói (`src/voice-agent.ts`): chỉ các module cần cho VoiceSessionsService
 * (phiên, prompt registry qua AiGateway, quota, outbox) – không chạy BullMQ worker, không mở HTTP.
 */
@Module({
  imports: [
    ConfigModule,
    DbModule,
    RedisModule,
    ConfigBusModule,
    QueueModule,
    JobsModule,
    ClockModule,
    StorageModule,
    EventsModule,
    NotifyModule,
    SharedAuthModule,
    ExamModeModule,
    RealtimeModule,
    IamModule,
    CatalogModule,
    BillingModule,
    AiGatewayModule,
    SpeechModule,
    TestEngineModule,
    LearningModule,
  ],
})
export class VoiceAgentModule {}
