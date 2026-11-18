import { Controller, Delete, Get, HttpCode, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  adminOrgSchema,
  adminOrgSeatsSchema,
  adminConfirmTransferResultSchema,
  adminConfirmTransferSchema,
  b2bQuoteAcceptSchema,
  b2bQuoteCreateSchema,
  b2bQuoteSchema,
  type AdminConfirmTransferInput,
  type B2BQuoteAcceptInput,
  type B2BQuoteCreateInput,
  assignmentInputSchema,
  assignmentSchema,
  classReportCsv,
  classReportQuerySchema,
  classReportSchema,
  myAssignmentSchema,
  myAssignmentsQuerySchema,
  type AssignmentInput,
  adminOrgsQuerySchema,
  classInputSchema,
  classMembersInviteSchema,
  classPatchSchema,
  classSchema,
  inviteResultSchema,
  myOrgSchema,
  orgCreditAllocateResultSchema,
  orgCreditAllocateSchema,
  organizationInputSchema,
  organizationPatchSchema,
  organizationSchema,
  orgInvitePublicSchema,
  orgInviteSchema,
  orgInvitesQuerySchema,
  orgMemberSchema,
  orgMembersQuerySchema,
  orgStaffInviteSchema,
  pageQuerySchema,
  type AdminOrgSeats,
  type ClassInput,
  type ClassPatch,
  type OrganizationInput,
  type OrganizationPatch,
} from '@allingo/schemas';
import { CurrentUser, Roles, type AuthUser } from '../../shared/auth/auth.guard.js';
import { ApiZod, ZodBody, ZodParams, ZodQuery } from '../../shared/http/zod.js';
import { AdminOrgsService } from './admin-orgs.service.js';
import { AssignmentsService } from './assignments.service.js';
import { InvitesService } from './invites.service.js';
import { OrgsService } from './orgs.service.js';
import { OrgQuotesService } from './quotes.service.js';

const meta = (req: FastifyRequest) => ({ ip: req.ip ?? null, userAgent: req.headers['user-agent'] ?? null });
const page = <T extends z.ZodType>(item: T) => z.object({ data: z.array(item), next_cursor: z.string().nullable() });
const orgParam = z.object({ orgId: z.uuid() });
const classParam = z.object({ classId: z.uuid() });
const memberParam = z.object({ orgId: z.uuid(), userId: z.uuid() });
const inviteParam = z.object({ orgId: z.uuid(), inviteId: z.uuid() });
const tokenParam = z.object({ token: z.string().min(20).max(200) });
const orgQuoteParam = z.object({ orgId: z.uuid(), quoteId: z.uuid() });
const quoteParam = z.object({ quoteId: z.uuid() });
const orderParam = z.object({ orderId: z.uuid() });

/** Đợt 3 – B2B: tổ chức, thành viên + lời mời, lớp, quỹ credit (ADR-0045). Quyền theo vai trò trong tổ chức – kiểm ở service */
@ApiTags('B2B')
@Controller()
export class B2bController {
  constructor(
    private readonly orgs: OrgsService,
    private readonly invites: InvitesService,
    private readonly assignments: AssignmentsService,
    private readonly quotes: OrgQuotesService,
  ) {}

  @Get('classes/:classId/assignments')
  @ApiZod({ query: pageQuerySchema, responses: { 200: page(assignmentSchema), 403: 'empty', 404: 'empty' } })
  listAssignments(@CurrentUser() user: AuthUser, @ZodParams(classParam) p: z.infer<typeof classParam>, @ZodQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.assignments.listForClass(user, p.classId, q);
  }

  @Post('classes/:classId/assignments')
  @ApiZod({ body: assignmentInputSchema, responses: { 201: assignmentSchema, 400: 'empty', 403: 'empty', 404: 'empty' } })
  createAssignment(@CurrentUser() user: AuthUser, @ZodParams(classParam) p: z.infer<typeof classParam>, @ZodBody(assignmentInputSchema) body: AssignmentInput, @Req() req: FastifyRequest) {
    return this.assignments.create(user, p.classId, body, meta(req));
  }

