'use client';

import { useTranslations } from 'next-intl';
import type { PronunciationScore } from '@allingo/schemas/api/speech';
import { cn } from '@allingo/ui';
import { pronLanguage, suspectCount, toneCells } from './cjk-pron';

/** Màu theo điểm 0–100 (≥ 80 tốt, ≥ 60 tạm, còn lại cần luyện) */
export function scoreTone(score: number): 'good' | 'fair' | 'poor' {
  return score >= 80 ? 'good' : score >= 60 ? 'fair' : 'poor';
}

const TONE = { good: 'bg-success/15 text-foreground', fair: 'bg-accent/25 text-foreground', poor: 'bg-destructive/15 text-foreground underline decoration-destructive decoration-2' } as const;

/**
 * C5/C6 – điểm phát âm: 4 chỉ số + từng từ tô màu (rê/bấm xem âm vị). D8 – tiếng Nhật/Trung (`language`): chữ liền nhau (không
 * khoảng cách), `lang` đúng ngôn ngữ; tiếng Trung có `tones` → mỗi chữ kèm âm tiết pinyin + thanh theo văn bản mẫu, đánh dấu "có thể
 * sai thanh" (điểm âm tiết < 75 – dữ liệu thanh của server); tiếng Nhật chỉ điểm theo từ (không âm vị/trọng âm cao độ).
 */
export function PronunciationView({ score, testId = 'pronunciation', language }: { score: PronunciationScore; testId?: string; language?: string | null }) {
  const t = useTranslations('speechCommon');
  const lang = pronLanguage(score, language);
  const cjk = lang !== 'en';
  const cells = lang === 'zh' ? toneCells(score) : null;
  const metrics: Array<[string, number | null]> = [
    ['accuracy', score.accuracy],
    ['fluency', score.fluency],
    ['prosody', score.prosody],
    ['completeness', score.completeness],
  ];
  return (
    <div className="space-y-3" data-testid={testId} data-lang={lang}>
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
      {cells ? (
        <ToneGrid cells={cells} testId={testId} />
      ) : (
        <p lang={lang} className={cn('flex flex-wrap text-base leading-8', cjk ? 'gap-0 text-lg' : 'gap-1')} data-testid={`${testId}-words`}>
          {score.words.map((w, i) => (
            <span
              key={`${w.word}-${i}`}
              className={cn('rounded', cjk ? 'px-0' : 'px-1', TONE[scoreTone(w.score)])}
              title={!cjk && w.phonemes.length ? `${t('phonemes')}: ${w.phonemes.map((p) => `${p.p} ${Math.round(p.score)}`).join(' · ')}` : `${Math.round(w.score)}`}
              data-testid="pron-word"
              data-tone={scoreTone(w.score)}
            >
              {w.word}
              {!cjk && w.phonemes.some((p) => p.score < 60) ? (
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
      )}
      <p className="text-xs text-muted-foreground">{cells ? t('tones.legend') : cjk ? t('legendCjk') : t('legend')}</p>
    </div>
  );
}

/** D8 – tiếng Trung: mỗi chữ một ô (pinyin + thanh ở trên), tô theo điểm âm tiết; nghi sai thanh có viền và nhãn đọc màn hình */
function ToneGrid({ cells, testId }: { cells: NonNullable<ReturnType<typeof toneCells>>; testId: string }) {
  const t = useTranslations('speechCommon');
  const suspects = suspectCount(cells);
  return (
    <div className="space-y-2">
      <p lang="zh" className="flex flex-wrap items-end gap-0 text-lg leading-tight" data-testid={`${testId}-tones`}>
        {cells.flatMap((word, wi) =>
          word.map((c, ci) =>
            c.tone ? (
              <span
                key={`${wi}-${ci}`}
                className={cn('inline-flex flex-col items-center rounded px-0.5', TONE[scoreTone(c.tone.score)], c.tone.suspect && 'ring-2 ring-destructive')}
                title={`${c.tone.pinyin} · ${t('tones.expected', { tone: c.tone.expected })} · ${Math.round(c.tone.score)}${c.tone.suspect ? ` · ${t('tones.suspect')}` : ''}`}
                data-testid="pron-char"
                data-suspect={c.tone.suspect}
              >
                <span className="text-[11px] leading-none text-muted-foreground" lang="zh-Latn" data-testid="pron-pinyin">
                  {c.tone.pinyin}
                </span>
                <span>{c.char}</span>
                {c.tone.suspect ? <span className="sr-only">{t('tones.suspect')}</span> : null}
              </span>
            ) : (
              <span key={`${wi}-${ci}`} className="self-end">
                {c.char}
              </span>
            ),
          ),
        )}
      </p>
      <p className={cn('text-sm', suspects ? 'text-destructive' : 'text-muted-foreground')} data-testid={`${testId}-tone-summary`}>
        {suspects ? t('tones.suspectCount', { count: suspects }) : t('tones.noSuspect')}
      </p>
    </div>
  );
}
