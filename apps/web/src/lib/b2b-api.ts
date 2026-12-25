import { unwrap } from '@allingo/api-client';
import type {
  AdminOrg,
  AdminOrgSeats,
  Assignment,
  AssignmentInput,
  B2BQuote,
  B2BQuoteAcceptInput,
  B2BQuoteCreateInput,
  ClassInput,
  ClassReport,
  InviteResult,
  MyAssignment,
  MyOrg,
  OrgClass,
  OrgInvite,
  OrgInvitePublic,
  OrgMember,
  Organization,
  OrganizationInput,
} from '@allingo/schemas/api/b2b';
import { getApi } from './api';

/** Đợt 3 – B2B: tổ chức, lớp, lời mời, giao bài, báo cáo (docs/spec/allingo-openapi.yaml – tag B2B) */

type Page<T> = { data: T[]; next_cursor: string | null };
const api = () => getApi();

export const b2bKeys = {
  myOrgs: ['b2b', 'my-orgs'] as const,
  org: (id: string) => ['b2b', 'org', id] as const,
  members: (id: string) => ['b2b', 'org', id, 'members'] as const,
  invites: (id: string, classId?: string) => ['b2b', 'org', id, 'invites', classId ?? 'all'] as const,
  classes: (id: string) => ['b2b', 'org', id, 'classes'] as const,
  classMembers: (classId: string) => ['b2b', 'class', classId, 'members'] as const,
  assignments: (classId: string) => ['b2b', 'class', classId, 'assignments'] as const,
  report: (classId: string, from: string, to: string) => ['b2b', 'class', classId, 'report', from, to] as const,
  myAssignments: (status: string) => ['b2b', 'my-assignments', status] as const,
  invite: (token: string) => ['b2b', 'invite', token] as const,
  adminOrgs: (q: string) => ['b2b', 'admin-orgs', q] as const,
};

export async function getMyOrgs(): Promise<MyOrg[]> {
  return unwrap<{ data: MyOrg[] }>(await api().GET('/me/orgs', {})).data;
}
export async function createOrg(body: OrganizationInput): Promise<Organization> {
  return unwrap<Organization>(await api().POST('/orgs', { body: body as never }));
}
export async function getOrg(orgId: string): Promise<Organization> {
  return unwrap<Organization>(await api().GET('/orgs/{orgId}', { params: { path: { orgId } } }));
}
export async function getOrgMembers(orgId: string): Promise<Page<OrgMember>> {
  return unwrap(await api().GET('/orgs/{orgId}/members', { params: { path: { orgId }, query: { limit: 200 } } }));
}
export async function inviteStaff(orgId: string, emails: string[], role: 'teacher' | 'org_admin'): Promise<InviteResult> {
  return unwrap<InviteResult>(await api().POST('/orgs/{orgId}/members', { params: { path: { orgId } }, body: { emails, role } as never }));
}
export async function removeMember(orgId: string, userId: string): Promise<void> {
  unwrap(await api().DELETE('/orgs/{orgId}/members/{userId}', { params: { path: { orgId, userId } } }));
}
export async function getInvites(orgId: string, classId?: string): Promise<Page<OrgInvite>> {
  return unwrap(await api().GET('/orgs/{orgId}/invites', { params: { path: { orgId }, query: { limit: 200, ...(classId ? { class_id: classId } : {}) } } }));
}
export async function revokeInvite(orgId: string, inviteId: string): Promise<void> {
  unwrap(await api().DELETE('/orgs/{orgId}/invites/{inviteId}', { params: { path: { orgId, inviteId } } }));
}
export async function getClasses(orgId: string): Promise<Page<OrgClass>> {
  return unwrap(await api().GET('/orgs/{orgId}/classes', { params: { path: { orgId }, query: { limit: 200 } } }));
}
export async function createClass(orgId: string, body: ClassInput): Promise<OrgClass> {
  return unwrap<OrgClass>(await api().POST('/orgs/{orgId}/classes', { params: { path: { orgId } }, body: body as never }));
}
export async function getClassMembers(classId: string): Promise<Page<OrgMember>> {
  return unwrap(await api().GET('/classes/{classId}/members', { params: { path: { classId }, query: { limit: 200 } } }));
}
export async function inviteLearners(classId: string, emails: string[]): Promise<InviteResult> {
  return unwrap<InviteResult>(await api().POST('/classes/{classId}/members', { params: { path: { classId } }, body: { emails } as never }));
}
export async function getAssignments(classId: string): Promise<Page<Assignment>> {
  return unwrap(await api().GET('/classes/{classId}/assignments', { params: { path: { classId }, query: { limit: 200 } } }));
}
export async function createAssignment(classId: string, body: AssignmentInput): Promise<Assignment> {
  return unwrap<Assignment>(await api().POST('/classes/{classId}/assignments', { params: { path: { classId } }, body: body as never }));
}
export async function getClassReport(classId: string, from?: string, to?: string): Promise<ClassReport> {
  // Phản hồi 200 khai báo hai kiểu nội dung (JSON | text/csv) – nhánh JSON
  return unwrap(await api().GET('/classes/{classId}/report', { params: { path: { classId }, query: { ...(from ? { from } : {}), ...(to ? { to } : {}) } } })) as unknown as ClassReport;
}
/** CSV báo cáo lớp (UTF-8 BOM) – tải bằng fetch kèm cookie phiên */
export async function getClassReportCsv(classId: string, from?: string, to?: string): Promise<string> {
  const r = await api().GET('/classes/{classId}/report', { params: { path: { classId }, query: { format: 'csv', ...(from ? { from } : {}), ...(to ? { to } : {}) } }, parseAs: 'text' });
  return unwrap(r);
}
export async function getMyAssignments(status: 'pending' | 'done' | 'all' = 'all'): Promise<Page<MyAssignment>> {
  return unwrap(await api().GET('/me/assignments', { params: { query: { status, limit: 100 } } }));
}
export async function allocateCredits(orgId: string, userId: string, amount: number, note?: string): Promise<{ org_balance: number }> {
  return unwrap(await api().POST('/orgs/{orgId}/credits/allocate', { params: { path: { orgId } }, body: { user_id: userId, amount, ...(note ? { note } : {}) } as never }));
}
export async function getInvite(token: string): Promise<OrgInvitePublic> {
  return unwrap<OrgInvitePublic>(await api().GET('/org-invites/{token}', { params: { path: { token } } }));
}
export async function acceptInvite(token: string): Promise<MyOrg> {
  return unwrap<MyOrg>(await api().POST('/org-invites/{token}/accept', { params: { path: { token } } }));
}
export async function getAdminOrgs(q: string, cursor: string | null = null): Promise<Page<AdminOrg>> {
  return unwrap(await api().GET('/admin/orgs', { params: { query: { limit: 50, ...(q ? { q } : {}), ...(cursor ? { cursor } : {}) } } }));
}
export async function grantOrgSeats(orgId: string, body: AdminOrgSeats): Promise<AdminOrg> {
  return unwrap<AdminOrg>(await api().POST('/admin/orgs/{orgId}/seats', { params: { path: { orgId } }, body: body as never }));
}

