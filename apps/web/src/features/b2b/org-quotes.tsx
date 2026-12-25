'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { b2bBuyerSchema, type B2BQuote } from '@allingo/schemas/api/b2b';
import { Badge, Button, buttonVariants, Card, CardContent, CardHeader, CardTitle, Input, Label } from '@allingo/ui';
import { Link } from '@/i18n/navigation';
import { acceptQuote, b2bKeys, getOrgQuotes, getQuotePdf, quoteKeys } from '@/lib/b2b-api';
import { CardSkeleton, EmptyState, ErrorState } from '@/components/states';
import { b2bErrorText } from './b2b-errors';

const STATUS_VARIANT: Record<B2BQuote['status'], 'default' | 'secondary' | 'outline' | 'destructive'> = {
  draft: 'outline',
  sent: 'default',
  accepted: 'secondary',
  paid: 'secondary',
  expired: 'outline',
  cancelled: 'destructive',
};

/**
 * Đợt 6 (S204) – báo giá ghế của tổ chức (quản trị tổ chức): danh sách, chi tiết, chấp thuận kèm thông tin xuất hoá đơn theo MST +
 * đồng ý điều khoản B2B (hợp đồng điện tử), hướng dẫn chuyển khoản / thanh toán online qua đơn hàng, tải PDF.
 */
export function QuotesPanel({ orgId, focusId }: { orgId: string; focusId?: string | null }) {
  const t = useTranslations('b2b.quotes');
  const q = useQuery({ queryKey: quoteKeys.org(orgId), queryFn: () => getOrgQuotes(orgId) });
  const [open, setOpen] = React.useState<string | null>(focusId ?? null);
  if (q.isPending) return <CardSkeleton lines={3} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const rows = q.data.data;
  if (!rows.length) return <EmptyState title={t('empty')} description={t('emptyHint')} />;
  // Mặc định: báo giá đang chờ khách (chấp thuận/thanh toán), không có → báo giá mới nhất (vd vừa thanh toán)
  const current =
    rows.find((r) => r.id === open) ??
    rows.find((r) => r.status === 'sent' || r.status === 'accepted') ??
    rows[0] ??
    null;
  return (
    <div className="space-y-4" data-testid="org-quotes">
      <ul className="grid gap-2" aria-label={t('title')}>
        {rows.map((r) => (
          <li key={r.id}>
            <QuoteRow quote={r} active={current?.id === r.id} onOpen={() => setOpen(r.id)} />
          </li>
        ))}
      </ul>
      {current ? <QuoteDetail orgId={orgId} quote={current} /> : null}
    </div>
  );
}

function QuoteRow({ quote, active, onOpen }: { quote: B2BQuote; active: boolean; onOpen: () => void }) {
  const t = useTranslations('b2b.quotes');
  const f = useFormatter();
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active ? 'true' : undefined}
      className={`flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-left text-sm transition-colors hover:bg-muted/60 ${active ? 'border-primary' : ''}`}
      data-testid="org-quote-row"
    >
      <span className="flex items-center gap-2 font-medium">
        <FileText className="size-4" aria-hidden />
        {quote.number}
        {quote.is_renewal ? <Badge variant="outline">{t('renewal')}</Badge> : null}
      </span>
      <span className="tabular text-muted-foreground">
        {t('summary', { seats: quote.seats, months: quote.months })}
      </span>
      <span className="tabular font-semibold">
        {f.number(quote.total, { style: 'currency', currency: 'VND', maximumFractionDigits: 0 })}
      </span>
      <Badge variant={STATUS_VARIANT[quote.status]}>{t(`status.${quote.status}`)}</Badge>
    </button>
  );
}

