'use client';

import { useTranslations } from 'next-intl';
import { Badge, Card, CardContent, CardHeader, CardTitle, cn } from '@allingo/ui';
import { levelLabel, type PointsView } from './points-scale';

/** Đợt 4 – thẻ điểm JLPT/HSK: tổng /tối đa, đỗ/trượt (ước tính), từng phần tính điểm có vạch điểm sàn */
export function PointsScoreCard({ view }: { view: PointsView }) {
  const t = useTranslations('result.points');
  const tc = useTranslations('common');
  return (
    <Card className="bg-navy text-navy-foreground" data-testid="points-card" data-program={view.program}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-sm font-medium text-white/70">{t('title', { level: levelLabel(view) })}</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          {view.passed === true ? (
            <Badge variant="success" data-testid="points-passed">
              {t('passed')}
            </Badge>
          ) : view.passed === false ? (
            <Badge variant="destructive" data-testid="points-failed">
              {t('failed')}
            </Badge>
          ) : null}
          <Badge variant="gold">{tc('estimated')}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="flex items-baseline gap-2">
          <span className="tabular text-5xl font-extrabold tracking-tight text-accent" data-testid="points-total">
            {view.total ?? '—'}
          </span>
          <span className="tabular text-lg text-white/80">/ {view.totalMax}</span>
        </p>
        <p className="text-sm text-white/90" data-testid="points-pass-mark">
          {view.total === null ? t('partial') : t('passMark', { pass: view.passMark })}
        </p>
        <ul className="space-y-3">
          {view.sections.map((s) => (
            <li key={s.key} data-testid={`points-section-${s.key}`} data-meets-min={s.meetsMin ?? undefined}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-semibold">{t(`sections.${s.key}` as never)}</span>
                <span className="tabular">
                  <span className="text-lg font-bold text-accent">{s.scaled}</span> / {s.max}
                  <span className="ml-2 text-xs text-white/70">
                    {t('rawOf', { correct: s.correct, total: s.total })}
                  </span>
                </span>
              </div>
              <div className="relative mt-1 h-2 rounded-full bg-white/15" aria-hidden>
                <div
                  className={cn('h-2 rounded-full', s.meetsMin === false ? 'bg-destructive' : 'bg-accent')}
                  style={{ width: `${Math.min(100, (s.scaled / s.max) * 100)}%` }}
                />
                {s.minPass !== null ? (
                  <span
                    className="absolute top-[-3px] h-3.5 w-0.5 bg-white"
                    style={{ left: `${(s.minPass / s.max) * 100}%` }}
                  />
                ) : null}
              </div>
              {s.minPass !== null ? (
                <p className={cn('mt-1 text-xs', s.meetsMin === false ? 'font-semibold text-white' : 'text-white/70')}>
                  {s.meetsMin === false ? t('belowMin', { min: s.minPass }) : t('minPass', { min: s.minPass })}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="text-xs leading-relaxed text-white/70">{t(view.program === 'jlpt' ? 'noteJlpt' : 'noteHsk')}</p>
      </CardContent>
    </Card>
  );
}
