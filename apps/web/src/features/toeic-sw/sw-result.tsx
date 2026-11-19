'use client';

import * as React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight, CheckCircle2, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ApiError } from '@allingo/api-client';
import { isRegradableItem, TOEIC_SW_MAX_REGRADES, type SwPartScore, type ToeicSwResult } from '@allingo/schemas/api/toeic-sw';
import { isHskkLevel } from '@allingo/schemas/program/registry';
import { Alert, AlertDescription, Badge, Button, buttonVariants, Card, CardContent, CardHeader, CardTitle, cn, Progress, Spinner } from '@allingo/ui';
import { resultKey } from '@/lib/queries';
import { regradeSwAttempt } from '@/lib/toeic-sw-api';
import { Link } from '@/i18n/navigation';
import { PageHeader } from '@/components/page-header';
import { programHref } from '@/features/program/program-context';
import { useSectionLabel } from '@/features/attempt/section-label';
import type { AttemptResult } from '@/lib/types';
import { programOfSwKind, swKindOf, swScaleMax } from './sw-model';

/**
 * C7 – kết quả đề TOEIC Speaking/Writing đầy đủ: điểm quy đổi 0–200 + mức năng lực (ƯỚC TÍNH), điểm từng câu theo thang câu,
 * liên kết sang bài chấm chi tiết (/submissions/[id] – nhận xét, lỗi, phát âm). Đang chấm → tiến độ (trang tự làm mới).
 * D8 – đề HSKK (`kind = hskk`): 0–100 (`scale_max`), Đạt/Chưa đạt theo `pass_mark` (ước tính), bảng điểm từng phần có trọng số,
 * cấp đề (`level_code`) thay cho mức năng lực; liên kết về danh sách đề của chương trình theo loại đề.
 */