  /** Báo cáo lớp; `format=csv` → tải tệp (UTF-8 có BOM) */
  @Get('classes/:classId/report')
  @ApiZod({ query: classReportQuerySchema, responses: { 200: classReportSchema, 400: 'empty', 403: 'empty', 404: 'empty' } })
  async report(@CurrentUser() user: AuthUser, @ZodParams(classParam) p: z.infer<typeof classParam>, @ZodQuery(classReportQuerySchema) q: z.infer<typeof classReportQuerySchema>, @Res({ passthrough: true }) reply: FastifyReply) {
    const r = await this.assignments.report(user, p.classId, q);
    if (q.format === 'csv') {
      void reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="class-report-${r.from}-${r.to}.csv"`).header('cache-control', 'no-store');
      return classReportCsv(r);
    }
    return r;
  }

  @Get('me/assignments')
  @ApiZod({ query: myAssignmentsQuerySchema, responses: { 200: page(myAssignmentSchema), 401: 'empty' } })
  myAssignments(@CurrentUser() user: AuthUser, @ZodQuery(myAssignmentsQuerySchema) q: z.infer<typeof myAssignmentsQuerySchema>) {
    return this.assignments.mine(user, q);
  }

  @Post('orgs')
  @ApiZod({ body: organizationInputSchema, responses: { 201: organizationSchema, 400: 'empty', 401: 'empty', 403: 'empty', 409: 'empty' } })
  create(@CurrentUser() user: AuthUser, @ZodBody(organizationInputSchema) body: OrganizationInput, @Req() req: FastifyRequest) {
    return this.orgs.create(user, body, meta(req));
  }

  @Get('me/orgs')
  @ApiZod({ responses: { 200: z.object({ data: z.array(myOrgSchema) }), 401: 'empty' } })
  mine(@CurrentUser() user: AuthUser) {
    return this.orgs.mine(user);
  }

  @Get('orgs/:orgId')
  @ApiZod({ responses: { 200: organizationSchema, 403: 'empty', 404: 'empty' } })
  get(@CurrentUser() user: AuthUser, @ZodParams(orgParam) p: z.infer<typeof orgParam>) {
    return this.orgs.get(user, p.orgId);
  }

  @Patch('orgs/:orgId')
  @ApiZod({ body: organizationPatchSchema, responses: { 200: organizationSchema, 400: 'empty', 403: 'empty', 404: 'empty' } })
  patch(@CurrentUser() user: AuthUser, @ZodParams(orgParam) p: z.infer<typeof orgParam>, @ZodBody(organizationPatchSchema) body: OrganizationPatch, @Req() req: FastifyRequest) {
    return this.orgs.patch(user, p.orgId, body, meta(req));
  }

  @Get('orgs/:orgId/members')
  @ApiZod({ query: orgMembersQuerySchema, responses: { 200: page(orgMemberSchema), 403: 'empty', 404: 'empty' } })
  members(@CurrentUser() user: AuthUser, @ZodParams(orgParam) p: z.infer<typeof orgParam>, @ZodQuery(orgMembersQuerySchema) q: z.infer<typeof orgMembersQuerySchema>) {
    return this.orgs.members(user, p.orgId, q);
  }

  @Post('orgs/:orgId/members')
  @ApiZod({ body: orgStaffInviteSchema, responses: { 201: inviteResultSchema, 400: 'empty', 403: 'empty', 404: 'empty' } })
  inviteStaff(@CurrentUser() user: AuthUser, @ZodParams(orgParam) p: z.infer<typeof orgParam>, @ZodBody(orgStaffInviteSchema) body: z.infer<typeof orgStaffInviteSchema>, @Req() req: FastifyRequest) {
    return this.invites.inviteStaff(user, p.orgId, body, meta(req));
  }

  @Delete('orgs/:orgId/members/:userId')
  @HttpCode(204)
  @ApiZod({ responses: { 204: 'empty', 403: 'empty', 404: 'empty', 409: 'empty' } })
  async removeMember(@CurrentUser() user: AuthUser, @ZodParams(memberParam) p: z.infer<typeof memberParam>, @Req() req: FastifyRequest) {
    await this.orgs.removeMember(user, p.orgId, p.userId, meta(req));
  }

  @Get('orgs/:orgId/invites')
  @ApiZod({ query: orgInvitesQuerySchema, responses: { 200: page(orgInviteSchema), 403: 'empty' } })
  listInvites(@CurrentUser() user: AuthUser, @ZodParams(orgParam) p: z.infer<typeof orgParam>, @ZodQuery(orgInvitesQuerySchema) q: z.infer<typeof orgInvitesQuerySchema>) {
    return this.invites.list(user, p.orgId, q);
  }

  @Delete('orgs/:orgId/invites/:inviteId')
  @HttpCode(204)
  @ApiZod({ responses: { 204: 'empty', 403: 'empty', 404: 'empty' } })
  async revokeInvite(@CurrentUser() user: AuthUser, @ZodParams(inviteParam) p: z.infer<typeof inviteParam>, @Req() req: FastifyRequest) {
    await this.invites.revoke(user, p.orgId, p.inviteId, meta(req));
  }

  @Get('org-invites/:token')
  @ApiZod({ responses: { 200: orgInvitePublicSchema, 401: 'empty', 404: 'empty' } })
  viewInvite(@CurrentUser() user: AuthUser, @ZodParams(tokenParam) p: z.infer<typeof tokenParam>) {
    return this.invites.view(user, p.token);
  }

  @Post('org-invites/:token/accept')
  @HttpCode(200)
  @ApiZod({ responses: { 200: myOrgSchema, 401: 'empty', 403: 'empty', 404: 'empty', 409: 'empty' } })
  accept(@CurrentUser() user: AuthUser, @ZodParams(tokenParam) p: z.infer<typeof tokenParam>, @Req() req: FastifyRequest) {
    return this.invites.accept(user, p.token, meta(req));
  }

  @Get('orgs/:orgId/classes')
  @ApiZod({ query: pageQuerySchema, responses: { 200: page(classSchema), 403: 'empty', 404: 'empty' } })
  classes(@CurrentUser() user: AuthUser, @ZodParams(orgParam) p: z.infer<typeof orgParam>, @ZodQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.orgs.classes(user, p.orgId, q);
  }

  @Post('orgs/:orgId/classes')
  @ApiZod({ body: classInputSchema, responses: { 201: classSchema, 400: 'empty', 403: 'empty', 404: 'empty' } })
  createClass(@CurrentUser() user: AuthUser, @ZodParams(orgParam) p: z.infer<typeof orgParam>, @ZodBody(classInputSchema) body: ClassInput, @Req() req: FastifyRequest) {
    return this.orgs.createClass(user, p.orgId, body, meta(req));
  }

  @Patch('classes/:classId')
  @ApiZod({ body: classPatchSchema, responses: { 200: classSchema, 400: 'empty', 403: 'empty', 404: 'empty' } })
  patchClass(@CurrentUser() user: AuthUser, @ZodParams(classParam) p: z.infer<typeof classParam>, @ZodBody(classPatchSchema) body: ClassPatch, @Req() req: FastifyRequest) {
    return this.orgs.patchClass(user, p.classId, body, meta(req));
  }

  @Get('classes/:classId/members')
  @ApiZod({ query: pageQuerySchema, responses: { 200: page(orgMemberSchema), 403: 'empty', 404: 'empty' } })
  classMembers(@CurrentUser() user: AuthUser, @ZodParams(classParam) p: z.infer<typeof classParam>, @ZodQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.orgs.classMembers(user, p.classId, q);
  }

  @Post('classes/:classId/members')
  @ApiZod({ body: classMembersInviteSchema, responses: { 201: inviteResultSchema, 400: 'empty', 403: 'empty', 404: 'empty', 409: 'empty' } })
  inviteLearners(@CurrentUser() user: AuthUser, @ZodParams(classParam) p: z.infer<typeof classParam>, @ZodBody(classMembersInviteSchema) body: z.infer<typeof classMembersInviteSchema>, @Req() req: FastifyRequest) {
    return this.invites.inviteLearners(user, p.classId, body, meta(req));
  }

  @Post('orgs/:orgId/credits/allocate')
  @HttpCode(200)
  @ApiZod({ body: orgCreditAllocateSchema, responses: { 200: orgCreditAllocateResultSchema, 400: 'empty', 402: 'empty', 403: 'empty', 404: 'empty' } })
  allocate(@CurrentUser() user: AuthUser, @ZodParams(orgParam) p: z.infer<typeof orgParam>, @ZodBody(orgCreditAllocateSchema) body: z.infer<typeof orgCreditAllocateSchema>, @Req() req: FastifyRequest) {
    return this.orgs.allocateCredits(user, p.orgId, body, meta(req));
  }

  // Đợt 6 (S204): báo giá ghế – quản trị tổ chức
  @Get('orgs/:orgId/quotes')
  @ApiZod({ query: pageQuerySchema, responses: { 200: page(b2bQuoteSchema), 403: 'empty', 404: 'empty' } })
  listQuotes(@CurrentUser() user: AuthUser, @ZodParams(orgParam) p: z.infer<typeof orgParam>, @ZodQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.quotes.list(user, p.orgId, q);
  }

  @Get('orgs/:orgId/quotes/:quoteId')
  @ApiZod({ responses: { 200: b2bQuoteSchema, 403: 'empty', 404: 'empty' } })
  getQuote(@CurrentUser() user: AuthUser, @ZodParams(orgQuoteParam) p: z.infer<typeof orgQuoteParam>) {
    return this.quotes.get(user, p.orgId, p.quoteId);
  }

  @Post('orgs/:orgId/quotes/:quoteId/accept')
  @HttpCode(200)
  @ApiZod({ body: b2bQuoteAcceptSchema, responses: { 200: b2bQuoteSchema, 400: 'empty', 403: 'empty', 404: 'empty', 409: 'empty' } })
  acceptQuote(@CurrentUser() user: AuthUser, @ZodParams(orgQuoteParam) p: z.infer<typeof orgQuoteParam>, @ZodBody(b2bQuoteAcceptSchema) body: B2BQuoteAcceptInput) {
    return this.quotes.accept(user, p.orgId, p.quoteId, body);
  }

  /** Báo giá / xác nhận hợp đồng PDF (không cache – có thông tin người mua) */
  @Get('orgs/:orgId/quotes/:quoteId/pdf')
  @ApiZod({ responses: { 200: 'empty', 403: 'empty', 404: 'empty' } })
  async quotePdf(@CurrentUser() user: AuthUser, @ZodParams(orgQuoteParam) p: z.infer<typeof orgQuoteParam>, @Res({ passthrough: true }) reply: FastifyReply) {
    const r = await this.quotes.pdf(user, p.orgId, p.quoteId);
    void reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="allingo-${r.number}.pdf"`).header('cache-control', 'no-store');
    return r.body;
  }
}

