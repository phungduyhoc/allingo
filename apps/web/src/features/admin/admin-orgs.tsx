'use client';

import * as React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { adminOrgSeatsSchema, type AdminOrg } from '@allingo/schemas/api/b2b';
import { Alert, AlertDescription, Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Textarea } from '@allingo/ui';
import { b2bKeys, getAdminOrgs, grantOrgSeats } from '@/lib/b2b-api';
import { b2bErrorKey } from '@/features/b2b/b2b-errors';
import { DataTable, FilterBar, ShortId, useCursorList, When } from './ui';
import { AdminQuotesDialog } from './admin-quotes';

/**
 * Đợt 3 – tổ chức B2B (admin): danh sách + cấp/gia hạn seat (subscription `b2b_seat` của tổ chức) kèm credit quỹ tổ chức.
 * Đợt 6: báo giá ghế (lập/gửi/huỷ/xác nhận chuyển khoản) ở AdminQuotesDialog; cấp seat tay vẫn dùng cho hợp đồng ngoài hệ thống.
 */
export function OrgsTab() {
  const t = useTranslations('b2b');
  const f = useFormatter();
  const [filter, setFilter] = React.useState({ q: '' });
  const { q, rows } = useCursorList(b2bKeys.adminOrgs(filter.q), (cursor) => getAdminOrgs(filter.q, cursor));
  const [target, setTarget] = React.useState<AdminOrg | null>(null);
  const [quotesFor, setQuotesFor] = React.useState<AdminOrg | null>(null);
  return (
    <div className="space-y-4" data-testid="admin-orgs">
      <FilterBar value={filter} onApply={setFilter} fields={[{ name: 'q', label: t('admin.search'), placeholder: t('admin.searchHint') }]} />
      <DataTable
        list={{ q }}
        rows={rows}
        rowKey={(o) => o.id}
        rowTestId="admin-org-row"
        empty={t('admin.empty')}
        label={t('admin.title')}
        columns={[
          { key: 'name', header: t('fields.orgName'), cell: (o) => <span className="font-medium">{o.name}</span> },
          { key: 'type', header: t('fields.orgType'), cell: (o) => t(`orgTypes.${o.type}` as never) },
          { key: 'id', header: 'ID', cell: (o) => <ShortId id={o.id} /> },
          { key: 'members', header: t('admin.members'), cell: (o) => `${o.learners}/${o.members}` },
          { key: 'seats', header: t('seats.title'), cell: (o) => <span className="tabular">{o.seats}</span> },
          { key: 'valid', header: t('admin.validTo'), cell: (o) => <When iso={o.seats_valid_to} /> },
          { key: 'credits', header: t('credits.title'), cell: (o) => <span className="tabular">{f.number(o.credits)}</span> },
          {
            key: 'act',
            header: t('admin.actions'),
            cell: (o) => (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setTarget(o)} data-testid="admin-org-seats">
                  {t('admin.grant')}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setQuotesFor(o)} data-testid="admin-org-quotes">
                  {t('adminQuotes.open')}
                </Button>
              </div>
            ),
          },
        ]}
      />
      {target ? <GrantSeatsDialog org={target} onClose={() => setTarget(null)} /> : null}
      {quotesFor ? <AdminQuotesDialog org={quotesFor} onClose={() => setQuotesFor(null)} /> : null}
    </div>
  );
}

function GrantSeatsDialog({ org, onClose }: { org: AdminOrg; onClose: () => void }) {
  const t = useTranslations('b2b');
  const tc = useTranslations('common');
  const qc = useQueryClient();
  const [seats, setSeats] = React.useState(String(Math.max(org.seats, 10)));
  const [validTo, setValidTo] = React.useState(() => (org.seats_valid_to ?? new Date(Date.now() + 365 * 86_400_000).toISOString()).slice(0, 10));
  const [credits, setCredits] = React.useState('');
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const grant = useMutation({
    mutationFn: (body: Parameters<typeof grantOrgSeats>[1]) => grantOrgSeats(org.id, body),
    onSuccess: (r) => {
      toast.success(t('admin.granted', { name: r.name, seats: r.seats }));
      void qc.invalidateQueries({ queryKey: ['b2b', 'admin-orgs'] });
      onClose();
    },
    onError: (err) => {
      const k = b2bErrorKey(err);
      setError(k && t.has(`errors.${k}`) ? t(`errors.${k}` as never) : t('errors.generic'));
    },
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = adminOrgSeatsSchema.safeParse({ seats: Number(seats), valid_to: new Date(`${validTo}T23:59:59+07:00`).toISOString(), note, ...(credits ? { credits: Number(credits) } : {}) });
    if (!parsed.success) {
      setError(t('admin.invalid'));
      return;
    }
    setError(null);
    grant.mutate(parsed.data);
  };
  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent>
        <DialogClose aria-label={tc('close')} />
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('admin.grantTitle', { name: org.name })}</DialogTitle>
            <DialogDescription>{t('admin.grantDesc')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="seat-count">{t('admin.seats')}</Label>
              <Input id="seat-count" type="number" min={1} value={seats} onChange={(e) => setSeats(e.target.value)} data-testid="seat-count" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="seat-valid">{t('admin.validTo')}</Label>
              <Input id="seat-valid" type="date" value={validTo} onChange={(e) => setValidTo(e.target.value)} data-testid="seat-valid" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="seat-credits">{t('admin.credits')}</Label>
              <Input id="seat-credits" type="number" min={0} value={credits} onChange={(e) => setCredits(e.target.value)} placeholder="0" data-testid="seat-credits" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="seat-note">{t('admin.note')}</Label>
              <Textarea id="seat-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={t('admin.noteHint')} data-testid="seat-note" />
            </div>
          </div>
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {tc('cancel')}
            </Button>
            <Button type="submit" variant="navy" disabled={grant.isPending} data-testid="seat-submit">
              {t('admin.grant')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
