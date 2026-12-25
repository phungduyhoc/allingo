'use client';

import { useTranslations } from 'next-intl';
import { Label, Textarea } from '@allingo/ui';
import { useProgramDef } from '@/features/program/program-context';
import type { AnswerInputOf, PublicQuestionContent } from '@/lib/types';
import type { RendererProps } from './types';

type Content = Extract<PublicQuestionContent, { type: 'dictation' }>;
type Answer = AnswerInputOf<'dictation'>;

/** Đợt 4 – nghe và chép lại (audio phát theo luồng nghe của màn làm bài); tiếng Nhật/Trung gõ bằng bộ gõ, chấm theo từng chữ */
export function Dictation({ answer, onChange, disabled, review, questionId }: RendererProps<Content, Answer>) {
  const t = useTranslations('attempt.dictation');
  const lang = useProgramDef().target_language;
  const correct = review && typeof review.correctAnswer === 'string' ? review.correctAnswer : null;
  const id = `dict-${questionId}`;
  return (
    <div className="space-y-2" data-testid="dictation">
      <Label htmlFor={id}>{t('label')}</Label>
      <Textarea
        id={id}
        lang={lang}
        rows={3}
        maxLength={4000}
        value={answer?.text ?? ''}
        onChange={(e) => onChange({ type: 'dictation', text: e.target.value })}
        disabled={disabled || !!review}
        aria-describedby={`${id}-hint`}
        data-testid="dictation-input"
      />
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {lang === 'en' ? t('hint') : t('hintCjk')}
      </p>
      {correct ? (
        <p lang={lang} className="text-sm font-medium text-success" data-testid="dictation-correct">
          {t('correct')} {correct}
        </p>
      ) : null}
    </div>
  );
}
