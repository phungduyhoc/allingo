// ⚠️ Tệp sinh tự động bởi db/scripts/organize-schema.ts từ drizzle-kit pull. Không sửa tay —
// thay đổi schema = migration SQL mới trong db/drizzle/migrations + cập nhật docs/spec/allingo-schema.sql, rồi chạy pnpm schema:refresh.

import {
  unique,
  uuid,
  text,
  boolean,
  smallint,
  timestamp,
  index,
  foreignKey,
  jsonb,
  inet,
  pgPolicy,
  primaryKey,
  bigint,
  check,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { citext } from './_types.js';
import { iam } from './_common.js';

export const iamAuthProvider = iam.enum('auth_provider', ['email', 'phone', 'google', 'apple', 'facebook', 'zalo']);

export const iamConsentType = iam.enum('consent_type', [
  'terms',
  'privacy',
  'voice_processing',
  'marketing',
  'minor_guardian',
  // v1.1 – Sprint 12 (migration 0009)
  'refund_policy',
]);

export const iamOrgRole = iam.enum('org_role', ['org_admin', 'teacher', 'learner']);

export const iamOrgType = iam.enum('org_type', ['school', 'center', 'company', 'other']);

export const iamReferralStatus = iam.enum('referral_status', ['joined', 'started', 'upgraded']);

export const iamUserStatus = iam.enum('user_status', ['active', 'suspended', 'pending_deletion', 'deleted']);

export const iamUsers = iam.table(
  'users',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    email: citext('email'),
    phone: text(),
    passwordHash: text('password_hash'),
    displayName: text('display_name').notNull(),
    avatarUrl: text('avatar_url'),
    uiLocale: text('ui_locale').default('vi').notNull(),
    explainLocale: text('explain_locale').default('vi').notNull(),
    timezone: text().default('Asia/Ho_Chi_Minh').notNull(),
    status: iamUserStatus().default('active').notNull(),
    isGuest: boolean('is_guest').default(false).notNull(),
    birthYear: smallint('birth_year'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
    // v1.1 – Sprint 8 (migration 0005): mã giới thiệu (cấp lười)
    referralCode: text('referral_code'),
    // v1.1 – Sprint 10 (migration 0007): UTM/referrer lần chạm đầu khi đăng ký
    attribution: jsonb(),
    // v1.1 – C1 (migration 0012): chương trình đang học (FK catalog.programs.code – fk_users_active_program)
    activeProgram: text('active_program'),
  },
  (table) => [
    unique('users_email_key').on(table.email),
    unique('users_phone_key').on(table.phone),
    unique('users_referral_code_key').on(table.referralCode),
  ],
);

export const iamAuthIdentities = iam.table(
  'auth_identities',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid('user_id').notNull(),
    provider: iamAuthProvider().notNull(),
    providerUid: text('provider_uid').notNull(),
    email: citext('email'),
    rawProfile: jsonb('raw_profile'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  },
  (table) => [
    index('ix_auth_identities_user').using('btree', table.userId.asc().nullsLast().op('uuid_ops')),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [iamUsers.id],
      name: 'auth_identities_user_id_fkey',
    }).onDelete('cascade'),
    unique('auth_identities_provider_provider_uid_key').on(table.provider, table.providerUid),
  ],
);

export const iamSessions = iam.table(
  'sessions',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid('user_id').notNull(),
    refreshTokenHash: text('refresh_token_hash').notNull(),
    device: jsonb(),
    ip: inet(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'date' }),
    // v1.1 – Sprint 12 (migration 0009): phiên đã xác minh TOTP (step-up admin)
    mfaVerifiedAt: timestamp('mfa_verified_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    index('ix_sessions_user_active')
      .using('btree', table.userId.asc().nullsLast().op('uuid_ops'))
      .where(sql`(revoked_at IS NULL)`),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [iamUsers.id],
      name: 'sessions_user_id_fkey',
    }).onDelete('cascade'),
    unique('sessions_refresh_token_hash_key').on(table.refreshTokenHash),
  ],
);

export const iamUserRoles = iam.table(
  'user_roles',
  {
    userId: uuid('user_id').notNull(),
    roleCode: text('role_code').notNull(),
    programCode: text('program_code'),
    grantedBy: uuid('granted_by'),
    grantedAt: timestamp('granted_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [iamUsers.id],
      name: 'user_roles_user_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.roleCode],
      foreignColumns: [iamRoles.code],
      name: 'user_roles_role_code_fkey',
    }),
    foreignKey({
      columns: [table.grantedBy],
      foreignColumns: [iamUsers.id],
      name: 'user_roles_granted_by_fkey',
    }),
    unique('user_roles_user_id_role_code_program_code_key').on(table.userId, table.roleCode, table.programCode),
  ],
);

