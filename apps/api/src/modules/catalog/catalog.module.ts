import { Module } from '@nestjs/common';
import { UserVideosService } from './user-videos.service.js';
import { YoutubeMetadataService } from './youtube-metadata.service.js';
import { AiGatewayModule } from '../ai-gateway/core/ai-gateway.module.js';
import { BillingModule } from '../billing/index.js';
import { IamModule } from '../iam/index.js';
import { SpeechModule } from '../speech/index.js';
import { DictionaryService } from './dictionary.service.js';
import { AdminContentController } from './admin-content.controller.js';
import { AdminTestSetsController } from './admin-test-sets.controller.js';
import { CatalogController } from './catalog.controller.js';
import { CatalogQueryService } from './catalog-query.service.js';
import { ContentAiCheckService } from './content-ai-check.service.js';
import { ContentGenerationService } from './content-generation.service.js';
import { ContentPublishService } from './content-publish.service.js';
import { ContentWorkflowService } from './content-workflow.service.js';
import { InternalContentController, InternalTokenGuardFactory } from './internal-content.controller.js';
import { MiniTestService } from './mini-test.service.js';
import { SearchService } from './search/search.service.js';
import { ContentReportsController, InternalContentReportsController } from './content-reports.controller.js';
import { ContentReportsService } from './content-reports.service.js';
import { QuestionStatsService } from './question-stats.service.js';
import { ContentDedupService } from './content-dedup.service.js';
import { ContentPassageService } from './content-passage.service.js';
import { ContentReviewQueueService } from './content-review-queue.service.js';
import { ContentImportService } from './content-import.service.js';
import { ContentDraftTestService } from './content-draft-test.service.js';

@Module({
  imports: [BillingModule, AiGatewayModule, IamModule, SpeechModule],
  controllers: [CatalogController, InternalContentController, AdminContentController, AdminTestSetsController, ContentReportsController, InternalContentReportsController],
  providers: [
    CatalogQueryService,
    YoutubeMetadataService,
    UserVideosService,
    ContentPublishService,
    ContentWorkflowService,
    ContentAiCheckService,
    ContentGenerationService,
    SearchService,
    InternalTokenGuardFactory,
    MiniTestService,
    DictionaryService,
    ContentReportsService,
    QuestionStatsService,
    // B2/B5: lọc trùng, passage nhiều đoạn, hàng chờ duyệt, nhập Excel, AI soạn đề nháp
    ContentDedupService,
    ContentPassageService,
    ContentReviewQueueService,
    ContentImportService,
    ContentDraftTestService,
  ],
  exports: [UserVideosService, CatalogQueryService, ContentPublishService, ContentWorkflowService, ContentGenerationService, SearchService, MiniTestService, DictionaryService, ContentReportsService, QuestionStatsService, ContentDedupService, ContentImportService, ContentDraftTestService, ContentReviewQueueService],
})
export class CatalogModule {}
