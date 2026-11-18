'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, RefreshCw, Unplug } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Alert, AlertDescription, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Spinner } from '@allingo/ui';
import { Link, useRouter } from '@/i18n/navigation';
import { useMe } from '@/lib/queries';
import { authorizeCalendar, calendarErrorKey, connectCalendar, disconnectCalendar, getCalendarIntegration, integrationKeys, syncCalendar, type CalendarIntegration } from '@/lib/integrations-api';
import { PageHeader } from '@/components/page-header';
import { CardSkeleton, ErrorState } from '@/components/states';

/** Lý do lỗi có bản dịch riêng (integrations.calendar.errors.*) */
const KNOWN_ERRORS = new Set(['invalid_state', 'oauth_failed', 'scope_missing', 'no_refresh_token', 'redirect_uri_mismatch', 'google_unavailable', 'access_denied', 'reconnect_required', 'feature_disabled']);

/**
 * Cài đặt → Tích hợp `/settings/integrations` (Đợt 5, ADR-0047): kết nối Google Calendar để đưa lịch học 21 ngày tới vào lịch
 * "Allingo" riêng. Bấm kết nối → API cấp URL đồng ý (state gắn người dùng) → Google → route callback web → trang này nhận
 * `gcal_code`/`gcal_state`, gửi lên API rồi xoá query. Trạng thái lỗi/thu hồi hiển thị hướng dẫn kết nối lại.
 */
export function IntegrationsPage() {
  const t = useTranslations('integrations');
  return (
    <div className="mx-auto max-w-3xl space-y-6" data-testid="integrations-page">
      <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        {t('back')}
      </Link>
      <PageHeader title={t('title')} description={t('subtitle')} />
      <GoogleCalendarCard />
    </div>
  );
}

