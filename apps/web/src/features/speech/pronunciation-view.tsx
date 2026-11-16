'use client';

import { useTranslations } from 'next-intl';
import type { PronunciationScore } from '@allingo/schemas/api/speech';
import { cn } from '@allingo/ui';

/** Màu theo điểm 0–100 (≥ 80 tốt, ≥ 60 tạm, còn lại cần luyện) */
export function scoreTone(score: number): 'good' | 'fair' | 'poor' {
  return score >= 80 ? 'good' : score >= 60 ? 'fair' : 'poor';
}

const TONE = { good: 'bg-success/15 text-foreground', fair: 'bg-accent/25 text-foreground', poor: 'bg-destructive/15 text-foreground underline decoration-destructive decoration-2' } as const;

/** C5/C6 – điểm phát âm: 4 chỉ số + từng từ tô màu (rê/bấm xem âm vị) */
export function PronunciationView({ score, testId = 'pronunciation' }: { score: PronunciationScore; testId?: string }) {
  const t = useTranslations('speechCommon');
  const metrics: Array<[string, number | null]> = [
    ['accuracy', score.accuracy],
    ['fluency', score.fluency],
    ['prosody', score.prosody],
    ['completeness', score.completeness],
  ];
  return (
    <div className="space-y-3" data-testid={testId}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div className="rounded-md border border-border p-2 text-center">
          <p className="tabular text-2xl font-bold" data-testid={`${testId}-overall`}>
            {Math.round(score.overall)}
          </p>
          <p className="text-xs text-muted-foreground">{t('metrics.overall')}</p>
        </div>
        {metrics.map(([k, v]) => (
          <div key={k} className="rounded-md border border-border p-2 text-center">
            <p className="tabular text-lg font-semibold">{v === null ? '—' : Math.round(v)}</p>
            <p className="text-xs text-muted-foreground">{t(`metrics.${k}` as never)}</p>
          </div>
        ))}
      </div>
      {score.band !== null ? <p className="text-xs text-muted-foreground">{t('bandHint', { band: score.band.toFixed(1) })}</p> : null}
      <p className="flex flex-wrap gap-1 text-base leading-8" data-testid={`${testId}-words`}>
        {score.words.map((w, i) => (
          <span
            key={`${w.word}-${i}`}
            className={cn('rounded px-1', TONE[scoreTone(w.score)])}
            title={w.phonemes.length ? `${t('phonemes')}: ${w.phonemes.map((p) => `${p.p} ${Math.round(p.score)}`).join(' · ')}` : `${Math.round(w.score)}`}
            data-testid="pron-word"
            data-tone={scoreTone(w.score)}
          >
            {w.word}
            {w.phonemes.some((p) => p.score < 60) ? (
              <sup className="ml-0.5 text-[10px] text-destructive" aria-label={t('weakPhonemes')}>
                {w.phonemes
                  .filter((p) => p.score < 60)
                  .map((p) => p.p)
                  .join(',')}
              </sup>
            ) : null}
          </span>
        ))}
      </p>
      <p className="text-xs text-muted-foreground">{t('legend')}</p>
    </div>
  );
}
