'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { b2bQuoteTotals, defaultB2BDiscountPct, type AdminOrg, type B2BQuote } from '@allingo/schemas/api/b2b';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Textarea,
} from '@allingo/ui';
import {
  b2bKeys,
  cancelAdminQuote,
  confirmTransfer,
  createAdminQuote,
  getAdminQuotes,
  quoteKeys,
  sendAdminQuote,
} from '@/lib/b2b-api';
import { b2bErrorText } from '@/features/b2b/b2b-errors';
import { CardSkeleton, ErrorState } from '@/components/states';

/** Giá niêm yết mặc định (VND/ghế/tháng) chỉ để xem trước – server dùng giá gói b2b_seat hiện hành khi bỏ trống */
const LIST_PRICE_HINT = 99_000;

/**
 * Đợt 6 (S204) – nhân viên Allingo: báo giá ghế của một tổ chức – lập (xem trước tổng theo bậc chiết khấu), gửi, huỷ, xác nhận
 * chuyển khoản của báo giá đã chấp thuận (mã giao dịch + số tiền đúng tổng đơn).
 */
export function AdminQuotesDialog({ org, onClose }: { org: AdminOrg; onClose: () => void }) {
  const t = useTranslations('b2b.adminQuotes');
  const list = useQuery({ queryKey: quoteKeys.admin(org.id), queryFn: () => getAdminQuotes(org.id) });
  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" data-testid="admin-quotes">
        <DialogHeader>
          <DialogTitle>{t('title', { name: org.name })}</DialogTitle>
          <DialogDescription>{t('desc')}</DialogDescription>
        </DialogHeader>
        <CreateQuoteForm orgId={org.id} />
        <h3 className="pt-2 font-semibold">{t('listTitle')}</h3>
        {list.isPending ? (
          <CardSkeleton lines={2} />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : list.data.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="space-y-2">
            {list.data.data.map((q) => (
              <li key={q.id}>
                <AdminQuoteRow orgId={org.id} quote={q} />
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CreateQuoteForm({ orgId }: { orgId: string }) {
  const t = useTranslations('b2b.adminQuotes');
  const tb = useTranslations('b2b');
  const f = useFormatter();
  const qc = useQueryClient();
  const [v, setV] = React.useState({
    seats: '50',
    months: '12',
    unit_price: '',
    discount_pct: '',
    valid_days: '14',
    notes: '',
    send: true,
  });
  const seats = Number(v.seats) || 0;
  const months = Number(v.months) || 0;
  const unit = v.unit_price ? Number(v.unit_price) : LIST_PRICE_HINT;
  const pct = v.discount_pct ? Number(v.discount_pct) : defaultB2BDiscountPct(seats, months);
  const preview = seats > 0 && months > 0 ? b2bQuoteTotals({ seats, months, unitPrice: unit, discountPct: pct }) : null;
  const m = useMutation({
    mutationFn: () =>
      createAdminQuote(orgId, {
        seats,
        months,
        ...(v.unit_price ? { unit_price: Number(v.unit_price) } : {}),
        ...(v.discount_pct ? { discount_pct: Number(v.discount_pct) } : {}),
        valid_days: Number(v.valid_days) || 14,
        ...(v.notes.trim() ? { notes: v.notes.trim() } : {}),
        send: v.send,
      }),
    onSuccess: (q) => {
      toast.success(t('created', { number: q.number }));
      void qc.invalidateQueries({ queryKey: quoteKeys.admin(orgId) });
    },
    onError: (err) => toast.error(b2bErrorText(tb, err)),
  });
  const num = (k: 'seats' | 'months' | 'unit_price' | 'discount_pct' | 'valid_days', min: number, max: number) => (
    <div className="space-y-1.5">
      <Label htmlFor={`q-${k}`}>{t(`fields.${k}`)}</Label>
      <Input
        id={`q-${k}`}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={v[k]}
        onChange={(e) => setV((s) => ({ ...s, [k]: e.target.value }))}
        data-testid={`q-${k}`}
      />
    </div>
  );
  return (
    <form
      className="space-y-3 rounded-lg border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (seats > 0 && months > 0) m.mutate();
      }}
      data-testid="admin-quote-form"
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {num('seats', 1, 100000)}
        {num('months', 1, 36)}
        {num('valid_days', 1, 60)}
        {num('unit_price', 1000, 100000000)}
        {num('discount_pct', 0, 50)}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="q-notes">{t('fields.notes')}</Label>
        <Textarea
          id="q-notes"
          rows={2}
          value={v.notes}
          onChange={(e) => setV((s) => ({ ...s, notes: e.target.value }))}
          maxLength={1000}
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={v.send}
          onChange={(e) => setV((s) => ({ ...s, send: e.target.checked }))}
          data-testid="q-send"
        />
        {t('fields.send')}
      </label>
      {preview ? (
        <p className="text-sm tabular" data-testid="q-preview">
          {t('preview', {
            pct,
            total: f.number(preview.total, { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }),
          })}
        </p>
      ) : null}
      <Button type="submit" variant="navy" size="sm" disabled={m.isPending || !preview} data-testid="q-create">
        {t('create')}
      </Button>
    </form>
  );
}

function AdminQuoteRow({ orgId, quote }: { orgId: string; quote: B2BQuote }) {
  const t = useTranslations('b2b.adminQuotes');
  const tq = useTranslations('b2b.quotes');
  const tb = useTranslations('b2b');
  const f = useFormatter();
  const qc = useQueryClient();
  const [ref, setRef] = React.useState('');
  const done = () => {
    void qc.invalidateQueries({ queryKey: quoteKeys.admin(orgId) });
    void qc.invalidateQueries({ queryKey: ['b2b', 'admin-orgs'] });
    void qc.invalidateQueries({ queryKey: b2bKeys.org(orgId) });
  };
  const onErr = (err: unknown) => toast.error(b2bErrorText(tb, err));
  const send = useMutation({ mutationFn: () => sendAdminQuote(quote.id), onSuccess: done, onError: onErr });
  const cancel = useMutation({ mutationFn: () => cancelAdminQuote(quote.id), onSuccess: done, onError: onErr });
  const confirm = useMutation({
    mutationFn: () => confirmTransfer(quote.order!.id, { reference: ref.trim(), amount: quote.total }),
    onSuccess: () => {
      toast.success(t('confirmed'));
      done();
    },
    onError: onErr,
  });
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm" data-testid="admin-quote-row" data-status={quote.status}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">
          {quote.number} {quote.is_renewal ? <Badge variant="outline">{tq('renewal')}</Badge> : null}
        </span>
        <span className="tabular">{tq('summary', { seats: quote.seats, months: quote.months })}</span>
        <span className="tabular font-semibold">
          {f.number(quote.total, { style: 'currency', currency: 'VND', maximumFractionDigits: 0 })}
        </span>
        <Badge>{tq(`status.${quote.status}`)}</Badge>
      </div>
      {quote.buyer ? (
        <p className="text-muted-foreground">
          {t('buyer', { company: quote.buyer.company, tax: quote.buyer.tax_code })}
        </p>
      ) : null}
      <div className="flex flex-wrap items-end gap-2">
        {quote.status === 'draft' ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => send.mutate()}
            disabled={send.isPending}
            data-testid="q-send-btn"
          >
            {t('send')}
          </Button>
        ) : null}
        {quote.status === 'accepted' && quote.order ? (
          <>
            <div className="space-y-1">
              <Label htmlFor={`ref-${quote.id}`}>{t('reference')}</Label>
              <Input
                id={`ref-${quote.id}`}
                value={ref}
                onChange={(e) => setRef(e.target.value)}
                maxLength={100}
                className="h-9 w-48"
                data-testid="q-ref"
              />
            </div>
            <Button
              size="sm"
              variant="navy"
              onClick={() => confirm.mutate()}
              disabled={ref.trim().length < 3 || confirm.isPending}
              data-testid="q-confirm"
            >
              {t('confirm')}
            </Button>
          </>
        ) : null}
        {['draft', 'sent', 'accepted'].includes(quote.status) ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => cancel.mutate()}
            disabled={cancel.isPending}
            data-testid="q-cancel"
          >
            {t('cancel')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