// ----------------------------------------------------------------------------- Đợt 6: báo giá ghế B2B (S204)
export const quoteKeys = {
  org: (orgId: string) => ['b2b', 'org', orgId, 'quotes'] as const,
  admin: (orgId: string) => ['b2b', 'admin-quotes', orgId] as const,
};
export async function getOrgQuotes(orgId: string): Promise<Page<B2BQuote>> {
  return unwrap(await api().GET('/orgs/{orgId}/quotes', { params: { path: { orgId }, query: { limit: 50 } } })) as unknown as Page<B2BQuote>;
}
export async function acceptQuote(orgId: string, quoteId: string, body: B2BQuoteAcceptInput): Promise<B2BQuote> {
  return unwrap(await api().POST('/orgs/{orgId}/quotes/{quoteId}/accept', { params: { path: { orgId, quoteId } }, body: body as never })) as unknown as B2BQuote;
}
/** PDF báo giá / xác nhận hợp đồng – tải bằng fetch kèm cookie phiên */
export async function getQuotePdf(orgId: string, quoteId: string): Promise<Blob> {
  return unwrap(await api().GET('/orgs/{orgId}/quotes/{quoteId}/pdf', { params: { path: { orgId, quoteId } }, parseAs: 'blob' }));
}
export async function getAdminQuotes(orgId: string): Promise<Page<B2BQuote>> {
  return unwrap(await api().GET('/admin/orgs/{orgId}/quotes', { params: { path: { orgId }, query: { limit: 50 } } })) as unknown as Page<B2BQuote>;
}
export async function createAdminQuote(orgId: string, body: B2BQuoteCreateInput): Promise<B2BQuote> {
  return unwrap(await api().POST('/admin/orgs/{orgId}/quotes', { params: { path: { orgId } }, body: body as never })) as unknown as B2BQuote;
}
export async function sendAdminQuote(quoteId: string): Promise<B2BQuote> {
  return unwrap(await api().POST('/admin/quotes/{quoteId}/send', { params: { path: { quoteId } } })) as unknown as B2BQuote;
}
export async function cancelAdminQuote(quoteId: string): Promise<B2BQuote> {
  return unwrap(await api().POST('/admin/quotes/{quoteId}/cancel', { params: { path: { quoteId } } })) as unknown as B2BQuote;
}
export async function confirmTransfer(orderId: string, body: { reference: string; amount: number; note?: string }): Promise<{ order_id: string; status: string; already_confirmed: boolean }> {
  return unwrap(await api().POST('/admin/orders/{orderId}/confirm-transfer', { params: { path: { orderId } }, body: body as never }));
}
