'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { unwrap } from '@allingo/api-client';
import { b2bErrorKey } from './b2b-errors';
import { ASSIGNMENT_REF_OF, ORG_TYPES, type AssignmentTaskType, type Organization } from '@allingo/schemas/api/b2b';
import { Badge, Button, buttonVariants, Card, CardContent, CardHeader, CardTitle, cn, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Tabs, TabsList, TabsTrigger, Textarea } from '@allingo/ui';
import { useSearchParams } from 'next/navigation';
import { Link, useRouter } from '@/i18n/navigation';
import { QuotesPanel } from './org-quotes';
import { PageHeader } from '@/components/page-header';
import { CardSkeleton, EmptyState, ErrorState } from '@/components/states';
import {
  allocateCredits,
  b2bKeys,
  createAssignment,
  createClass,
  createOrg,
  getAssignments,
  getClasses,
  getClassMembers,
  getClassReport,
  getClassReportCsv,
  getInvites,
  getMyOrgs,
  getOrg,
  getOrgMembers,
  inviteLearners,
  inviteStaff,
  removeMember,
  revokeInvite,
} from '@/lib/b2b-api';
import { getApi } from '@/lib/api';
import { useLocalized } from '@/lib/localized';
import { getWritingTasks } from '@/lib/writing-api';
import { getSpeakingTasks } from '@/lib/speech-api';
import type { TestSetSummary } from '@allingo/schemas/api/core';
import type { LessonSummary } from '@allingo/schemas/api/lessons';

const SELECT = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm';
const emailsOf = (text: string) => [...new Set(text.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => /.+@.+\..+/.test(x)))];

function useErrorToast() {
  const t = useTranslations('b2b');
  return (err: unknown) => {
    const reason = b2bErrorKey(err);
    toast.error(reason && t.has(`errors.${reason}`) ? t(`errors.${reason}` as never) : t('errors.generic'));
  };
}

