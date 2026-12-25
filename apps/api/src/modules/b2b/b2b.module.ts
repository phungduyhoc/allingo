import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/index.js';
import { CatalogModule } from '../catalog/index.js';
import { TestEngineModule } from '../test-engine/index.js';
import { GrowthModule } from '../growth/index.js';
import { IamModule } from '../iam/index.js';
import { AdminOrgsService } from './admin-orgs.service.js';
import { AssignmentsService } from './assignments.service.js';
import { B2bAdminController, B2bController } from './b2b.controller.js';
import { InvitesService } from './invites.service.js';
import { OrgAccessService } from './org-access.service.js';
import { OrgsService } from './orgs.service.js';
import { OrgQuotesService } from './quotes.service.js';

/** Đợt 3 – B2B: tổ chức, thành viên + lời mời, lớp, ghế, quỹ credit (ADR-0045); RLS theo org_id với withRls() */
@Module({
  imports: [BillingModule, IamModule, GrowthModule, CatalogModule, TestEngineModule],
  controllers: [B2bController, B2bAdminController],
  providers: [OrgAccessService, OrgsService, InvitesService, AdminOrgsService, AssignmentsService, OrgQuotesService],
  exports: [OrgAccessService, OrgsService],
})
export class B2bModule {}
