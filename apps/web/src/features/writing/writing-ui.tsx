'use client';

import { Lock, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Alert, AlertDescription, AlertTitle, buttonVariants, cn } from '@allingo/ui';
import { getErrorCode, isApiError } from '@/lib/errors';
import { needsUpgrade, parseInsufficientCredits, parseQuotaExceeded } from '@/lib/quota';
import { CreditsNotice, QuotaExceededNotice } from '@/features/quota/quota-ui';
import { UpgradeCta, useLaunchAccess } from '@/features/billing/launch';
import { ExamLockBanner } from '@/features/exam-lock/exam-lock-banner';

/** Tiêu chí IELTS Writing theo thứ tự hiển thị (khoá criterion_scores) */
export const IELTS_CRITERIA = ['task', 'coherence_cohesion', 'lexical_resource', 'grammatical_range_accuracy'] as const;
/** C5: tiêu chí IELTS Speaking (FC, LR, GRA, P) */
export const IELTS_SPEAKING_CRITERIA = ['fluency_coherence', 'lexical_resource', 'grammatical_range_accuracy', 'pronunciation'] as const;

/** Nhãn loại nhiệm vụ Writing (i18n `writing.taskTypes.*`) */
export function useTaskTypeLabel(): (type: string) => string {
  const t = useTranslations('writing');
  return (type) => (t.has(`taskTypes.${type}` as never) ? t(`taskTypes.${type}` as never) : type);
}

/**
 * Lỗi khi nộp bài/tự sửa: 403 upgrade → CTA Pro; 402 → credit; 429 → quota; 403 exam_mode_locked → banner Exam Mode;
 * 400 text_too_short/long → số từ; còn lại → thông điệp theo mã lỗi chung.
 */
export function WritingErrorNotice({ error, className }: { error: unknown; className?: string }) {
  const t = useTranslations('writing');
  const te = useTranslations('errors');
  const tl = useTranslations('launch');
  // v1.2 – R1: năm ra mắt – 403 upgrade chỉ còn với khách → mời đăng ký miễn phí, không mời mua gói Pro
  const launch = useLaunchAccess();
  if (!error) return null;
  if (needsUpgrade(error)) {
    return (
      <Alert variant="gold" className={className} data-testid="writing-upgrade" data-launch={launch.active ? 'true' : 'false'}>
        <Lock aria-hidden />
        <AlertTitle>{launch.active ? tl('lockedTitle') : t('upgrade.title')}</AlertTitle>
        <AlertDescription>
          <p>{launch.active ? tl('lockedDesc') : t('upgrade.desc')}</p>
          <UpgradeCta className={cn(buttonVariants({ variant: 'gold', size: 'sm' }), 'mt-2')}>{t('upgrade.cta')}</UpgradeCta>
        </AlertDescription>
      </Alert>
    );
  }
  if (parseInsufficientCredits(error)) return <CreditsNotice error={error} className={className} />;
  if (parseQuotaExceeded(error)) return <QuotaExceededNotice error={error} className={className} />;
  if (isApiError(error, 'exam_mode_locked')) {
    const attemptId = (error.details?.attempt_id as string | undefined) ?? null;
    return <ExamLockBanner attemptId={attemptId} message={t('examLocked')} className={className} testId="writing-exam-locked" />;
  }
  const reason = isApiError(error) ? (error.details?.reason as string | undefined) : undefined;
  const message =
    reason === 'text_too_short'
      ? t('errors.tooShort', { min: Number(isApiError(error) ? (error.details?.min_words ?? 0) : 0) })
      : reason === 'text_too_long'
        ? t('errors.tooLong', { max: Number(isApiError(error) ? (error.details?.max_words ?? 0) : 0) })
        : reason === 'stale_version'
          ? t('errors.staleVersion')
          : reason && t.has(`errors.${reason}` as never)
            ? t(`errors.${reason}` as never) // C5/C6: recording_too_short, recording_not_uploaded, recording_in_use, no_speech
            : te(`codes.${getErrorCode(error)}`);
  return (
    <Alert variant="destructive" className={className} data-testid="writing-error" data-reason={reason ?? getErrorCode(error)}>
      <TriangleAlert aria-hidden />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
