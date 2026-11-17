'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { ApiError, unwrap } from '@allingo/api-client';
import { b2bErrorKey } from './b2b-errors';
import { isProgramCode } from '@allingo/schemas/program/registry';
import type { MyAssignment } from '@allingo/schemas/api/b2b';
import { Alert, AlertDescription, AlertTitle, Badge, Button, buttonVariants, Card, CardContent, CardHeader, CardTitle, cn, Tabs, TabsList, TabsTrigger } from '@allingo/ui';
import { Link, useRouter } from '@/i18n/navigation';
import { PageHeader } from '@/components/page-header';
import { CardSkeleton, EmptyState, ErrorState } from '@/components/states';
import { acceptInvite, b2bKeys, getInvite, getMyAssignments } from '@/lib/b2b-api';
import { getApi } from '@/lib/api';
import type { TestSet } from '@/lib/types';
import { ProgramProvider } from '@/features/program/program-context';
import { StartAttemptDialog } from '@/features/test-sets/start-attempt-dialog';
import { useStartTestSet } from '@/features/test-sets/use-start-test-set';

const STATUS_VARIANT = { pending: 'secondary', done: 'success', overdue: 'destructive' } as const;

/** Đích của bài giao: bài học / Writing / Speaking lẻ là liên kết; đề (test_set) mở hộp thoại chọn chế độ rồi tạo lượt làm */
function assignmentHref(a: MyAssignment): string | null {
  if (!a.ref_id) return null;
  if (a.ref_type === 'lesson') return `/lessons/${a.ref_id}`;
  if (a.ref_type === 'question' && a.program && (a.task_type === 'writing' || a.task_type === 'speaking')) return `/${a.program}/${a.task_type}/${a.ref_id}`;
  return null;
}

function TestSetStart({ testSetId, label }: { testSetId: string; label: string }) {
  const ctl = useStartTestSet();
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const open = async () => {
    setBusy(true);
    try {
      const detail = unwrap(await getApi().GET('/test-sets/{testSetId}', { params: { path: { testSetId } } })) as unknown as TestSet;
      if (detail.in_progress_attempt_id) router.push(`/attempts/${detail.in_progress_attempt_id}`);
      else ctl.setTarget({ summary: detail });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant="navy" size="sm" onClick={() => void open()} disabled={busy} data-testid="assignment-start">
        {label}
      </Button>
      <StartAttemptDialog ctl={ctl} />
    </>
  );
}

function AssignmentAction({ a }: { a: MyAssignment }) {
  const t = useTranslations('b2b');
  const label = a.status === 'done' ? t('my.again') : t('my.start');
  if (a.ref_type === 'test_set' && a.ref_id && isProgramCode(a.program)) {
    return (
      <ProgramProvider program={a.program}>
        <TestSetStart testSetId={a.ref_id} label={label} />
      </ProgramProvider>
    );
  }
  const href = assignmentHref(a);
  if (!href) return null;
  return (
    <Link href={href} className={buttonVariants({ variant: a.status === 'done' ? 'outline' : 'navy', size: 'sm' })} data-testid="assignment-start">
      {label}
    </Link>
  );
}

function AssignmentItem({ a }: { a: MyAssignment }) {
  const t = useTranslations('b2b');
  const f = useFormatter();
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-testid="my-assignment" data-status={a.status}>
      <div className="min-w-0">
        <p className="font-medium">{a.title}</p>
        <p className="text-xs text-muted-foreground">
          {t(`taskTypes.${a.task_type}` as never)} · {a.class.name} · {a.org.name}
        </p>
        <p className="text-xs text-muted-foreground">
          {a.status === 'done' && a.completed_at
            ? t('my.doneOn', { date: f.dateTime(new Date(a.completed_at), { dateStyle: 'medium' }) })
            : a.due_at
              ? t('assignments.dueOn', { date: f.dateTime(new Date(a.due_at), { dateStyle: 'medium', timeStyle: 'short' }) })
              : t('my.noDue')}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Badge variant={STATUS_VARIANT[a.status]}>{t(`my.status.${a.status}`)}</Badge>
        <AssignmentAction a={a} />
      </div>
    </li>
  );
}

const FILTERS = ['pending', 'done', 'all'] as const;
type Filter = (typeof FILTERS)[number];