function QuoteDetail({ orgId, quote }: { orgId: string; quote: B2BQuote }) {
  const t = useTranslations('b2b.quotes');
  const f = useFormatter();
  const vnd = (n: number) => f.number(n, { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });
  const [busy, setBusy] = React.useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const blob = await getQuotePdf(orgId, quote.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `allingo-${quote.number}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t('pdfFailed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card data-testid="org-quote-detail" data-status={quote.status}>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-base">{t('detailTitle', { number: quote.number })}</CardTitle>
        <Button variant="outline" size="sm" onClick={() => void download()} disabled={busy} data-testid="quote-pdf">
          <Download aria-hidden />
          {t('pdf')}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <dt className="text-muted-foreground">{t('seatsMonths')}</dt>
          <dd className="tabular">{t('summary', { seats: quote.seats, months: quote.months })}</dd>
          <dt className="text-muted-foreground">{t('unitPrice')}</dt>
          <dd className="tabular">{t('perSeatMonth', { price: vnd(quote.unit_price) })}</dd>
          <dt className="text-muted-foreground">{t('subtotal')}</dt>
          <dd className="tabular">{vnd(quote.subtotal)}</dd>
          <dt className="text-muted-foreground">{t('discount', { pct: quote.discount_pct })}</dt>
          <dd className="tabular">−{vnd(quote.discount)}</dd>
          <dt className="font-semibold">{t('total')}</dt>
          <dd className="tabular font-semibold" data-testid="quote-total">
            {vnd(quote.total)}
          </dd>
          <dt className="text-muted-foreground">{t('validUntil')}</dt>
          <dd>{f.dateTime(new Date(quote.valid_until), { dateStyle: 'medium' })}</dd>
        </dl>
        {quote.notes ? <p className="text-sm text-muted-foreground">{quote.notes}</p> : null}
        {quote.status === 'sent' ? <AcceptForm orgId={orgId} quote={quote} /> : null}
        {quote.status === 'accepted' && quote.payment ? <PaymentBox quote={quote} /> : null}
        {quote.status === 'paid' ? (
          <p className="rounded-md bg-success/10 p-3 text-sm" role="status" data-testid="quote-paid">
            {t('paidNote', { date: quote.paid_at ? f.dateTime(new Date(quote.paid_at), { dateStyle: 'medium' }) : '' })}
          </p>
        ) : null}
        {quote.status === 'expired' ? <p className="text-sm text-muted-foreground">{t('expiredNote')}</p> : null}
      </CardContent>
    </Card>
  );
}

function PaymentBox({ quote }: { quote: B2BQuote }) {
  const t = useTranslations('b2b.quotes');
  const f = useFormatter();
  const p = quote.payment!;
  return (
    <section
      className="space-y-3 rounded-lg border bg-muted/40 p-4"
      aria-labelledby={`pay-${quote.id}`}
      data-testid="quote-payment"
    >
      <h3 id={`pay-${quote.id}`} className="font-semibold">
        {t('payTitle')}
      </h3>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <dt className="text-muted-foreground">{t('bank')}</dt>
        <dd>{p.bank_name}</dd>
        <dt className="text-muted-foreground">{t('accountNo')}</dt>
        <dd className="tabular font-medium">{p.account_no}</dd>
        <dt className="text-muted-foreground">{t('accountName')}</dt>
        <dd>{p.account_name}</dd>
        <dt className="text-muted-foreground">{t('amount')}</dt>
        <dd className="tabular font-semibold">
          {f.number(p.amount, { style: 'currency', currency: 'VND', maximumFractionDigits: 0 })}
        </dd>
        <dt className="text-muted-foreground">{t('content')}</dt>
        <dd className="font-mono font-medium" data-testid="quote-transfer-content">
          {p.transfer_content}
        </dd>
      </dl>
      <p className="text-sm text-muted-foreground">{t('payHint')}</p>
      {quote.order ? (
        <Link
          href={`/account/orders/${quote.order.id}`}
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
          data-testid="quote-pay-online"
        >
          {t('payOnline')}
        </Link>
      ) : null}
    </section>
  );
}

function AcceptForm({ orgId, quote }: { orgId: string; quote: B2BQuote }) {
  const t = useTranslations('b2b.quotes');
  const tb = useTranslations('b2b');
  const qc = useQueryClient();
  const [buyer, setBuyer] = React.useState({ company: '', tax_code: '', address: '', email: '', name: '' });
  const [agree, setAgree] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, boolean>>({});
  const m = useMutation({
    mutationFn: () =>
      acceptQuote(orgId, quote.id, {
        buyer: { ...buyer, name: buyer.name || undefined },
        accept_terms: true,
        terms_version: quote.terms_version_current,
      }),
    onSuccess: () => {
      toast.success(t('accepted'));
      void qc.invalidateQueries({ queryKey: quoteKeys.org(orgId) });
      void qc.invalidateQueries({ queryKey: b2bKeys.org(orgId) });
    },
    onError: (err) => toast.error(b2bErrorText(tb, err)),
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = b2bBuyerSchema.safeParse({ ...buyer, name: buyer.name || undefined });
    if (!r.success) {
      setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), true])));
      return;
    }
    setErrors({});
    if (agree) m.mutate();
  };
  const field = (k: keyof typeof buyer, opts: { type?: string; autoComplete?: string; required?: boolean } = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`buyer-${k}`}>{t(`buyer.${k}`)}</Label>
      <Input
        id={`buyer-${k}`}
        type={opts.type ?? 'text'}
        autoComplete={opts.autoComplete}
        required={opts.required ?? true}
        value={buyer[k]}
        onChange={(e) => setBuyer((b) => ({ ...b, [k]: e.target.value }))}
        aria-invalid={errors[k] ? true : undefined}
        aria-describedby={errors[k] ? `buyer-${k}-err` : undefined}
        data-testid={`buyer-${k}`}
      />
      {errors[k] ? (
        <p id={`buyer-${k}-err`} className="text-sm text-destructive">
          {t(`buyerErrors.${k}`)}
        </p>
      ) : null}
    </div>
  );
  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-lg border p-4"
      aria-labelledby={`accept-${quote.id}`}
      data-testid="quote-accept-form"
      noValidate
    >
      <h3 id={`accept-${quote.id}`} className="font-semibold">
        {t('acceptTitle')}
      </h3>
      <p className="text-sm text-muted-foreground">{t('acceptDesc')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {field('company', { autoComplete: 'organization' })}
        {field('tax_code')}
        {field('address', { autoComplete: 'street-address' })}
        {field('email', { type: 'email', autoComplete: 'email' })}
        {field('name', { autoComplete: 'name', required: false })}
      </div>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        <li>{t('terms.seats')}</li>
        <li>{t('terms.data')}</li>
        <li>{t('terms.invoice')}</li>
        <li>{t('terms.refund')}</li>
      </ul>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={agree}
          onChange={(e) => setAgree(e.target.checked)}
          data-testid="quote-agree"
        />
        <span>{t('agree', { version: quote.terms_version_current })}</span>
      </label>
      <Button type="submit" variant="navy" disabled={!agree || m.isPending} data-testid="quote-accept">
        {t('accept')}
      </Button>
    </form>
  );
}