export const iamRoles = iam.table('roles', {
  code: text().primaryKey().notNull(),
  description: text(),
});

export const iamOrganizations = iam.table('organizations', {
  id: uuid().defaultRandom().primaryKey().notNull(),
  name: text().notNull(),
  type: iamOrgType().notNull(),
  taxCode: text('tax_code'),
  domain: text(),
  settings: jsonb().default({}).notNull(),
  status: text().default('active').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
});

export const iamReferrals = iam.table(
  'referrals',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    referrerUserId: uuid('referrer_user_id').notNull(),
    refereeUserId: uuid('referee_user_id'),
    code: text().notNull(),
    status: iamReferralStatus().default('joined').notNull(),
    deviceFingerprint: text('device_fingerprint'),
    ip: inet(),
    creditedJoinAt: timestamp('credited_join_at', { withTimezone: true, mode: 'date' }),
    creditedUpgradeAt: timestamp('credited_upgrade_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    // v1.1 – Sprint 8 (migration 0005): chống lạm dụng + mốc trạng thái
    blockedReason: text('blocked_reason'),
    metadata: jsonb().default({}).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }),
    upgradedAt: timestamp('upgraded_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    index('ix_referrals_referrer').using('btree', table.referrerUserId.asc().nullsLast().op('uuid_ops')),
    index('ix_referrals_fingerprint')
      .using('btree', table.deviceFingerprint.asc().nullsLast(), table.createdAt.asc().nullsLast())
      .where(sql`(device_fingerprint IS NOT NULL)`),
    index('ix_referrals_ip')
      .using('btree', table.ip.asc().nullsLast(), table.createdAt.asc().nullsLast())
      .where(sql`(ip IS NOT NULL)`),
    foreignKey({
      columns: [table.referrerUserId],
      foreignColumns: [iamUsers.id],
      name: 'referrals_referrer_user_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.refereeUserId],
      foreignColumns: [iamUsers.id],
      name: 'referrals_referee_user_id_fkey',
    }).onDelete('cascade'),
    unique('referrals_referee_user_id_key').on(table.refereeUserId),
  ],
);

export const iamConsents = iam.table(
  'consents',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid('user_id').notNull(),
    type: iamConsentType().notNull(),
    version: text().notNull(),
    grantedAt: timestamp('granted_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
    ip: inet(),
  },
  (table) => [
    index('ix_consents_user_type').using(
      'btree',
      table.userId.asc().nullsLast().op('uuid_ops'),
      table.type.asc().nullsLast().op('uuid_ops'),
    ),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [iamUsers.id],
      name: 'consents_user_id_fkey',
    }).onDelete('cascade'),
  ],
);

export const iamDeletionRequests = iam.table(
  'deletion_requests',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid('user_id').notNull(),
    requestedAt: timestamp('requested_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    dueAt: timestamp('due_at', { withTimezone: true, mode: 'date' }).notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
    exportUrl: text('export_url'),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [iamUsers.id],
      name: 'deletion_requests_user_id_fkey',
    }),
  ],
);

export const iamClasses = iam.table(
  'classes',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid('org_id').notNull(),
    name: text().notNull(),
    programCode: text('program_code'),
    teacherUserId: uuid('teacher_user_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [iamOrganizations.id],
      name: 'classes_org_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.teacherUserId],
      foreignColumns: [iamUsers.id],
      name: 'classes_teacher_user_id_fkey',
    }),
    pgPolicy('org_scope_classes', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`((current_setting('app.role'::text, true) = ANY (ARRAY['admin'::text, 'superadmin'::text, 'service'::text])) OR ((org_id)::text = current_setting('app.org_id'::text, true)))`,
    }),
  ],
);

export const iamOrgMemberships = iam.table(
  'org_memberships',
  {
    orgId: uuid('org_id').notNull(),
    userId: uuid('user_id').notNull(),
    role: iamOrgRole().notNull(),
    classId: uuid('class_id'),
    joinedAt: timestamp('joined_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  },
  (table) => [
    index('ix_org_memberships_user').using('btree', table.userId.asc().nullsLast().op('uuid_ops')),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [iamOrganizations.id],
      name: 'org_memberships_org_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [iamUsers.id],
      name: 'org_memberships_user_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.classId],
      foreignColumns: [iamClasses.id],
      name: 'org_memberships_class_id_fkey',
    }).onDelete('set null'),
    primaryKey({ columns: [table.orgId, table.userId], name: 'org_memberships_pkey' }),
    pgPolicy('org_scope_memberships', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`((current_setting('app.role'::text, true) = ANY (ARRAY['admin'::text, 'superadmin'::text, 'service'::text])) OR ((org_id)::text = current_setting('app.org_id'::text, true)) OR ((user_id)::text = current_setting('app.user_id'::text, true)))`,
    }),
  ],
);