/** Đợt 3 – admin hệ thống: tổ chức B2B, cấp ghế + credit theo hợp đồng (MFA theo AuthGuard) */
@ApiTags('Admin')
@Controller('admin')
@Roles('admin', 'superadmin')
export class B2bAdminController {
  constructor(
    private readonly admin: AdminOrgsService,
    private readonly quotes: OrgQuotesService,
  ) {}

  @Get('orgs')
  @ApiZod({ query: adminOrgsQuerySchema, responses: { 200: page(adminOrgSchema), 403: 'empty' } })
  list(@CurrentUser() user: AuthUser, @ZodQuery(adminOrgsQuerySchema) q: z.infer<typeof adminOrgsQuerySchema>) {
    return this.admin.list(user, q);
  }

  @Post('orgs/:orgId/seats')
  @HttpCode(200)
  @ApiZod({ body: adminOrgSeatsSchema, responses: { 200: adminOrgSchema, 400: 'empty', 403: 'empty', 404: 'empty' } })
  grantSeats(@CurrentUser() user: AuthUser, @ZodParams(orgParam) p: z.infer<typeof orgParam>, @ZodBody(adminOrgSeatsSchema) body: AdminOrgSeats, @Req() req: FastifyRequest) {
    return this.admin.grantSeats(user, p.orgId, body, meta(req));
  }

