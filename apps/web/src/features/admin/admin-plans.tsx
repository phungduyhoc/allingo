'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { QUOTA_PERIODS, type AdminPlan, type AdminPlanConfig, type AdminQuota } from '@allingo/schemas/api/admin-plans';
import { PLAN_KINDS } from '@allingo/schemas/api/billing';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle, Input, Label, NativeSelect, Spinner, Switch } from '@allingo/ui';
import { CardSkeleton, ErrorState } from '@/components/states';
import { getPlanConfig, planConfigKey, updatePlanConfig } from '@/lib/admin-api';
import { formatVnd } from '@/lib/billing';
import { getErrorCode } from '@/lib/errors';
import { useLocalized } from '@/lib/localized';
import { DataTable, When } from './ui';

type UpdateBody = Parameters<typeof updatePlanConfig>[0];
const quotaKey = (q: Pick<AdminQuota, 'plan_kind' | 'feature_code' | 'period'>) => `${q.plan_kind}|${q.feature_code}|${q.period}`;
/** `datetime-local` (giờ VN) → ISO có offset +07:00 */
const fromLocalInput = (v: string) => (v ? new Date(`${v}:00+07:00`).toISOString() : undefined);

function useSaveConfig(onDone?: () => void) {
  const t = useTranslations('admin');
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateBody) => updatePlanConfig(body),
    onSuccess: (cfg) => {
      qc.setQueryData<AdminPlanConfig>(planConfigKey, cfg);
      toast.success(t('plans.saved'));
      onDone?.();
    },
    onError: (err) => toast.error(t('plans.saveFailed', { code: getErrorCode(err) })),
  });
}

/**
 * Đợt 1 – tab "Gói & giá" (`/admin/billing/plans`): sửa giá (áp ngay hoặc hẹn giờ – server đóng giá cũ + tạo giá mới), credit
 * kèm gói, bật/tắt bán, quyền của gói; hạn mức (quota) theo loại gói; bảng credit theo tác vụ AI. Mọi lần lưu cần lý do (audit).
 */