// v1.1 – Đợt 3 (migration 0016): lời mời vào tổ chức (token chỉ lưu băm)
export const iamOrgInvites = iam.table(
  'org_invites',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid('org_id').notNull(),
    email: citext('email').notNull(),
    role: iamOrgRole().notNull(),
    classId: uuid('class_id'),
    tokenHash: text('token_hash').notNull(),
    invitedBy: uuid('invited_by'),
    status: text().default('pending').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    acceptedBy: uuid('accepted_by'),
    acceptedAt: timestamp('accepted_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('ux_org_invites_pending')
      .using('btree', table.orgId.asc().nullsLast().op('uuid_ops'), table.email.asc().nullsLast().op('citext_ops'))
      .where(sql`(status = 'pending'::text)`),
    index('ix_org_invites_class')
      .using('btree', table.classId.asc().nullsLast().op('uuid_ops'))
      .where(sql`(status = 'pending'::text)`),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [iamOrganizations.id],
      name: 'org_invites_org_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.classId],
      foreignColumns: [iamClasses.id],
      name: 'org_invites_class_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.invitedBy],
      foreignColumns: [iamUsers.id],
      name: 'org_invites_invited_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.acceptedBy],
      foreignColumns: [iamUsers.id],
      name: 'org_invites_accepted_by_fkey',
    }).onDelete('set null'),
    unique('org_invites_token_hash_key').on(table.tokenHash),
    pgPolicy('org_scope_invites', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`((current_setting('app.role'::text, true) = ANY (ARRAY['admin'::text, 'superadmin'::text, 'service'::text])) OR ((org_id)::text = current_setting('app.org_id'::text, true)))`,
      withCheck: sql`((current_setting('app.role'::text, true) = ANY (ARRAY['admin'::text, 'superadmin'::text, 'service'::text])) OR ((org_id)::text = current_setting('app.org_id'::text, true)))`,
    }),
    check('org_invites_status_check', sql`status = ANY (ARRAY['pending'::text, 'accepted'::text, 'revoked'::text])`),
  ],
);

// v1.1 – Sprint 12 (migration 0009): MFA TOTP cho admin/superadmin (secret mã hoá, mã khôi phục băm)
export const iamMfaFactors = iam.table(
  'mfa_factors',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid('user_id').notNull(),
    kind: text().default('totp').notNull(),
    secretEnc: text('secret_enc').notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true, mode: 'date' }),
    lastUsedStep: bigint('last_used_step', { mode: 'number' }),
    recoveryCodes: jsonb('recovery_codes')
      .$type<Array<{ hash: string; used_at: string | null }>>()
      .default([])
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [iamUsers.id],
      name: 'mfa_factors_user_id_fkey',
    }).onDelete('cascade'),
    unique('mfa_factors_user_id_kind_key').on(table.userId, table.kind),
    check('mfa_factors_kind_check', sql`kind = 'totp'::text`),
  ],
);

/** v1.1 – Đợt 5 (ADR-0047): tích hợp bên ngoài của người dùng (Google Calendar) – token mã hoá AES-256-GCM, module growth sở hữu */
export const iamUserIntegrations = iam.table(
  'user_integrations',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid('user_id').notNull(),
    provider: text().notNull(),
    status: text().default('active').notNull(),
    scope: text().notNull(),
    refreshTokenEnc: text('refresh_token_enc').notNull(),
    accessTokenEnc: text('access_token_enc'),
    accessExpiresAt: timestamp('access_expires_at', { withTimezone: true, mode: 'date' }),
    externalRef: text('external_ref'),
    syncState: jsonb('sync_state').$type<{ events?: Record<string, string> }>().default({}).notNull(),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true, mode: 'date' }),
    lastError: text('last_error'),
    connectedAt: timestamp('connected_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [iamUsers.id],
      name: 'user_integrations_user_id_fkey',
    }).onDelete('cascade'),
    unique('user_integrations_user_id_provider_key').on(table.userId, table.provider),
    check('user_integrations_provider_check', sql`provider = 'google_calendar'::text`),
    check('user_integrations_status_check', sql`status = ANY (ARRAY['active'::text, 'error'::text, 'revoked'::text])`),
  ],
);