  // Đợt 6 (S204): báo giá ghế – nhân viên Allingo
  @Get('orgs/:orgId/quotes')
  @ApiZod({ query: pageQuerySchema, responses: { 200: page(b2bQuoteSchema), 403: 'empty', 404: 'empty' } })
  listQuotes(@CurrentUser() user: AuthUser, @ZodParams(orgParam) p: z.infer<typeof orgParam>, @ZodQuery(pageQuerySchema) q: z.infer<typeof pageQuerySchema>) {
    return this.quotes.adminList(user, p.orgId, q);
  }

  @Post('orgs/:orgId/quotes')
  @HttpCode(201)
  @ApiZod({ body: b2bQuoteCreateSchema, responses: { 201: b2bQuoteSchema, 400: 'empty', 403: 'empty', 404: 'empty' } })
  createQuote(@CurrentUser() user: AuthUser, @ZodParams(orgParam) p: z.infer<typeof orgParam>, @ZodBody(b2bQuoteCreateSchema) body: B2BQuoteCreateInput) {
    return this.quotes.adminCreate(user, p.orgId, body);
  }

  @Post('quotes/:quoteId/send')
  @HttpCode(200)
  @ApiZod({ responses: { 200: b2bQuoteSchema, 403: 'empty', 404: 'empty', 409: 'empty' } })
  sendQuote(@CurrentUser() user: AuthUser, @ZodParams(quoteParam) p: z.infer<typeof quoteParam>) {
    return this.quotes.adminSend(user, p.quoteId);
  }

  @Post('quotes/:quoteId/cancel')
  @HttpCode(200)
  @ApiZod({ responses: { 200: b2bQuoteSchema, 403: 'empty', 404: 'empty', 409: 'empty' } })
  cancelQuote(@CurrentUser() user: AuthUser, @ZodParams(quoteParam) p: z.infer<typeof quoteParam>) {
    return this.quotes.adminCancel(user, p.quoteId);
  }

  @Post('orders/:orderId/confirm-transfer')
  @HttpCode(200)
  @ApiZod({ body: adminConfirmTransferSchema, responses: { 200: adminConfirmTransferResultSchema, 400: 'empty', 403: 'empty', 404: 'empty', 409: 'empty' } })
  confirmTransfer(@CurrentUser() user: AuthUser, @ZodParams(orderParam) p: z.infer<typeof orderParam>, @ZodBody(adminConfirmTransferSchema) body: AdminConfirmTransferInput, @Req() req: FastifyRequest) {
    return this.quotes.confirmTransfer(user, p.orderId, body, meta(req));
  }
}