/** `/assignments` – bài được giao của học viên (mọi lớp/tổ chức), hoàn thành tự ghi nhận khi chấm xong */
export function MyAssignmentsPage() {
  const t = useTranslations('b2b');
  const [filter, setFilter] = React.useState<Filter>('pending');
  const list = useQuery({ queryKey: b2bKeys.myAssignments(filter), queryFn: () => getMyAssignments(filter) });
  return (
    <div className="space-y-6" data-testid="my-assignments">
      <PageHeader title={t('my.title')} description={t('my.desc')} />
      <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
        <TabsList aria-label={t('my.title')}>
          {FILTERS.map((k) => (
            <TabsTrigger key={k} value={k} data-testid={`my-filter-${k}`}>
              {t(`my.filters.${k}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div role="tabpanel" aria-label={t(`my.filters.${filter}`)}>
        {list.isPending ? (
          <CardSkeleton lines={3} />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : list.data.data.length === 0 ? (
          <EmptyState title={t('my.emptyTitle')} description={t('my.emptyDesc')} />
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border" data-testid="my-assignment-list">
            {list.data.data.map((a) => (
              <AssignmentItem key={a.id} a={a} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Thẻ "Bài được giao" trên trang Hôm nay – chỉ hiện khi có bài đang chờ */
export function TodayAssignmentsCard() {
  const t = useTranslations('b2b');
  const list = useQuery({ queryKey: b2bKeys.myAssignments('pending'), queryFn: () => getMyAssignments('pending'), staleTime: 60_000 });
  const rows = list.data?.data ?? [];
  if (!rows.length) return null;
  return (
    <Card data-testid="today-assignments">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <ClipboardList className="size-4" aria-hidden />
          {t('my.todayTitle', { count: rows.length })}
        </CardTitle>
        <Link href="/assignments" className={buttonVariants({ variant: 'link', size: 'sm' })} data-testid="today-assignments-all">
          {t('my.viewAll')}
        </Link>
      </CardHeader>
      <CardContent className="p-0">
        <ul className="divide-y divide-border border-t border-border">
          {rows.slice(0, 3).map((a) => (
            <AssignmentItem key={a.id} a={a} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/** `/org-invites/[token]` – xem và chấp nhận lời mời (đăng nhập đúng email được mời) */
export function InviteAcceptPage({ token }: { token: string }) {
  const t = useTranslations('b2b');
  const qc = useQueryClient();
  const router = useRouter();
  const invite = useQuery({ queryKey: b2bKeys.invite(token), queryFn: () => getInvite(token), retry: false });
  const accept = useMutation({
    mutationFn: () => acceptInvite(token),
    onSuccess: (m) => {
      void qc.invalidateQueries({ queryKey: ['b2b'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
      router.push(m.role === 'learner' ? '/assignments' : `/org/${m.org.id}`);
    },
  });
  if (invite.isPending) return <CardSkeleton lines={3} />;
  if (invite.isError) {
    const notFound = invite.error instanceof ApiError && invite.error.status === 404;
    return notFound ? <EmptyState title={t('invite.notFoundTitle')} description={t('invite.notFoundDesc')} /> : <ErrorState error={invite.error} onRetry={() => void invite.refetch()} />;
  }
  const i = invite.data;
  const reason = b2bErrorKey(accept.error);
  return (
    <div className="mx-auto max-w-lg space-y-6" data-testid="invite-accept" data-status={i.status}>
      <PageHeader title={t('invite.title')} />
      <Card>
        <CardContent className="space-y-3 p-6">
          <p className="text-lg font-semibold" data-testid="invite-org">
            {i.org.name}
          </p>
          <p className="text-sm text-muted-foreground">
            {i.class ? t('invite.asClass', { role: t(`roles.${i.role}`), class: i.class.name }) : t('invite.as', { role: t(`roles.${i.role}`) })}
          </p>
          <p className="text-sm text-muted-foreground">{t('invite.emailHint', { email: i.email_hint })}</p>
          {i.status !== 'pending' ? (
            <Alert data-testid="invite-closed">
              <AlertTitle>{t(`invite.closed.${i.status}`)}</AlertTitle>
            </Alert>
          ) : !i.email_matches ? (
            <Alert variant="destructive" data-testid="invite-mismatch">
              <AlertTitle>{t('invite.mismatchTitle')}</AlertTitle>
              <AlertDescription>{t('invite.mismatchDesc', { email: i.email_hint })}</AlertDescription>
            </Alert>
          ) : (
            <>
              {i.role === 'learner' ? <p className="text-sm">{t('invite.learnerNote')}</p> : null}
              {accept.isError ? (
                <Alert variant="destructive" data-testid="invite-error">
                  <AlertDescription>{reason && t.has(`errors.${reason}`) ? t(`errors.${reason}` as never) : t('errors.generic')}</AlertDescription>
                </Alert>
              ) : null}
              <Button variant="navy" className={cn('w-full')} onClick={() => accept.mutate()} disabled={accept.isPending} data-testid="invite-accept-btn">
                {t('invite.accept')}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
