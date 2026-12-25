'use client';

import * as React from 'react';
import { ArrowDownRight, ArrowUpRight, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { IeltsWsResult } from '@allingo/schemas/api/ielts-ws';
import { Badge, buttonVariants, Card, CardContent, CardHeader, CardTitle, cn, Progress } from '@allingo/ui';
import { Link } from '@/i18n/navigation';
import { PageHeader } from '@/components/page-header';
import { programHref } from '@/features/program/program-context';
import { RegradeBar } from '@/features/toeic-sw/sw-result';
import type { AttemptResult } from '@/lib/types';

const SKILLS = ['listening', 'reading', 'writing', 'speaking'] as const;
const CRITERIA = ['fluency_coherence', 'lexical_resource', 'grammatical_range_accuracy', 'pronunciation'] as const;
const band = (b: number | null | undefined) => (b === null || b === undefined ? '—' : b.toFixed(1));

/**
 * Đợt 2 – kết quả đề IELTS đầy đủ 4 kỹ năng: band tổng + 4 band kỹ năng (ƯỚC TÍNH); Listening/Reading có ngay khi nộp (xem lại
 * được), Writing/Speaking chấm từng Task/Part (tiến độ – trang tự làm mới), liên kết sang bài chấm chi tiết (/submissions/[id]).
 */
export function IeltsFullResultView({ result }: { result: AttemptResult & { ielts_ws: IeltsWsResult } }) {
  const t = useTranslations('toeicSw');
  const ws = result.ielts_ws;
  const grading = ws.status === 'grading';
  const done = ws.items.filter((i) => i.status !== 'pending').length;
  const delta = result.compared_to_previous?.scaled_delta ?? null;
  const writing = ws.items.filter((i) => i.section_code.startsWith('writing_'));
  const speaking = ws.items.filter((i) => i.section_code.startsWith('speaking_'));
  return (
    <div className="space-y-6" data-testid="ielts-full-result" data-status={ws.status}>
      <PageHeader
        title={t('ielts.resultTitle')}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href={`/attempts/${result.attempt_id}/review`} className={buttonVariants({ variant: 'outline' })} data-testid="ielts-full-review">
              {t('ielts.review')}
            </Link>
            <Link href={programHref('ielts', 'test-sets')} className={buttonVariants({ variant: 'outline' })}>
              {t('backToTests')}
            </Link>
          </div>
        }
      />
      <Card className="bg-navy text-navy-foreground">
        <CardHeader>
          <CardTitle className="text-sm font-medium text-white/70">{t('ielts.overall')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {grading ? (
            <div className="space-y-3" data-testid="ielts-full-grading">
              <p className="inline-flex items-center gap-2 text-sm">
                <Loader2 className="size-4 animate-spin" aria-hidden />
                {t('ielts.grading', { done, total: ws.total })}
              </p>
              <Progress value={Math.round((done / Math.max(1, ws.total)) * 100)} aria-label={t('ielts.overall')} />
            </div>
          ) : (
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="tabular text-5xl font-extrabold tracking-tight text-accent" data-testid="ielts-full-overall">
                {band(ws.overall)}
              </span>
              <span className="text-white/80">/ 9</span>
              <Badge variant="gold">{t('estimated')}</Badge>
              {delta !== null && delta !== 0 ? (
                <span className={cn('inline-flex items-center gap-1 text-sm', delta > 0 ? 'text-success' : 'text-white/80')}>
                  {delta > 0 ? <ArrowUpRight className="size-4" aria-hidden /> : <ArrowDownRight className="size-4" aria-hidden />}
                  {delta > 0 ? `+${delta}` : delta}
                </span>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        {SKILLS.map((sk) => (
          <Card key={sk} data-testid={`ielts-full-band-${sk}`}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{t(`ielts.skill.${sk}`)}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="tabular text-3xl font-bold">{ws.bands[sk] === null && grading ? <span className="text-base font-medium text-muted-foreground">{t('ielts.pendingBand')}</span> : band(ws.bands[sk])}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('ielts.writingTasks')}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <ItemList items={writing} label={(n) => t('ielts.task', { n })} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('ielts.speakingParts')}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <ItemList items={speaking} label={(n) => t('ielts.part', { n })} />
            {ws.speaking.criteria ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border px-5 py-3 text-sm" data-testid="ielts-full-criteria">
                {CRITERIA.map((c) => (
                  <React.Fragment key={c}>
                    <dt className="text-muted-foreground">{t(`ielts.criteria.${c}`)}</dt>
                    <dd className="tabular text-right font-medium">{band(ws.speaking.criteria?.[c])}</dd>
                  </React.Fragment>
                ))}
              </dl>
            ) : null}
          </CardContent>
        </Card>
      </div>
      {!grading ? <RegradeBar attemptId={result.attempt_id} sw={ws} /> : null}
      <p className="text-xs text-muted-foreground">{t('ielts.estimateNote')}</p>
    </div>
  );
}

function ItemList({ items, label }: { items: IeltsWsResult['items']; label: (n: number) => string }) {
  const t = useTranslations('toeicSw');
  return (
    <ul className="divide-y divide-border" data-testid="ielts-full-items">
      {items.map((it) => (
        <li key={it.question_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3" data-testid="ielts-full-item" data-section={it.section_code} data-status={it.status}>
          <span className="font-medium">{label(it.number)}</span>
          <span className="flex items-center gap-3">
            {it.status === 'pending' ? (
              <Badge variant="secondary">{t('status.pending')}</Badge>
            ) : it.status === 'graded' ? (
              <span className="tabular font-semibold" data-testid="ielts-full-item-band">
                {band(it.score)}
              </span>
            ) : (
              <Badge variant="outline" title={it.error_code ? (t.has(`errorCodes.${it.error_code}`) ? t(`errorCodes.${it.error_code}` as never) : it.error_code) : undefined}>
                {t(`status.${it.status}`)} · 0
              </Badge>
            )}
            {it.submission_id && it.status === 'graded' ? (
              <Link href={`/submissions/${it.submission_id}`} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
                {t('detail')}
              </Link>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
