'use client';

import * as React from 'react';
import { AlertTriangle, CheckCircle2, Trash2 } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
} from '@allingo/ui';
import { ApiError, unwrap } from '@allingo/api-client';
import { Link } from '@/i18n/navigation';
import { getApi } from '@/lib/api';
import { logout } from '@/lib/auth';
import { useMe } from '@/lib/queries';
import { useClientValue } from '@/lib/use-mounted';

/**
 * v1.2 – R4 – tự xoá tài khoản (App Store 5.1.1(v), Google Play "Account deletion", PDPL): `DELETE /me` → 202 `{status, due_at,
 * request_id}`; API thu hồi MỌI phiên ngay, job `iam.purge` xoá dữ liệu khi đến hạn (72 giờ). Không có endpoint huỷ yêu cầu.
 * Đã có yêu cầu → 409 `conflict` kèm `details.due_at` (coi như đã lên lịch). Xong → đăng xuất (xoá cookie) và tải lại trang công
 * khai /legal/account-deletion?requested=<due_at> (điều hướng cứng – tránh AuthGate của khu học chuyển về trang chủ trước).
 */

export const ACCOUNT_DELETION_PATH = '/legal/account-deletion';

/** Gửi yêu cầu xoá; trả `due_at` (ISO) – cả khi đã có yêu cầu trước đó (409 kèm due_at) */
export async function requestAccountDeletion(): Promise<string | null> {
  try {
    const r = unwrap(await getApi().DELETE('/me')) as unknown as { due_at?: string };
    return r.due_at ?? null;
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) {
      const due = (err.details as { due_at?: unknown } | undefined)?.due_at;
      return typeof due === 'string' ? due : null;
    }
    throw err;
  }
}

/** Đường dẫn trang công khai sau khi gửi yêu cầu (có `requested` = hạn xoá) */
export function deletionDonePath(locale: string, dueAt: string | null): string {
  const q = dueAt ? `?requested=${encodeURIComponent(dueAt)}` : '?requested=1';
  return `/${locale}${ACCOUNT_DELETION_PATH}${q}`;
}

export function DeleteAccountDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations('accountDeletion.dialog');
  const locale = useLocale();
  const [ack, setAck] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const id = React.useId();

  const confirm = async () => {
    setPending(true);
    setError(null);
    try {
      const due = await requestAccountDeletion();
      // Phiên đã bị thu hồi ở server – gọi logout để xoá cookie (lỗi 401 bỏ qua)
      await logout().catch(() => undefined);
      window.location.replace(deletionDonePath(locale, due));
    } catch {
      setError(t('failed'));
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)} data-testid="delete-account-dialog">
      <DialogContent>
        <DialogClose aria-label={t('cancel')} />
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="size-5 text-destructive" aria-hidden />
            {t('title')}
          </DialogTitle>
          <DialogDescription>{t('desc')}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ack && !pending) void confirm();
          }}
        >
          <label htmlFor={`${id}-ack`} className="flex items-start gap-2 text-sm">
            <input
              id={`${id}-ack`}
              type="checkbox"
              className="mt-0.5 size-4 accent-[var(--color-destructive)]"
              checked={ack}
              onChange={(e) => setAck(e.target.checked)}
              data-testid="delete-account-ack"
            />
            {t('ack')}
          </label>
          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive" data-testid="delete-account-error">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              {t('cancel')}
            </Button>
            <Button type="submit" variant="destructive" disabled={!ack || pending} data-testid="delete-account-confirm">
              {pending ? <Spinner aria-hidden /> : <Trash2 aria-hidden />}
              {t('confirm')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Thẻ "Xoá tài khoản" trong Cài đặt (khu học – đã đăng nhập) */
export function DeleteAccountCard() {
  const t = useTranslations('accountDeletion.action');
  const [open, setOpen] = React.useState(false);
  return (
    <Card className="border-destructive/40 lg:col-span-2" data-testid="delete-account-card">
      <CardHeader>
        <CardTitle>{t('cardTitle')}</CardTitle>
        <CardDescription>{t('cardDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3">
        <Button variant="outline" className="text-destructive" onClick={() => setOpen(true)} data-testid="delete-account-open">
          <Trash2 aria-hidden />
          {t('button')}
        </Button>
        <Link href={ACCOUNT_DELETION_PATH} className="text-sm text-primary underline-offset-4 hover:underline">
          {t('learnMore')}
        </Link>
      </CardContent>
      {open ? <DeleteAccountDialog open={open} onOpenChange={setOpen} /> : null}
    </Card>
  );
}

/** Đọc `?requested=` ở client (trang công khai – không dùng useSearchParams/Suspense; server snapshot = null) */
function useRequestedParam(): string | null {
  return useClientValue(() => new URLSearchParams(window.location.search).get('requested'), null);
}

/**
 * Khối hành động trên trang công khai /legal/account-deletion: vừa gửi yêu cầu → thông báo hạn xoá; đã đăng nhập → nút xoá;
 * chưa đăng nhập → mời đăng nhập (Google Play: xoá được trên web, không cần cài lại app).
 */
export function AccountDeletionAction() {
  const t = useTranslations('accountDeletion.action');
  const format = useFormatter();
  const requested = useRequestedParam();
  const me = useMe({ enabled: requested === null });
  const [open, setOpen] = React.useState(false);

  if (requested !== null) {
    const ms = Date.parse(requested);
    const date = Number.isFinite(ms) ? format.dateTime(new Date(ms), { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }) : '72h';
    return (
      <Alert variant="success" data-testid="deletion-scheduled">
        <CheckCircle2 aria-hidden />
        <AlertTitle>{t('scheduledTitle')}</AlertTitle>
        <AlertDescription>{t('scheduledDesc', { date })}</AlertDescription>
      </Alert>
    );
  }
  if (me.isPending) return <Spinner aria-hidden className="text-muted-foreground" />;
  if (!me.data) {
    return (
      <div className="flex flex-wrap items-center gap-3" data-testid="deletion-sign-in">
        <p className="text-sm text-muted-foreground">{t('signInPrompt')}</p>
        <Link href={`/login?next=${encodeURIComponent(ACCOUNT_DELETION_PATH)}`} className={buttonVariants({ variant: 'outline' })}>
          {t('signIn')}
        </Link>
      </div>
    );
  }
  return (
    <div>
      <Button variant="destructive" onClick={() => setOpen(true)} data-testid="delete-account-open">
        <Trash2 aria-hidden />
        {t('button')}
      </Button>
      {open ? <DeleteAccountDialog open={open} onOpenChange={setOpen} /> : null}
    </div>
  );
}
