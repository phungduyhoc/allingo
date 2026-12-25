'use client';

import * as React from 'react';
import { Mic, RotateCcw, Send, Square, Timer } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Alert, AlertDescription, Button, cn, Spinner } from '@allingo/ui';
import { Link } from '@/i18n/navigation';
import { formatClock } from '@/features/attempt/clock';
import { useRecorder, type Recording } from './use-recorder';
import { ensureVoiceConsent } from '@/lib/voice-consent';

/**
 * Khối ghi âm dùng chung (Speaking, Shadowing): (tuỳ chọn) đếm ngược chuẩn bị → tự bắt đầu ghi; ghi tối đa `maxSeconds` (tự dừng);
 * nghe lại; ghi lại; gửi. Nhắc đồng ý xử lý giọng nói (trang pháp lý) – ghi âm là dữ liệu cá nhân (CLAUDE.md §9).
 */
export function RecorderPanel({
  maxSeconds,
  prepSeconds = 0,
  submitLabel,
  submitting,
  disabled,
  onSubmit,
  compact = false,
  testId = 'recorder',
}: {
  maxSeconds: number;
  prepSeconds?: number;
  submitLabel: string;
  submitting: boolean;
  disabled?: boolean;
  onSubmit: (recording: Recording) => void;
  compact?: boolean;
  testId?: string;
}) {
  const t = useTranslations('speechCommon');
  const rec = useRecorder({ maxMs: maxSeconds * 1000 });
  const [prepLeft, setPrepLeft] = React.useState<number | null>(null);

  const { start } = rec;
  const startNow = React.useCallback(() => {
    setPrepLeft(null);
    void start();
  }, [start]);

  // Đếm ngược thời gian chuẩn bị (IELTS Part 2: 60 giây) – hết giờ tự bắt đầu ghi âm như phòng thi
  React.useEffect(() => {
    if (prepLeft === null) return;
    const id = window.setTimeout(() => (prepLeft <= 1 ? startNow() : setPrepLeft(prepLeft - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [prepLeft, startNow]);

  // Đợt 1 (S180): hỏi đồng ý xử lý giọng nói (một lần/phiên bản) TRƯỚC khi chuẩn bị/ghi âm; từ chối → không ghi
  const begin = async () => {
    if (!(await ensureVoiceConsent())) return;
    if (prepSeconds > 0) setPrepLeft(prepSeconds);
    else void start();
  };
  const remaining = Math.max(0, maxSeconds * 1000 - rec.elapsedMs);

  return (
    <div className={cn('space-y-3', !compact && 'rounded-lg border border-border p-4')} data-testid={testId} data-state={prepLeft !== null ? 'prep' : rec.state}>
      {prepLeft !== null ? (
        <div className="flex items-center justify-between gap-3" data-testid={`${testId}-prep`}>
          <span className="inline-flex items-center gap-2 text-sm font-medium">
            <Timer className="size-4" aria-hidden />
            {t('prep', { seconds: prepLeft })}
          </span>
          <Button type="button" size="sm" variant="outline" onClick={startNow} data-testid={`${testId}-skip-prep`}>
            {t('startNow')}
          </Button>
        </div>
      ) : rec.state === 'recording' ? (
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 text-sm font-medium text-destructive" role="timer" data-testid={`${testId}-timer`}>
            <span className="size-2.5 animate-pulse rounded-full bg-destructive" aria-hidden />
            {t('recording', { left: formatClock(remaining) })}
          </span>
          <Button type="button" size="sm" variant="destructive" onClick={rec.stop} className="gap-1.5" data-testid={`${testId}-stop`}>
            <Square className="size-4" aria-hidden />
            {t('stop')}
          </Button>
        </div>
      ) : rec.state === 'recorded' && rec.recording ? (
        <div className="space-y-3">
          <audio controls src={rec.recording.url} className="w-full" data-testid={`${testId}-playback`}>
            <track kind="captions" />
          </audio>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="tabular text-xs text-muted-foreground">{t('duration', { time: formatClock(rec.recording.durationMs) })}</span>
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={rec.reset} disabled={submitting} className="gap-1.5" data-testid={`${testId}-redo`}>
                <RotateCcw className="size-4" aria-hidden />
                {t('again')}
              </Button>
              <Button type="button" size="sm" onClick={() => onSubmit(rec.recording!)} disabled={submitting || disabled} className="gap-1.5" data-testid={`${testId}-submit`}>
                {submitting ? <Spinner className="size-4" aria-hidden /> : <Send className="size-4" aria-hidden />}
                {submitLabel}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            {t('consentNote')}{' '}
            <Link href="/legal/voice-consent" className="underline">
              {t('consentLink')}
            </Link>
          </span>
          <Button type="button" onClick={() => void begin()} disabled={disabled || rec.state === 'requesting'} className="gap-1.5" data-testid={`${testId}-start`}>
            {rec.state === 'requesting' ? <Spinner className="size-4" aria-hidden /> : <Mic className="size-4" aria-hidden />}
            {prepSeconds > 0 ? t('startPrep', { seconds: prepSeconds }) : t('start')}
          </Button>
        </div>
      )}
      {rec.error ? (
        <Alert variant="destructive" data-testid={`${testId}-error`} data-error={rec.error}>
          <AlertDescription>{t(`errors.${rec.error}` as never)}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
