'use client';

import { Clock, Lock, Play } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { isHskkLevel } from '@allingo/schemas/program/registry';
import { Badge, Button, cn } from '@allingo/ui';
import { useLocalized } from '@/lib/localized';
import type { TestSetSummary } from '@/lib/types';
import { useLaunchAccess } from '@/features/billing/launch';

export function TestSetCard({ summary, onOpen, busy, compact = false }: { summary: TestSetSummary; onOpen: (s: TestSetSummary) => void; busy?: boolean; compact?: boolean }) {
  const t = useTranslations('testSets');
  const tc = useTranslations('common');
  const tl = useTranslations('launch');
  const launch = useLaunchAccess();
  const L = useLocalized();
  const locked = summary.locked;
  // D8 – đề HSKK (HSK, level hskk_beginner | hskk_intermediate): nhãn cấp + điểm quy đổi 0–100 (score_breakdown của đề theo bước)
  const hskk = isHskkLevel(summary.level);
  const score = (s: number) => (hskk ? t('scoreOutOf', { score: s, max: 100 }) : s);

  return (
    <article
      className={cn('group relative flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 transition-colors sm:p-5', locked ? 'opacity-80' : 'hover:border-navy/40 dark:hover:border-accent/50')}
      data-testid={`test-set-${summary.code}`}
      aria-disabled={locked}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={summary.kind === 'full' ? 'default' : 'secondary'}>{t(`kind.${summary.kind}`)}</Badge>
            {hskk ? (
              <Badge variant="gold" data-testid="test-set-level">
                {t(`levels.${summary.level}`)}
              </Badge>
            ) : null}
            {summary.is_free ? <Badge variant="outline">{t('free')}</Badge> : null}
            {locked ? (
              <Badge variant="muted">
                <Lock aria-hidden />
                {tc('locked')}
              </Badge>
            ) : null}
          </div>
          <h3 className="mt-2 line-clamp-2 text-base font-semibold break-words sm:text-lg">{L(summary.title)}</h3>
        </div>
      </div>
      {/* Danh sách thông tin (trước đây <dl> chỉ có <dd> – sai cấu trúc, Lighthouse a11y "definition-list") */}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <li className="tabular font-medium text-foreground">{tc('questions', { count: summary.question_count })}</li>
        <li className="inline-flex items-center gap-1">
          <Clock className="size-3.5" aria-hidden />
          {summary.duration_sec ? t('duration', { minutes: Math.round(summary.duration_sec / 60) }) : t('noLimit')}
        </li>
        {!compact ? <li>{t('attemptsCount', { count: summary.attempts_count })}</li> : null}
        {summary.best_score !== null ? <li className="text-foreground">{t('best', { score: score(summary.best_score) })}</li> : null}
        {!compact && summary.last_score !== null ? <li>{t('last', { score: score(summary.last_score) })}</li> : null}
      </ul>
      <div className="mt-auto flex items-center justify-between gap-3">
        {/* v1.2 – R1: năm ra mắt – đề khoá chỉ còn với khách → "Đăng ký miễn phí để mở đề này" (không "Nâng cấp Pro") */}
        {locked ? <p className="text-xs text-muted-foreground">{launch.active ? tl('testLockedHint') : t('lockedHint')}</p> : <span />}
        <Button variant={locked ? 'outline' : 'navy'} size="sm" disabled={locked || busy} onClick={() => onOpen(summary)} aria-label={`${t('start')}: ${L(summary.title)}`}>
          {locked ? <Lock aria-hidden /> : <Play aria-hidden />}
          {t('start')}
        </Button>
      </div>
    </article>
  );
}