function GoogleCalendarCard() {
  const t = useTranslations('integrations.calendar');
  const fmt = useFormatter();
  const qc = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  const me = useMe();
  const status = useQuery({ queryKey: integrationKeys.calendar, queryFn: getCalendarIntegration });
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [callbackError, setCallbackError] = React.useState<string | null>(null);
  const handled = React.useRef(false);

  const errorText = (key: string | null) => t(`errors.${key && KNOWN_ERRORS.has(key) ? key : 'generic'}`);
  const setData = (d: CalendarIntegration) => qc.setQueryData(integrationKeys.calendar, d);

  const authorize = useMutation({
    mutationFn: authorizeCalendar,
    onSuccess: (r) => window.location.assign(r.authorize_url),
    onError: (err) => toast.error(errorText(calendarErrorKey(err))),
  });
  const connect = useMutation({
    mutationFn: connectCalendar,
    onSuccess: (d) => {
      setData(d);
      toast.success(t('connectedToast'));
      // Đồng bộ chạy nền – đọc lại trạng thái sau vài giây
      window.setTimeout(() => void qc.invalidateQueries({ queryKey: integrationKeys.calendar }), 3000);
    },
    onError: (err) => setCallbackError(calendarErrorKey(err)),
  });
  const sync = useMutation({
    mutationFn: syncCalendar,
    onSuccess: (r) => {
      toast.success(r.status === 'queued' ? t('syncQueued') : t('syncedToast'));
      void qc.invalidateQueries({ queryKey: integrationKeys.calendar });
    },
    onError: (err) => {
      toast.error(errorText(calendarErrorKey(err)));
      void qc.invalidateQueries({ queryKey: integrationKeys.calendar });
    },
  });
  const disconnect = useMutation({
    mutationFn: disconnectCalendar,
    onSuccess: () => {
      setConfirmOpen(false);
      toast.success(t('disconnectedToast'));
      void qc.invalidateQueries({ queryKey: integrationKeys.calendar });
    },
    onError: (err) => toast.error(errorText(calendarErrorKey(err))),
  });

  // Quay về từ Google: đổi code một lần (StrictMode gọi effect hai lần – code chỉ dùng được một lần) rồi xoá query khỏi URL
  const code = params.get('gcal_code');
  const state = params.get('gcal_state');
  const denied = params.get('gcal_error');
  const connectMutate = connect.mutate;
  React.useEffect(() => {
    if (handled.current || (!code && !denied)) return;
    handled.current = true;
    if (code && state) connectMutate({ code, state });
    else queueMicrotask(() => setCallbackError(denied === 'access_denied' ? 'access_denied' : 'oauth_failed'));
    router.replace('/settings/integrations');
  }, [code, state, denied, connectMutate, router]);

  const data = status.data;
  const busy = authorize.isPending || connect.isPending;
  const isGuest = !!me.data?.is_guest;

  return (
    <Card data-testid="gcal-card" data-connected={data?.connected ? 'true' : 'false'} data-status={data?.status ?? 'none'}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <CalendarDays className="size-5" aria-hidden />
          {t('title')}
          {data ? (
            <Badge variant={!data.connected ? 'outline' : data.status === 'active' ? 'success' : 'gold'} data-testid="gcal-status">
              {!data.connected ? t('notConnected') : data.status === 'revoked' ? t('statusRevoked') : data.status === 'error' ? t('statusError') : t('connected')}
            </Badge>
          ) : null}
        </CardTitle>
        <CardDescription>{t('desc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {status.isPending ? (
          <CardSkeleton lines={3} className="border-0 p-0" />
        ) : status.isError ? (
          <ErrorState error={status.error} onRetry={() => void status.refetch()} />
        ) : !data ? null : (
          <>
            {callbackError ? (
              <Alert variant="destructive" data-testid="gcal-error">
                <AlertDescription>{errorText(callbackError)}</AlertDescription>
              </Alert>
            ) : null}
            {connect.isPending ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Spinner aria-hidden />
                {t('connecting')}
              </p>
            ) : null}
            {data.status === 'revoked' ? (
              <Alert variant="gold" data-testid="gcal-revoked">
                <AlertDescription>{t('revokedHint')}</AlertDescription>
              </Alert>
            ) : data.status === 'error' ? (
              <Alert variant="gold" data-testid="gcal-sync-error">
                <AlertDescription>{t('errorHint')}</AlertDescription>
              </Alert>
            ) : null}
            {!data.available ? (
              <Alert variant="info" data-testid="gcal-unavailable">
                <AlertDescription>{t('unavailable')}</AlertDescription>
              </Alert>
            ) : null}

            {data.connected ? (
              <dl className="grid gap-3 sm:grid-cols-3" data-testid="gcal-facts">
                <Fact label={t('calendarName')} value={data.calendar_name ?? '—'} />
                <Fact label={t('lastSynced')} value={data.last_synced_at ? fmt.dateTime(new Date(data.last_synced_at), { dateStyle: 'medium', timeStyle: 'short' }) : t('never')} />
                <Fact label={t('events')} value={t('eventsValue', { count: data.synced_events, days: data.window_days })} testId="gcal-events" />
              </dl>
            ) : null}

            <p className="text-sm text-muted-foreground">{t('privacy')}</p>
            <p className="text-xs text-muted-foreground">{t('freeNote')}</p>
            {data.mock ? <p className="text-xs text-muted-foreground" data-testid="gcal-mock">{t('mock')}</p> : null}

            {isGuest ? (
              <Alert variant="info">
                <AlertDescription>{t('guest')}</AlertDescription>
              </Alert>
            ) : data.available ? (
              <div className="flex flex-wrap gap-2">
                {!data.connected || data.status === 'revoked' ? (
                  <Button variant="navy" disabled={busy} onClick={() => authorize.mutate()} data-testid="gcal-connect">
                    {busy ? <Spinner aria-hidden /> : <CalendarDays aria-hidden />}
                    {data.connected ? t('reconnect') : t('connect')}
                  </Button>
                ) : (
                  <Button variant="outline" disabled={sync.isPending} onClick={() => sync.mutate()} data-testid="gcal-sync">
                    {sync.isPending ? <Spinner aria-hidden /> : <RefreshCw aria-hidden />}
                    {t('syncNow')}
                  </Button>
                )}
                {data.connected ? (
                  <Button variant="ghost" onClick={() => setConfirmOpen(true)} data-testid="gcal-disconnect">
                    <Unplug aria-hidden />
                    {t('disconnect')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </CardContent>
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('disconnectConfirmTitle')}</DialogTitle>
            <DialogDescription>{t('disconnectConfirmDesc')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              {t('cancel')}
            </Button>
            <Button variant="destructive" disabled={disconnect.isPending} onClick={() => disconnect.mutate()} data-testid="gcal-disconnect-confirm">
              {disconnect.isPending ? <Spinner aria-hidden /> : null}
              {t('disconnect')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function Fact({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="rounded-lg border p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm font-medium break-words" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}