export function SwResultView({ result }: { result: AttemptResult & { toeic_sw: ToeicSwResult } }) {
  const t = useTranslations('toeicSw');
  const tw = useTranslations('writing');
  const tsp = useTranslations('speaking');
  const taskLabel = (type: string) => (tw.has(`taskTypes.${type}`) ? tw(`taskTypes.${type}` as never) : tsp.has(`taskTypes.${type}`) ? tsp(`taskTypes.${type}` as never) : null);
  const sw = result.toeic_sw;
  const kind = swKindOf(sw);
  const hskk = kind === 'hskk';
  const scaleMax = swScaleMax(sw);
  const levelName = hskk && isHskkLevel(sw.level_code) ? t(`hskk.levels.${sw.level_code}`) : null;
  const grading = sw.status === 'grading';
  const delta = result.compared_to_previous?.scaled_delta ?? null;
  return (
    <div className="space-y-6" data-testid="sw-result" data-status={sw.status} data-skill={sw.skill} data-kind={kind}>
      <PageHeader
        title={hskk ? t('hskk.resultTitle', { level: levelName ?? t('hskk.name') }) : t(`resultTitle.${sw.skill}`)}
        actions={
          <Link href={programHref(programOfSwKind(kind), 'test-sets')} className={buttonVariants({ variant: 'outline' })} data-testid="sw-back-to-tests">
            {t('backToTests')}
          </Link>
        }
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="bg-navy text-navy-foreground sm:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm font-medium text-white/70">{hskk ? t('hskk.scaledTitle') : t('scaledTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {grading ? (
              <div className="space-y-3" data-testid="sw-grading">
                <p className="inline-flex items-center gap-2 text-sm">
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  {t('grading', { done: sw.items.filter((i) => i.status !== 'pending').length, total: sw.total })}
                </p>
                <Progress value={Math.round((sw.items.filter((i) => i.status !== 'pending').length / Math.max(1, sw.total)) * 100)} aria-label={t('scaledTitle')} />
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="tabular text-5xl font-extrabold tracking-tight text-accent" data-testid="sw-scaled">
                    {sw.scaled}
                  </span>
                  <span className="text-white/80" data-testid="sw-scale-max">
                    / {scaleMax}
                  </span>
                  <Badge variant="gold">{t('estimated')}</Badge>
                  {delta !== null && delta !== 0 ? (
                    <span className={cn('inline-flex items-center gap-1 text-sm', delta > 0 ? 'text-success' : 'text-white/80')} data-testid="sw-delta">
                      {delta > 0 ? <ArrowUpRight className="size-4" aria-hidden /> : <ArrowDownRight className="size-4" aria-hidden />}
                      {delta > 0 ? `+${delta}` : delta}
                    </span>
                  ) : null}
                </div>
                {hskk ? (
                  // D8 – HSKK: Đạt/Chưa đạt (≥ ngưỡng, ước tính) + cấp đề; không có mức năng lực
                  <div className="flex flex-wrap items-center gap-2 text-sm text-white/90" data-testid="sw-pass" data-passed={sw.passed === null || sw.passed === undefined ? 'unknown' : String(sw.passed)}>
                    {sw.passed !== null && sw.passed !== undefined ? (
                      <Badge variant={sw.passed ? 'success' : 'destructive'} className="text-sm" data-testid="sw-pass-badge">
                        {sw.passed ? <CheckCircle2 aria-hidden /> : <XCircle aria-hidden />}
                        {sw.passed ? t('hskk.passed') : t('hskk.notPassed')}
                      </Badge>
                    ) : null}
                    <span>{t('hskk.passMark', { mark: sw.pass_mark ?? 60, max: scaleMax })}</span>
                    {levelName ? <span data-testid="sw-level-code">· {levelName}</span> : null}
                  </div>
                ) : (
                  <p className="text-sm text-white/90" data-testid="sw-level">
                    {t('level', { level: sw.level ?? 0, max: sw.level_max })}
                  </p>
                )}
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">{t('rawTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="tabular text-3xl font-bold" data-testid="sw-raw">
              {grading ? '—' : `${sw.raw_score ?? 0}/${sw.raw_max}`}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{t('rawHint')}</p>
          </CardContent>
        </Card>
      </div>
      {hskk && sw.parts?.length ? <PartsTable parts={sw.parts} /> : null}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('itemsTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <ul className="divide-y divide-border" data-testid="sw-items">
            {sw.items.map((it) => (
              <li key={it.question_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3" data-testid="sw-item" data-number={it.number} data-status={it.status}>
                <span className="min-w-0">
                  <span className="font-medium">{t('question', { n: it.number })}</span>
                  <span className="ml-2 text-sm text-muted-foreground">{taskLabel(it.task_type)}</span>
                </span>
                <span className="flex items-center gap-3">
                  {it.status === 'pending' ? (
                    <Badge variant="secondary">{t('status.pending')}</Badge>
                  ) : it.status === 'graded' ? (
                    <span className="tabular font-semibold" data-testid="sw-item-score">
                      {it.score}/{it.max_score}
                    </span>
                  ) : (
                    <Badge variant="outline" title={it.error_code ? (t.has(`errorCodes.${it.error_code}`) ? t(`errorCodes.${it.error_code}` as never) : it.error_code) : undefined}>
                      {t(`status.${it.status}`)} · 0/{it.max_score}
                    </Badge>
                  )}
                  {it.submission_id && it.status === 'graded' ? (
                    <Link href={`/submissions/${it.submission_id}`} className={buttonVariants({ variant: 'ghost', size: 'sm' })} data-testid="sw-item-detail">
                      {t('detail')}
                    </Link>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      {!grading ? <RegradeBar attemptId={result.attempt_id} sw={sw} /> : null}
      <p className="text-xs text-muted-foreground">{hskk ? t('hskk.estimateNote', { mark: sw.pass_mark ?? 60, max: scaleMax }) : t('estimateNote')}</p>
    </div>
  );
}

/** D8 – HSKK: điểm từng phần thi (tỷ lệ điểm câu × trọng số) – câu bỏ trống / không chấm được tính 0 */
function PartsTable({ parts }: { parts: readonly SwPartScore[] }) {
  const t = useTranslations('toeicSw');
  const sectionLabel = useSectionLabel();
  const fmt = useFormatter();
  const num = (v: number) => fmt.number(v, { maximumFractionDigits: 2 });
  return (
    <Card data-testid="sw-parts">
      <CardHeader>
        <CardTitle className="text-base">{t('hskk.partsTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full min-w-[20rem] text-sm">
          <caption className="sr-only">{t('hskk.partsTitle')}</caption>
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-5 py-2 font-medium">
                {t('hskk.cols.part')}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t('hskk.cols.items')}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                {t('hskk.cols.raw')}
              </th>
              <th scope="col" className="px-5 py-2 text-right font-medium">
                {t('hskk.cols.points')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {parts.map((p) => (
              <tr key={p.section_code} data-testid="sw-part" data-section={p.section_code}>
                <th scope="row" className="px-5 py-3 text-left font-medium">
                  {sectionLabel(p.section_code)}
                </th>
                <td className="px-3 py-3 text-muted-foreground">
                  {t('hskk.itemsGraded', { graded: p.graded, total: p.total })}
                  {p.ungraded ? <span className="block text-xs">{t('hskk.ungraded', { count: p.ungraded })}</span> : null}
                </td>
                <td className="tabular px-3 py-3 text-right">
                  {num(p.raw)}/{num(p.raw_max)}
                </td>
                <td className="tabular px-5 py-3 text-right font-semibold" data-testid="sw-part-points">
                  {num(p.points)}/{num(p.weight)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

/** Đợt 1 (S190): câu lỗi kỹ thuật (AI/nhận dạng giọng nói) → chấm lại; câu bỏ trống/không có lời nói không chấm lại */
export function RegradeBar({ attemptId, sw }: { attemptId: string; sw: Pick<ToeicSwResult, 'items' | 'regrades'> }) {
  const t = useTranslations('toeicSw');
  const qc = useQueryClient();
  const regradable = sw.items.filter(isRegradableItem);
  const regrade = useMutation({
    mutationFn: () => regradeSwAttempt(attemptId),
    onSuccess: (r) => {
      toast.success(t('regrade.queued', { count: r.items.length }));
      void qc.invalidateQueries({ queryKey: resultKey(attemptId) });
    },
    onError: (err) => {
      const reason = err instanceof ApiError ? (err.details as { reason?: string } | undefined)?.reason : undefined;
      toast.error(err instanceof ApiError && err.status === 402 ? t('regrade.noCredits') : reason === 'regrade_limit' ? t('regrade.limit') : t('regrade.failed'));
    },
  });
  if (!regradable.length || (sw.regrades ?? 0) >= TOEIC_SW_MAX_REGRADES) return null;
  return (
    <Alert data-testid="sw-regrade">
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <span>{t('regrade.desc', { count: regradable.length })}</span>
        <Button variant="navy" size="sm" onClick={() => regrade.mutate()} disabled={regrade.isPending} data-testid="sw-regrade-button">
          {regrade.isPending ? <Spinner className="size-4" /> : <RefreshCw aria-hidden />}
          {t('regrade.button')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