// ------------------------------------------------------------------ danh sách tổ chức
export function OrgHomePage() {
  const t = useTranslations('b2b');
  const orgs = useQuery({ queryKey: b2bKeys.myOrgs, queryFn: getMyOrgs });
  const [open, setOpen] = React.useState(false);
  return (
    <div className="space-y-6" data-testid="org-home">
      <PageHeader
        title={t('home.title')}
        description={t('home.desc')}
        actions={
          <Button variant="navy" onClick={() => setOpen(true)} data-testid="org-create-open">
            <Plus aria-hidden />
            {t('home.create')}
          </Button>
        }
      />
      {orgs.isPending ? (
        <CardSkeleton lines={3} />
      ) : orgs.isError ? (
        <ErrorState error={orgs.error} onRetry={() => void orgs.refetch()} />
      ) : orgs.data.length === 0 ? (
        <EmptyState title={t('home.emptyTitle')} description={t('home.emptyDesc')} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2" data-testid="org-list">
          {orgs.data.map((m) => (
            <li key={m.org.id}>
              <Card>
                <CardContent className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{m.org.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {t(`roles.${m.role}`)}
                      {m.class ? ` · ${m.class.name}` : ''}
                    </p>
                  </div>
                  {m.role === 'learner' ? (
                    <Link href="/assignments" className={buttonVariants({ variant: 'outline', size: 'sm' })} data-testid={`org-open-${m.org.id}`}>
                      {t('home.myAssignments')}
                    </Link>
                  ) : (
                    <Link href={`/org/${m.org.id}`} className={buttonVariants({ variant: 'navy', size: 'sm' })} data-testid={`org-open-${m.org.id}`}>
                      {t('home.manage')}
                    </Link>
                  )}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <CreateOrgDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}

function CreateOrgDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useTranslations('b2b');
  const qc = useQueryClient();
  const router = useRouter();
  const onError = useErrorToast();
  const [name, setName] = React.useState('');
  const [type, setType] = React.useState<(typeof ORG_TYPES)[number]>('center');
  const create = useMutation({
    mutationFn: () => createOrg({ name: name.trim(), type }),
    onSuccess: (org) => {
      void qc.invalidateQueries({ queryKey: b2bKeys.myOrgs });
      onOpenChange(false);
      router.push(`/org/${org.id}`);
    },
    onError,
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('home.createTitle')}</DialogTitle>
          <DialogDescription>{t('home.createDesc')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="org-name">{t('fields.orgName')}</Label>
            <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} data-testid="org-name" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="org-type">{t('fields.orgType')}</Label>
            <select id="org-type" className={SELECT} value={type} onChange={(e) => setType(e.target.value as typeof type)} data-testid="org-type">
              {ORG_TYPES.map((x) => (
                <option key={x} value={x}>
                  {t(`orgTypes.${x}`)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="navy" disabled={name.trim().length < 2 || create.isPending} onClick={() => create.mutate()} data-testid="org-create">
            {t('home.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ chi tiết tổ chức
const ORG_TABS = ['classes', 'members', 'seats', 'billing'] as const;
type OrgTab = (typeof ORG_TABS)[number];

export function OrgDetailPage({ orgId }: { orgId: string }) {
  const t = useTranslations('b2b');
  const org = useQuery({ queryKey: b2bKeys.org(orgId), queryFn: () => getOrg(orgId) });
  // Đợt 6: liên kết từ thông báo báo giá → /org/<id>?tab=billing&quote=<id>
  const search = useSearchParams();
  const initialTab = search.get('tab');
  const [tab, setTab] = React.useState<OrgTab>((ORG_TABS as readonly string[]).includes(initialTab ?? '') ? (initialTab as OrgTab) : 'classes');
  if (org.isPending) return <CardSkeleton lines={4} />;
  if (org.isError) return <ErrorState error={org.error} onRetry={() => void org.refetch()} />;
  const o = org.data;
  const admin = o.my_role === 'org_admin' || o.my_role === 'platform_admin';
  const tabs = admin ? ORG_TABS : (['classes'] as const);
  return (
    <div className="space-y-6" data-testid="org-detail" data-role={o.my_role}>
      <PageHeader title={o.name} description={`${t(`orgTypes.${o.type}`)} · ${t(`roles.${o.my_role}`)}`} actions={<Link href="/org" className={buttonVariants({ variant: 'outline' })}>{t('back')}</Link>} />
      <SeatSummary org={o} />
      {tabs.length > 1 ? (
        <Tabs value={tab} onValueChange={(v) => setTab(v as OrgTab)}>
          <TabsList aria-label={o.name} className="max-w-full flex-wrap justify-start">
            {tabs.map((k) => (
              <TabsTrigger key={k} value={k} data-testid={`org-tab-${k}`}>
                {t(`tabs.${k}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      ) : null}
      <div role="tabpanel" aria-label={t(`tabs.${tab}`)}>
        {tab === 'classes' ? <ClassesPanel org={o} admin={admin} /> : null}
        {tab === 'members' && admin ? <MembersPanel orgId={orgId} /> : null}
        {tab === 'seats' && admin ? <CreditsPanel org={o} /> : null}
        {tab === 'billing' && admin ? <QuotesPanel orgId={orgId} focusId={search.get('quote')} /> : null}
      </div>
    </div>
  );
}

function SeatSummary({ org }: { org: Organization }) {
  const t = useTranslations('b2b');
  const f = useFormatter();
  return (
    <div className="grid gap-3 sm:grid-cols-3" data-testid="org-seats">
      <Card>
        <CardContent className="p-4">
          <p className="text-sm text-muted-foreground">{t('seats.title')}</p>
          <p className="tabular text-2xl font-bold" data-testid="org-seats-used">
            {org.seats_used}/{org.seats}
          </p>
          <p className="text-xs text-muted-foreground">{org.seats_pending ? t('seats.pending', { count: org.seats_pending }) : org.seats ? t('seats.validTo', { date: org.seats_valid_to ? f.dateTime(new Date(org.seats_valid_to), { dateStyle: 'medium' }) : '—' }) : t('seats.none')}</p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-4">
          <p className="text-sm text-muted-foreground">{t('credits.title')}</p>
          <p className="tabular text-2xl font-bold" data-testid="org-credits">
            {f.number(org.credits)}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-4 text-sm text-muted-foreground">{t('seats.hint')}</CardContent>
      </Card>
    </div>
  );
}

function ClassesPanel({ org, admin }: { org: Organization; admin: boolean }) {
  const t = useTranslations('b2b');
  const classes = useQuery({ queryKey: b2bKeys.classes(org.id), queryFn: () => getClasses(org.id) });
  const [open, setOpen] = React.useState(false);
  return (
    <section className="space-y-3" aria-labelledby="org-classes-h">
      <div className="flex items-center justify-between gap-2">
        <h2 id="org-classes-h" className="text-lg font-semibold">
          {t('tabs.classes')}
        </h2>
        {admin ? (
          <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="class-create-open">
            <Plus aria-hidden />
            {t('classes.create')}
          </Button>
        ) : null}
      </div>
      {classes.isPending ? (
        <CardSkeleton lines={2} />
      ) : classes.isError ? (
        <ErrorState error={classes.error} onRetry={() => void classes.refetch()} />
      ) : classes.data.data.length === 0 ? (
        <EmptyState title={t('classes.emptyTitle')} description={admin ? t('classes.emptyDesc') : t('classes.emptyTeacher')} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2" data-testid="class-list">
          {classes.data.data.map((c) => (
            <li key={c.id}>
              <Link href={`/org/${org.id}/classes/${c.id}`} className="block rounded-lg border border-border p-4 hover:bg-muted/40" data-testid={`class-${c.id}`}>
                <p className="font-semibold">{c.name}</p>
                <p className="text-sm text-muted-foreground">
                  {c.program ? c.program.toUpperCase() : t('classes.anyProgram')} · {t('classes.members', { count: c.member_count })}
                  {c.pending_invites ? ` · ${t('classes.pending', { count: c.pending_invites })}` : ''}
                </p>
                <p className="text-xs text-muted-foreground">{c.teacher?.display_name ? t('classes.teacher', { name: c.teacher.display_name }) : t('classes.noTeacher')}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {admin ? <CreateClassDialog orgId={org.id} open={open} onOpenChange={setOpen} /> : null}
    </section>
  );
}

function CreateClassDialog({ orgId, open, onOpenChange }: { orgId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useTranslations('b2b');
  const qc = useQueryClient();
  const onError = useErrorToast();
  const members = useQuery({ queryKey: b2bKeys.members(orgId), queryFn: () => getOrgMembers(orgId), enabled: open });
  const [name, setName] = React.useState('');
  const [program, setProgram] = React.useState('toeic');
  const [teacher, setTeacher] = React.useState('');
  const staff = (members.data?.data ?? []).filter((m) => m.role !== 'learner');
  const create = useMutation({
    mutationFn: () => createClass(orgId, { name: name.trim(), program: (program || null) as never, teacher_user_id: teacher || null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: b2bKeys.classes(orgId) });
      onOpenChange(false);
      setName('');
      toast.success(t('classes.created'));
    },
    onError,
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('classes.create')}</DialogTitle>
          <DialogDescription>{t('classes.createDesc')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="class-name">{t('fields.className')}</Label>
            <Input id="class-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} data-testid="class-name" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="class-program">{t('fields.program')}</Label>
            <select id="class-program" className={SELECT} value={program} onChange={(e) => setProgram(e.target.value)} data-testid="class-program">
              {['toeic', 'ielts', 'jlpt', 'hsk'].map((p) => (
                <option key={p} value={p}>
                  {p.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="class-teacher">{t('fields.teacher')}</Label>
            <select id="class-teacher" className={SELECT} value={teacher} onChange={(e) => setTeacher(e.target.value)} data-testid="class-teacher">
              <option value="">{t('classes.noTeacher')}</option>
              {staff.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.display_name ?? m.email}
                </option>
              ))}
            </select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="navy" disabled={!name.trim() || create.isPending} onClick={() => create.mutate()} data-testid="class-create">
            {t('classes.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MembersPanel({ orgId }: { orgId: string }) {
  const t = useTranslations('b2b');
  const qc = useQueryClient();
  const onError = useErrorToast();
  const members = useQuery({ queryKey: b2bKeys.members(orgId), queryFn: () => getOrgMembers(orgId) });
  const invites = useQuery({ queryKey: b2bKeys.invites(orgId), queryFn: () => getInvites(orgId) });
  const [emails, setEmails] = React.useState('');
  const [role, setRole] = React.useState<'teacher' | 'org_admin'>('teacher');
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: b2bKeys.members(orgId) });
    void qc.invalidateQueries({ queryKey: b2bKeys.invites(orgId) });
    void qc.invalidateQueries({ queryKey: b2bKeys.org(orgId) });
  };
  const invite = useMutation({
    mutationFn: () => inviteStaff(orgId, emailsOf(emails), role),
    onSuccess: (r) => {
      setEmails('');
      refresh();
      toast.success(t('members.invited', { count: r.invited.length, skipped: r.skipped.length }));
    },
    onError,
  });
  const remove = useMutation({ mutationFn: (userId: string) => removeMember(orgId, userId), onSuccess: refresh, onError });
  const revoke = useMutation({ mutationFn: (id: string) => revokeInvite(orgId, id), onSuccess: refresh, onError });
  return (
    <section className="space-y-4" data-testid="org-members">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('members.inviteTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Label htmlFor="staff-emails">{t('fields.emails')}</Label>
          <Textarea id="staff-emails" value={emails} onChange={(e) => setEmails(e.target.value)} rows={2} placeholder={t('fields.emailsHint')} data-testid="staff-emails" />
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="staff-role">
              {t('fields.role')}
            </label>
            <select id="staff-role" className={cn(SELECT, 'w-auto')} value={role} onChange={(e) => setRole(e.target.value as typeof role)} data-testid="staff-role">
              <option value="teacher">{t('roles.teacher')}</option>
              <option value="org_admin">{t('roles.org_admin')}</option>
            </select>
            <Button variant="navy" disabled={!emailsOf(emails).length || invite.isPending} onClick={() => invite.mutate()} data-testid="staff-invite">
              {t('members.invite')}
            </Button>
          </div>
        </CardContent>
      </Card>
      <MemberTable rows={members.data?.data ?? []} loading={members.isPending} onRemove={(id) => remove.mutate(id)} />
      <InviteList invites={invites.data?.data ?? []} onRevoke={(id) => revoke.mutate(id)} />
    </section>
  );
}

function MemberTable({ rows, loading, onRemove }: { rows: Array<{ user_id: string; display_name: string | null; email: string | null; role: string; class_name: string | null }>; loading: boolean; onRemove?: (id: string) => void }) {
  const t = useTranslations('b2b');
  if (loading) return <CardSkeleton lines={2} />;
  if (!rows.length) return <p className="text-sm text-muted-foreground">{t('members.empty')}</p>;
  return (
    // Bảng cuộn ngang trên mobile: vùng cuộn phải focus được bằng bàn phím (axe scrollable-region-focusable)
    <div className="overflow-x-auto rounded-lg border border-border" role="region" aria-label={t('members.name')} tabIndex={0}>
      <table className="w-full text-sm" data-testid="member-table">
        <thead className="bg-muted/40 text-left">
          <tr>
            <th scope="col" className="px-3 py-2">{t('members.name')}</th>
            <th scope="col" className="px-3 py-2">{t('fields.role')}</th>
            <th scope="col" className="px-3 py-2">{t('members.class')}</th>
            {onRemove ? <th scope="col" className="px-3 py-2"><span className="sr-only">{t('members.remove')}</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.user_id} className="border-t border-border" data-testid="member-row" data-role={m.role}>
              <td className="px-3 py-2">
                <span className="font-medium">{m.display_name ?? '—'}</span>
                <span className="block text-xs text-muted-foreground">{m.email}</span>
              </td>
              <td className="px-3 py-2">{t(`roles.${m.role}` as never)}</td>
              <td className="px-3 py-2">{m.class_name ?? '—'}</td>
              {onRemove ? (
                <td className="px-3 py-2 text-right">
                  <Button variant="ghost" size="icon" aria-label={t('members.removeOf', { name: m.display_name ?? m.email ?? '' })} onClick={() => onRemove(m.user_id)} data-testid="member-remove">
                    <Trash2 aria-hidden />
                  </Button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InviteList({ invites, onRevoke }: { invites: Array<{ id: string; email: string; role: string; class_name: string | null }>; onRevoke: (id: string) => void }) {
  const t = useTranslations('b2b');
  if (!invites.length) return null;
  return (
    <div className="space-y-2" data-testid="invite-list">
      <h3 className="text-sm font-semibold">{t('members.pendingTitle')}</h3>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {invites.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm" data-testid="invite-row">
            <span className="min-w-0 truncate">
              {i.email} · {t(`roles.${i.role}` as never)}
              {i.class_name ? ` · ${i.class_name}` : ''}
            </span>
            <Button variant="ghost" size="sm" onClick={() => onRevoke(i.id)} data-testid="invite-revoke">
              {t('members.revoke')}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CreditsPanel({ org }: { org: Organization }) {
  const t = useTranslations('b2b');
  const qc = useQueryClient();
  const onError = useErrorToast();
  const members = useQuery({ queryKey: b2bKeys.members(org.id), queryFn: () => getOrgMembers(org.id) });
  const [user, setUser] = React.useState('');
  const [amount, setAmount] = React.useState('100');
  const alloc = useMutation({
    mutationFn: () => allocateCredits(org.id, user, Number(amount)),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: b2bKeys.org(org.id) });
      toast.success(t('credits.allocated', { balance: r.org_balance }));
    },
    onError,
  });
  return (
    <Card data-testid="org-credits-panel">
      <CardHeader>
        <CardTitle className="text-base">{t('credits.allocateTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="alloc-user">{t('credits.member')}</Label>
          <select id="alloc-user" className={SELECT} value={user} onChange={(e) => setUser(e.target.value)} data-testid="alloc-user">
            <option value="">{t('credits.pick')}</option>
            {(members.data?.data ?? []).map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.display_name ?? m.email}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="alloc-amount">{t('credits.amount')}</Label>
          <Input id="alloc-amount" type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="alloc-amount" />
        </div>
        <Button variant="navy" disabled={!user || !(Number(amount) > 0) || alloc.isPending} onClick={() => alloc.mutate()} data-testid="alloc-submit">
          {t('credits.allocate')}
        </Button>
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------------ chi tiết lớp
const CLASS_TABS = ['learners', 'assignments', 'report'] as const;
type ClassTab = (typeof CLASS_TABS)[number];

export function ClassDetailPage({ orgId, classId }: { orgId: string; classId: string }) {
  const t = useTranslations('b2b');
  const [tab, setTab] = React.useState<ClassTab>('learners');
  const members = useQuery({ queryKey: b2bKeys.classMembers(classId), queryFn: () => getClassMembers(classId) });
  const report = useQuery({ queryKey: b2bKeys.report(classId, '', ''), queryFn: () => getClassReport(classId) });
  if (report.isPending) return <CardSkeleton lines={4} />;
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const cls = report.data.class;
  return (
    <div className="space-y-6" data-testid="class-detail">
      <PageHeader
        title={cls.name}
        description={cls.program ? cls.program.toUpperCase() : t('classes.anyProgram')}
        actions={
          <Link href={`/org/${orgId}`} className={buttonVariants({ variant: 'outline' })} data-testid="class-back">
            {t('back')}
          </Link>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setTab(v as ClassTab)}>
        <TabsList aria-label={cls.name} className="max-w-full flex-wrap justify-start">
          {CLASS_TABS.map((k) => (
            <TabsTrigger key={k} value={k} data-testid={`class-tab-${k}`}>
              {t(`classTabs.${k}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div role="tabpanel" aria-label={t(`classTabs.${tab}`)}>
        {tab === 'learners' ? <LearnersPanel classId={classId} rows={members.data?.data ?? []} loading={members.isPending} /> : null}
        {tab === 'assignments' ? <AssignmentsPanel classId={classId} program={cls.program} /> : null}
        {tab === 'report' ? <ReportPanel classId={classId} /> : null}
      </div>
    </div>
  );
}

function LearnersPanel({ classId, rows, loading }: { classId: string; rows: Parameters<typeof MemberTable>[0]['rows']; loading: boolean }) {
  const t = useTranslations('b2b');
  const qc = useQueryClient();
  const onError = useErrorToast();
  const [emails, setEmails] = React.useState('');
  const invite = useMutation({
    mutationFn: () => inviteLearners(classId, emailsOf(emails)),
    onSuccess: (r) => {
      setEmails('');
      void qc.invalidateQueries({ queryKey: ['b2b'] });
      toast.success(t('members.invited', { count: r.invited.length, skipped: r.skipped.length }));
    },
    onError,
  });
  return (
    <section className="space-y-4" data-testid="class-learners">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('learners.inviteTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Label htmlFor="learner-emails">{t('fields.emails')}</Label>
          <Textarea id="learner-emails" value={emails} onChange={(e) => setEmails(e.target.value)} rows={3} placeholder={t('fields.emailsHint')} data-testid="learner-emails" />
          <p className="text-xs text-muted-foreground">{t('learners.inviteHint')}</p>
          <Button variant="navy" disabled={!emailsOf(emails).length || invite.isPending} onClick={() => invite.mutate()} data-testid="learner-invite">
            {t('members.invite')}
          </Button>
        </CardContent>
      </Card>
      <MemberTable rows={rows} loading={loading} />
    </section>
  );
}

type ContentOption = { id: string; label: string };

/** Nội dung có thể giao theo loại: đề (theo chương trình của lớp), Writing/Speaking lẻ, bài học – chỉ bản đã phát hành (API kiểm lại) */
function useContentOptions(program: string | null, taskType: AssignmentTaskType): { options: ContentOption[]; loading: boolean } {
  const loc = useLocalized();
  const p = program ?? 'toeic';
  const q = useQuery({
    queryKey: ['b2b', 'content', p, taskType],
    queryFn: async (): Promise<ContentOption[]> => {
      if (taskType === 'full_test' || taskType === 'part_drill') {
        const r = unwrap(await getApi().GET('/programs/{program}/test-sets', { params: { path: { program: p as never }, query: { limit: 100 } as never } })) as unknown as { data: TestSetSummary[] };
        return r.data.filter((s) => (taskType === 'full_test' ? s.kind === 'full' : s.kind === 'part_drill' || s.kind === 'mini')).map((s) => ({ id: s.id, label: loc(s.title) || s.code }));
      }
      if (taskType === 'lesson') {
        const r = unwrap(await getApi().GET('/lessons', { params: { query: { program: p, limit: 100 } as never } })) as unknown as { data: LessonSummary[] };
        return r.data.map((l) => ({ id: l.id, label: loc(l.title) }));
      }
      const r = taskType === 'writing' ? await getWritingTasks(p) : await getSpeakingTasks(p);
      return r.data.map((x) => ({ id: x.question_id, label: `${x.task_type.toUpperCase()} · ${x.stem.slice(0, 70)}` }));
    },
  });
  return { options: q.data ?? [], loading: q.isPending };
}

function AssignmentsPanel({ classId, program }: { classId: string; program: string | null }) {
  const t = useTranslations('b2b');
  const f = useFormatter();
  const qc = useQueryClient();
  const onError = useErrorToast();
  const list = useQuery({ queryKey: b2bKeys.assignments(classId), queryFn: () => getAssignments(classId) });
  const [taskType, setTaskType] = React.useState<AssignmentTaskType>('part_drill');
  const [refId, setRefId] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [due, setDue] = React.useState('');
  const content = useContentOptions(program, taskType);
  const create = useMutation({
    mutationFn: () => createAssignment(classId, { title: title.trim() || content.options.find((o) => o.id === refId)?.label || t('assignments.untitled'), task_type: taskType, ref_type: ASSIGNMENT_REF_OF[taskType], ref_id: refId, due_at: due ? new Date(`${due}T23:59:00+07:00`).toISOString() : null }),
    onSuccess: () => {
      setTitle('');
      setRefId('');
      void qc.invalidateQueries({ queryKey: b2bKeys.assignments(classId) });
      toast.success(t('assignments.created'));
    },
    onError,
  });
  return (
    <section className="space-y-4" data-testid="class-assignments">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('assignments.createTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="as-type">{t('assignments.type')}</Label>
            <select id="as-type" className={SELECT} value={taskType} onChange={(e) => { setTaskType(e.target.value as AssignmentTaskType); setRefId(''); }} data-testid="as-type">
              {(['part_drill', 'full_test', 'lesson', 'writing', 'speaking'] as const).map((x) => (
                <option key={x} value={x}>
                  {t(`taskTypes.${x}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="as-ref">{t('assignments.content')}</Label>
            <select id="as-ref" className={SELECT} value={refId} onChange={(e) => setRefId(e.target.value)} disabled={content.loading} data-testid="as-ref">
              <option value="">{t('assignments.pick')}</option>
              {content.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="as-title">{t('assignments.titleLabel')}</Label>
            <Input id="as-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder={t('assignments.titleHint')} data-testid="as-title" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="as-due">{t('assignments.due')}</Label>
            <Input id="as-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} data-testid="as-due" />
          </div>
          <div className="sm:col-span-2">
            <Button variant="navy" disabled={!refId || create.isPending} onClick={() => create.mutate()} data-testid="as-create">
              {t('assignments.create')}
            </Button>
          </div>
        </CardContent>
      </Card>
      {list.isPending ? (
        <CardSkeleton lines={2} />
      ) : !list.data?.data.length ? (
        <p className="text-sm text-muted-foreground">{t('assignments.empty')}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border" data-testid="assignment-list">
          {list.data.data.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm" data-testid="assignment-row">
              <span className="min-w-0">
                <span className="font-medium">{a.title}</span>
                <span className="block text-xs text-muted-foreground">
                  {t(`taskTypes.${a.task_type}` as never)}
                  {a.due_at ? ` · ${t('assignments.dueOn', { date: f.dateTime(new Date(a.due_at), { dateStyle: 'medium' }) })}` : ''}
                </span>
              </span>
              <Badge variant="secondary" data-testid="assignment-progress">
                {t('assignments.progress', { done: a.completed_count, total: a.learner_count })}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ReportPanel({ classId }: { classId: string }) {
  const t = useTranslations('b2b');
  const f = useFormatter();
  const report = useQuery({ queryKey: b2bKeys.report(classId, '', ''), queryFn: () => getClassReport(classId) });
  const download = async () => {
    const csv = await getClassReportCsv(classId);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `class-report-${report.data?.from ?? ''}-${report.data?.to ?? ''}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  if (report.isPending) return <CardSkeleton lines={3} />;
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const r = report.data;
  return (
    <section className="space-y-4" data-testid="class-report">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{t('report.range', { from: r.from, to: r.to })}</p>
        <Button variant="outline" size="sm" onClick={() => void download()} data-testid="report-csv">
          <Download aria-hidden />
          {t('report.csv')}
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        {(
          [
            ['learners', r.summary.learners],
            ['assignments', r.summary.assignments],
            ['avgCompletion', r.summary.avg_completion === null ? '—' : `${r.summary.avg_completion}%`],
            ['avgScaled', r.summary.avg_scaled ?? '—'],
          ] as const
        ).map(([k, v]) => (
          <Card key={k}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{t(`report.${k}`)}</p>
              <p className="tabular text-xl font-bold" data-testid={`report-${k}`}>
                {v}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="overflow-x-auto rounded-lg border border-border" role="region" aria-label={t('classTabs.report')} tabIndex={0}>
        <table className="w-full text-sm" data-testid="report-table">
          <thead className="bg-muted/40 text-left">
            <tr>
              <th scope="col" className="px-3 py-2">{t('members.name')}</th>
              <th scope="col" className="px-3 py-2">{t('report.done')}</th>
              <th scope="col" className="px-3 py-2">{t('report.scaled')}</th>
              <th scope="col" className="px-3 py-2">{t('report.attempts')}</th>
              <th scope="col" className="px-3 py-2">{t('report.minutes')}</th>
              <th scope="col" className="px-3 py-2">{t('report.lastActive')}</th>
            </tr>
          </thead>
          <tbody>
            {r.learners.map((l) => (
              <tr key={l.user_id} className="border-t border-border" data-testid="report-row">
                <td className="px-3 py-2 font-medium">{l.display_name ?? '—'}</td>
                <td className="tabular px-3 py-2">
                  {l.assignments_done}/{l.assignments_total}
                  {l.completion_rate !== null ? ` (${l.completion_rate}%)` : ''}
                </td>
                <td className="tabular px-3 py-2">{l.latest_scaled ?? '—'}</td>
                <td className="tabular px-3 py-2">{l.attempts}</td>
                <td className="tabular px-3 py-2">{l.study_minutes}</td>
                <td className="px-3 py-2">{l.last_active_at ? f.dateTime(new Date(l.last_active_at), { dateStyle: 'short' }) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{t('report.note')}</p>
    </section>
  );
}