export function PlansTab() {
  const t = useTranslations('admin');
  const locale = useLocale();
  const L = useLocalized();
  const q = useQuery({ queryKey: planConfigKey, queryFn: getPlanConfig });
  const [editing, setEditing] = React.useState<AdminPlan | null>(null);
  if (q.isPending) return <CardSkeleton lines={6} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const cfg = q.data;
  return (
    <div className="space-y-6" data-testid="admin-plans">
      <Card>
        <CardHeader>
          <CardTitle>{t('plans.plansTitle')}</CardTitle>
          <CardDescription>{t('plans.plansDesc')}</CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            label={t('plans.plansTitle')}
            rows={cfg.plans}
            rowKey={(p) => p.id}
            rowTestId="plan-row"
            rowAttrs={(p) => ({ 'data-code': p.code })}
            empty={t('empty')}
            columns={[
              { key: 'code', header: t('code'), cell: (p) => <><code className="font-mono text-xs font-semibold">{p.code}</code><span className="block text-xs text-muted-foreground">{L(p.name)}</span></> },
              { key: 'kind', header: t('kind'), cell: (p) => t(`plans.kind.${p.kind}`) },
              {
                key: 'price',
                header: t('plans.price'),
                cell: (p) => (
                  <span className="tabular text-sm" data-testid="plan-price">
                    {p.price ? formatVnd(p.price.amount, locale) : '—'}
                    {p.price?.compare_at ? <s className="ml-1 text-xs text-muted-foreground">{formatVnd(p.price.compare_at, locale)}</s> : null}
                    {p.scheduled_price ? (
                      <span className="block text-xs text-muted-foreground" data-testid="plan-scheduled">
                        {t('plans.scheduled', { amount: formatVnd(p.scheduled_price.amount, locale) })} <When iso={p.scheduled_price.valid_from} />
                      </span>
                    ) : null}
                  </span>
                ),
              },
              { key: 'credits', header: t('plans.credits'), cell: (p) => <span className="tabular">{p.credits_included.toLocaleString(locale)}</span> },
              { key: 'active', header: t('active'), cell: (p) => <Badge variant={p.is_active ? 'success' : 'muted'}>{p.is_active ? t('yes') : t('no')}</Badge> },
              {
                key: 'actions',
                header: '',
                cell: (p) => (
                  <Button variant="ghost" size="icon-sm" aria-label={t('plans.editPlan', { code: p.code })} onClick={() => setEditing(p)} data-testid="plan-edit">
                    <Pencil aria-hidden />
                  </Button>
                ),
              },
            ]}
          />
        </CardContent>
      </Card>
      <QuotaEditor cfg={cfg} />
      <CreditCostEditor cfg={cfg} />
      {editing ? <PlanDialog key={editing.id} plan={editing} known={cfg.known.feature_codes} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function ReasonField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const t = useTranslations('admin');
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">
        {t('plans.reason')}
      </Label>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={t('plans.reasonPlaceholder')} maxLength={500} data-testid={id} />
    </div>
  );
}

function PlanDialog({ plan, known, onClose }: { plan: AdminPlan; known: string[]; onClose: () => void }) {
  const t = useTranslations('admin');
  const priced = plan.kind !== 'free' && plan.kind !== 'b2b_seat';
  const [amount, setAmount] = React.useState(plan.price ? String(plan.price.amount) : '');
  const [compareAt, setCompareAt] = React.useState(plan.price?.compare_at ? String(plan.price.compare_at) : '');
  const [effective, setEffective] = React.useState('');
  const [credits, setCredits] = React.useState(String(plan.credits_included));
  const [active, setActive] = React.useState(plan.is_active);
  const [features, setFeatures] = React.useState<Set<string>>(() => new Set(Object.entries(plan.features).filter(([, v]) => !!v).map(([k]) => k)));
  const [reason, setReason] = React.useState('');
  const save = useSaveConfig(onClose);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const patch: NonNullable<UpdateBody['plans']>[number] = { code: plan.code };
    if (Number(credits) !== plan.credits_included) patch.credits_included = Number(credits);
    if (active !== plan.is_active) patch.is_active = active;
    const before = new Set(Object.entries(plan.features).filter(([, v]) => !!v).map(([k]) => k));
    if (before.size !== features.size || [...features].some((f) => !before.has(f))) patch.features = Object.fromEntries([...features].map((f) => [f, true]));
    const nextCompare = compareAt ? Number(compareAt) : null;
    if (priced && amount && (Number(amount) !== plan.price?.amount || nextCompare !== (plan.price?.compare_at ?? null) || effective)) {
      patch.price = { amount: Number(amount), compare_at: nextCompare, ...(effective ? { effective_from: fromLocalInput(effective) } : {}) };
    }
    save.mutate({ reason: reason.trim(), plans: [patch] });
  };

  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogClose aria-label={t('cancel')} />
        <DialogHeader>
          <DialogTitle>{t('plans.editPlan', { code: plan.code })}</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit} data-testid="plan-form">
          <div className="grid gap-3 sm:grid-cols-2">
            {priced ? (
              <>
                <div className="space-y-1">
                  <Label htmlFor="plan-amount" className="text-xs">{t('plans.amount')}</Label>
                  <Input id="plan-amount" type="number" inputMode="numeric" min={1000} value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="plan-amount" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="plan-compare" className="text-xs">{t('plans.compareAt')}</Label>
                  <Input id="plan-compare" type="number" inputMode="numeric" value={compareAt} onChange={(e) => setCompareAt(e.target.value)} data-testid="plan-compare" />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="plan-effective" className="text-xs">{t('plans.effectiveFrom')}</Label>
                  <Input id="plan-effective" type="datetime-local" value={effective} onChange={(e) => setEffective(e.target.value)} data-testid="plan-effective" />
                  <p className="text-xs text-muted-foreground">{t('plans.effectiveHint')}</p>
                </div>
              </>
            ) : null}
            <div className="space-y-1">
              <Label htmlFor="plan-credits" className="text-xs">{t('plans.credits')}</Label>
              <Input id="plan-credits" type="number" inputMode="numeric" min={0} value={credits} onChange={(e) => setCredits(e.target.value)} data-testid="plan-credits" />
            </div>
            <div className="flex items-center gap-2 pt-5">
              <Switch id="plan-active" checked={active} onCheckedChange={setActive} data-testid="plan-active" />
              <Label htmlFor="plan-active">{t('plans.onSale')}</Label>
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium">{t('plans.features')}</legend>
            <p className="text-xs text-muted-foreground">{t('plans.featuresHint')}</p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {known.map((f) => (
                <label key={f} className="inline-flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={features.has(f)}
                    onChange={() => setFeatures((s) => { const n = new Set(s); if (n.has(f)) n.delete(f); else n.add(f); return n; })}
                    data-testid={`plan-feature-${f}`}
                  />
                  <code className="font-mono text-xs">{f}</code>
                </label>
              ))}
            </div>
          </fieldset>
          <ReasonField id="plan-reason" value={reason} onChange={setReason} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button>
            <Button type="submit" variant="navy" disabled={reason.trim().length < 3 || save.isPending} data-testid="plan-save">
              {save.isPending ? <Spinner className="size-4" /> : null}
              {t('plans.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function QuotaEditor({ cfg }: { cfg: AdminPlanConfig }) {
  const t = useTranslations('admin');
  const [draft, setDraft] = React.useState<Record<string, string>>({});
  const [added, setAdded] = React.useState<AdminQuota[]>([]);
  const [neu, setNeu] = React.useState<{ plan_kind: AdminQuota['plan_kind']; feature_code: string; period: AdminQuota['period']; limit: string }>({ plan_kind: 'free', feature_code: cfg.known.feature_codes[0] ?? '', period: 'day', limit: '' });
  const [reason, setReason] = React.useState('');
  const save = useSaveConfig(() => {
    setDraft({});
    setAdded([]);
    setReason('');
  });
  const rows = [...cfg.quotas, ...added.filter((a) => !cfg.quotas.some((q) => quotaKey(q) === quotaKey(a)))];
  const changes: AdminQuota[] = rows.flatMap((q) => {
    const k = quotaKey(q);
    const v = draft[k];
    const isNew = !cfg.quotas.some((x) => quotaKey(x) === k);
    if (v === undefined) return isNew ? [q] : [];
    const next = v.trim() === '' ? null : Number(v);
    return next === q.limit_value && !isNew ? [] : [{ ...q, limit_value: next }];
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('plans.quotasTitle')}</CardTitle>
        <CardDescription>{t('plans.quotasDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <DataTable
          label={t('plans.quotasTitle')}
          rows={rows}
          rowKey={quotaKey}
          rowTestId="quota-row"
          rowAttrs={(q) => ({ 'data-key': quotaKey(q) })}
          empty={t('empty')}
          columns={[
            { key: 'kind', header: t('kind'), cell: (q) => t(`plans.kind.${q.plan_kind}`) },
            { key: 'feature', header: t('plans.feature'), cell: (q) => <code className="font-mono text-xs">{q.feature_code}</code> },
            { key: 'period', header: t('plans.period'), cell: (q) => t(`plans.periods.${q.period}`) },
            {
              key: 'limit',
              header: t('plans.limit'),
              cell: (q) => (
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  className="h-8 w-24"
                  aria-label={t('plans.limitFor', { feature: q.feature_code, kind: q.plan_kind })}
                  placeholder="∞"
                  value={draft[quotaKey(q)] ?? (q.limit_value === null ? '' : String(q.limit_value))}
                  onChange={(e) => setDraft((d) => ({ ...d, [quotaKey(q)]: e.target.value }))}
                  data-testid="quota-limit"
                />
              ),
            },
          ]}
        />
        <div className="flex flex-wrap items-end gap-2" data-testid="quota-add">
          <div className="space-y-1">
            <Label htmlFor="quota-new-kind" className="text-xs">{t('kind')}</Label>
            <NativeSelect id="quota-new-kind" value={neu.plan_kind} onChange={(e) => setNeu((n) => ({ ...n, plan_kind: e.target.value as AdminQuota['plan_kind'] }))}>
              {PLAN_KINDS.map((k) => <option key={k} value={k}>{t(`plans.kind.${k}`)}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="quota-new-feature" className="text-xs">{t('plans.feature')}</Label>
            <NativeSelect id="quota-new-feature" value={neu.feature_code} onChange={(e) => setNeu((n) => ({ ...n, feature_code: e.target.value }))}>
              {cfg.known.feature_codes.map((f) => <option key={f} value={f}>{f}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="quota-new-period" className="text-xs">{t('plans.period')}</Label>
            <NativeSelect id="quota-new-period" value={neu.period} onChange={(e) => setNeu((n) => ({ ...n, period: e.target.value as AdminQuota['period'] }))}>
              {QUOTA_PERIODS.map((p) => <option key={p} value={p}>{t(`plans.periods.${p}`)}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="quota-new-limit" className="text-xs">{t('plans.limit')}</Label>
            <Input id="quota-new-limit" type="number" min={0} className="w-24" value={neu.limit} onChange={(e) => setNeu((n) => ({ ...n, limit: e.target.value }))} />
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={!neu.limit || rows.some((q) => quotaKey(q) === quotaKey(neu))}
            onClick={() => {
              setAdded((a) => [...a, { plan_kind: neu.plan_kind, feature_code: neu.feature_code, period: neu.period, limit_value: Number(neu.limit) }]);
              setNeu((n) => ({ ...n, limit: '' }));
            }}
          >
            <Plus aria-hidden />
            {t('plans.addQuota')}
          </Button>
        </div>
        <SaveBar id="quota-reason" reason={reason} onReason={setReason} count={changes.length} pending={save.isPending} testId="quota-save" onSave={() => save.mutate({ reason: reason.trim(), quotas: changes })} />
      </CardContent>
    </Card>
  );
}

function CreditCostEditor({ cfg }: { cfg: AdminPlanConfig }) {
  const t = useTranslations('admin');
  const [draft, setDraft] = React.useState<Record<string, string>>({});
  const [reason, setReason] = React.useState('');
  const save = useSaveConfig(() => {
    setDraft({});
    setReason('');
  });
  const changes = cfg.credit_costs.flatMap((c) => {
    const v = draft[c.task_code];
    return v === undefined || v.trim() === '' || Number(v) === c.credits_cost ? [] : [{ task_code: c.task_code, credits_cost: Number(v) }];
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('plans.creditsTitle')}</CardTitle>
        <CardDescription>{t('plans.creditsDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <DataTable
          label={t('plans.creditsTitle')}
          rows={cfg.credit_costs}
          rowKey={(c) => c.task_code}
          rowTestId="credit-cost-row"
          rowAttrs={(c) => ({ 'data-task': c.task_code })}
          empty={t('empty')}
          columns={[
            { key: 'task', header: t('plans.task'), cell: (c) => <code className="font-mono text-xs">{c.task_code}</code> },
            { key: 'active', header: t('active'), cell: (c) => <Badge variant={c.is_active ? 'success' : 'muted'}>{c.is_active ? t('yes') : t('no')}</Badge> },
            {
              key: 'cost',
              header: t('plans.creditCost'),
              cell: (c) => (
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  className="h-8 w-24"
                  aria-label={t('plans.creditCostFor', { task: c.task_code })}
                  value={draft[c.task_code] ?? String(c.credits_cost)}
                  onChange={(e) => setDraft((d) => ({ ...d, [c.task_code]: e.target.value }))}
                  data-testid="credit-cost"
                />
              ),
            },
          ]}
        />
        <SaveBar id="credit-reason" reason={reason} onReason={setReason} count={changes.length} pending={save.isPending} testId="credit-save" onSave={() => save.mutate({ reason: reason.trim(), credit_costs: changes })} />
      </CardContent>
    </Card>
  );
}

function SaveBar({ id, reason, onReason, count, pending, testId, onSave }: { id: string; reason: string; onReason: (v: string) => void; count: number; pending: boolean; testId: string; onSave: () => void }) {
  const t = useTranslations('admin');
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border pt-3">
      <div className="min-w-56 flex-1">
        <ReasonField id={id} value={reason} onChange={onReason} />
      </div>
      <Button variant="navy" onClick={onSave} disabled={!count || reason.trim().length < 3 || pending} data-testid={testId} data-count={count}>
        {pending ? <Spinner className="size-4" /> : null}
        {t('plans.saveChanges', { count })}
      </Button>
    </div>
  );
}
