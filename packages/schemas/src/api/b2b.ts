import { z } from 'zod';
import { uuidSchema } from '../common.js';

/**
 * Đợt 3 – B2B (trường / trung tâm / doanh nghiệp): tổ chức, thành viên + lời mời, lớp, ghế học viên, quỹ credit, giao bài, báo cáo lớp
 * (docs/spec/allingo-openapi.yaml – tag B2B; ADR-0045). Dùng chung API (validate) và web (kiểu + mock).
 */

export const ORG_TYPES = ['school', 'center', 'company', 'other'] as const;
export const ORG_ROLES = ['org_admin', 'teacher', 'learner'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];
export const orgRoleSchema = z.enum(ORG_ROLES);
/** Vai trò hiển thị: admin hệ thống (admin/superadmin) xem mọi tổ chức */
export type OrgViewerRole = OrgRole | 'platform_admin';

/** Lời mời hết hạn sau 14 ngày */
export const ORG_INVITE_TTL_DAYS = 14;
/** Tối đa tổ chức một người tự tạo */
export const ORG_CREATE_LIMIT = 5;
export const CLASS_INVITE_MAX = 100;
export const STAFF_INVITE_MAX = 50;

const nullableText = (max: number) => z.string().trim().max(max).nullable();
const programCode = z.enum(['toeic', 'ielts', 'jlpt', 'hsk']);

export const organizationInputSchema = z.object({
  name: z.string().trim().min(2).max(200),
  type: z.enum(ORG_TYPES),
  tax_code: nullableText(20).optional(),
  domain: nullableText(200).optional(),
});
export type OrganizationInput = z.infer<typeof organizationInputSchema>;

export const organizationPatchSchema = organizationInputSchema.partial().refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' });
export type OrganizationPatch = z.infer<typeof organizationPatchSchema>;

export const organizationSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  type: z.enum(ORG_TYPES),
  tax_code: z.string().nullable(),
  domain: z.string().nullable(),
  status: z.string(),
  seats: z.number().int(),
  seats_used: z.number().int(),
  seats_pending: z.number().int(),
  seats_valid_to: z.string().nullable(),
  credits: z.number().int(),
  my_role: z.enum([...ORG_ROLES, 'platform_admin']),
  created_at: z.string(),
});
export type Organization = z.infer<typeof organizationSchema>;

const ref = z.object({ id: uuidSchema, name: z.string() });

export const myOrgSchema = z.object({
  org: ref.extend({ type: z.string() }),
  role: orgRoleSchema,
  class: ref.nullable(),
});
export type MyOrg = z.infer<typeof myOrgSchema>;

export const orgMemberSchema = z.object({
  user_id: uuidSchema,
  display_name: z.string().nullable(),
  email: z.string().nullable(),
  role: orgRoleSchema,
  class_id: uuidSchema.nullable(),
  class_name: z.string().nullable(),
  joined_at: z.string(),
});
export type OrgMember = z.infer<typeof orgMemberSchema>;

export const orgMembersQuerySchema = z.object({
  role: orgRoleSchema.optional(),
  cursor: z.string().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const emailList = (max: number) =>
  z
    .array(z.string().trim().toLowerCase().pipe(z.email()))
    .min(1)
    .max(max)
    .transform((xs) => [...new Set(xs)]);

export const orgStaffInviteSchema = z.object({ emails: emailList(STAFF_INVITE_MAX), role: z.enum(['teacher', 'org_admin']) });
export const classMembersInviteSchema = z.object({ emails: emailList(CLASS_INVITE_MAX) });

export const orgInviteSchema = z.object({
  id: uuidSchema,
  email: z.string(),
  role: orgRoleSchema,
  class_id: uuidSchema.nullable(),
  class_name: z.string().nullable(),
  status: z.enum(['pending', 'accepted', 'revoked']),
  expires_at: z.string(),
  created_at: z.string(),
});
export type OrgInvite = z.infer<typeof orgInviteSchema>;

export const orgInvitesQuerySchema = z.object({
  class_id: uuidSchema.optional(),
  cursor: z.string().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const inviteResultSchema = z.object({
  invited: z.array(z.object({ email: z.string(), invite_id: uuidSchema })),
  skipped: z.array(z.object({ email: z.string(), reason: z.enum(['already_member', 'already_invited']) })),
});
export type InviteResult = z.infer<typeof inviteResultSchema>;

export const orgInvitePublicSchema = z.object({
  org: ref,
  role: orgRoleSchema,
  class: ref.nullable(),
  email_hint: z.string(),
  email_matches: z.boolean(),
  status: z.enum(['pending', 'accepted', 'revoked', 'expired']),
  expires_at: z.string(),
});
export type OrgInvitePublic = z.infer<typeof orgInvitePublicSchema>;

export const classInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  program: programCode.nullable().optional(),
  teacher_user_id: uuidSchema.nullable().optional(),
});
export type ClassInput = z.infer<typeof classInputSchema>;
export const classPatchSchema = classInputSchema.partial().refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' });
export type ClassPatch = z.infer<typeof classPatchSchema>;

export const classSchema = z.object({
  id: uuidSchema,
  org_id: uuidSchema,
  name: z.string(),
  program: z.string().nullable(),
  teacher: z.object({ id: uuidSchema, display_name: z.string().nullable() }).nullable(),
  member_count: z.number().int(),
  pending_invites: z.number().int(),
  created_at: z.string(),
});
export type OrgClass = z.infer<typeof classSchema>;

export const pageQuerySchema = z.object({ cursor: z.string().max(500).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) });

export const orgCreditAllocateSchema = z.object({ user_id: uuidSchema, amount: z.number().int().min(1).max(100_000), note: z.string().trim().max(300).optional() });
export const orgCreditAllocateResultSchema = z.object({ org_balance: z.number().int(), user_id: uuidSchema, amount: z.number().int() });

export const adminOrgSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  type: z.string(),
  status: z.string(),
  members: z.number().int(),
  learners: z.number().int(),
  seats: z.number().int(),
  seats_valid_to: z.string().nullable(),
  credits: z.number().int(),
  created_at: z.string(),
});
export type AdminOrg = z.infer<typeof adminOrgSchema>;
export const adminOrgsQuerySchema = z.object({ q: z.string().trim().max(100).optional(), cursor: z.string().max(500).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) });
export const adminOrgSeatsSchema = z.object({
  seats: z.number().int().min(1).max(100_000),
  valid_to: z.iso.datetime({ offset: true }),
  credits: z.number().int().min(0).max(10_000_000).optional(),
  note: z.string().trim().min(3).max(300),
});
export type AdminOrgSeats = z.infer<typeof adminOrgSeatsSchema>;

// ----------------------------------------------------------------------------- giao bài + báo cáo
export const ASSIGNMENT_TASK_TYPES = ['full_test', 'part_drill', 'lesson', 'writing', 'speaking'] as const;
export type AssignmentTaskType = (typeof ASSIGNMENT_TASK_TYPES)[number];
export const ASSIGNMENT_REF_TYPES = ['test_set', 'lesson', 'question'] as const;
/** Loại tham chiếu theo task_type */
export const ASSIGNMENT_REF_OF: Readonly<Record<AssignmentTaskType, (typeof ASSIGNMENT_REF_TYPES)[number]>> = { full_test: 'test_set', part_drill: 'test_set', lesson: 'lesson', writing: 'question', speaking: 'question' };

export const assignmentInputSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    task_type: z.enum(ASSIGNMENT_TASK_TYPES),
    ref_type: z.enum(ASSIGNMENT_REF_TYPES),
    ref_id: uuidSchema,
    due_at: z.iso.datetime({ offset: true }).nullable().optional(),
  })
  .refine((v) => ASSIGNMENT_REF_OF[v.task_type] === v.ref_type, { message: 'ref_type does not match task_type', path: ['ref_type'] });
export type AssignmentInput = z.infer<typeof assignmentInputSchema>;

export const assignmentSchema = z.object({
  id: uuidSchema,
  class_id: uuidSchema,
  title: z.string(),
  task_type: z.string(),
  ref_type: z.string().nullable(),
  ref_id: uuidSchema.nullable(),
  due_at: z.string().nullable(),
  created_at: z.string(),
  completed_count: z.number().int(),
  learner_count: z.number().int(),
});
export type Assignment = z.infer<typeof assignmentSchema>;

export const MY_ASSIGNMENT_STATUSES = ['pending', 'done', 'overdue'] as const;
export const myAssignmentSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  task_type: z.string(),
  ref_type: z.string().nullable(),
  ref_id: uuidSchema.nullable(),
  program: z.string().nullable(),
  due_at: z.string().nullable(),
  class: ref,
  org: ref,
  status: z.enum(MY_ASSIGNMENT_STATUSES),
  completed_at: z.string().nullable(),
  result: z.record(z.string(), z.unknown()).nullable(),
});
export type MyAssignment = z.infer<typeof myAssignmentSchema>;
export const myAssignmentsQuerySchema = z.object({ status: z.enum(['pending', 'done', 'all']).default('all'), cursor: z.string().max(500).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) });

export const classReportQuerySchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  format: z.enum(['json', 'csv']).default('json'),
});

export const classReportLearnerSchema = z.object({
  user_id: uuidSchema,
  display_name: z.string().nullable(),
  assignments_done: z.number().int(),
  assignments_total: z.number().int(),
  completion_rate: z.number().nullable(),
  latest_scaled: z.number().nullable(),
  attempts: z.number().int(),
  study_minutes: z.number().int(),
  last_active_at: z.string().nullable(),
});
export type ClassReportLearner = z.infer<typeof classReportLearnerSchema>;

export const classReportSchema = z.object({
  class: z.object({ id: uuidSchema, name: z.string(), program: z.string().nullable() }),
  from: z.string(),
  to: z.string(),
  summary: z.object({ learners: z.number().int(), assignments: z.number().int(), avg_completion: z.number().nullable(), avg_scaled: z.number().nullable(), active_learners: z.number().int() }),
  learners: z.array(classReportLearnerSchema),
});
export type ClassReport = z.infer<typeof classReportSchema>;

/** Che email cho trang lời mời: "n***@school.example" */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}

/** CSV báo cáo lớp (UTF-8 có BOM để Excel đọc đúng tiếng Việt) – cột cố định, giá trị có dấu phẩy/ngoặc kép được bọc */
export function classReportCsv(r: ClassReport): string {
  const esc = (v: string | number | null) => {
    const s = v === null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['user_id', 'display_name', 'assignments_done', 'assignments_total', 'completion_rate', 'latest_scaled', 'attempts', 'study_minutes', 'last_active_at'];
  const rows = r.learners.map((l) => [l.user_id, l.display_name, l.assignments_done, l.assignments_total, l.completion_rate, l.latest_scaled, l.attempts, l.study_minutes, l.last_active_at].map(esc).join(','));
  return `\uFEFF${[head.join(','), ...rows].join('\r\n')}\r\n`;
}
