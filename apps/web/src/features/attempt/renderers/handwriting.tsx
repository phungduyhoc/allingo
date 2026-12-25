'use client';

import { useTranslations } from 'next-intl';
import { cn, Input, Label } from '@allingo/ui';
import { useLocalized } from '@/lib/localized';
import type { AnswerInputOf, PublicQuestionContent } from '@/lib/types';
import type { RendererProps } from './types';

type Content = Extract<PublicQuestionContent, { type: 'handwriting' }>;
type Answer = AnswerInputOf<'handwriting'>;

/**
 * Đợt 4 – viết chữ Hán/Kanji theo cách đọc (HSK 3 书写 phần 2: nhìn pinyin viết chữ): trả lời bằng bộ gõ tiếng Trung/Nhật – server
 * so với chữ đích (ẩn khi làm bài). Chưa có bảng viết tay (nhận dạng nét) – A358.
 */
export function Handwriting({
  content,
  answer,
  onChange,
  disabled,
  review,
  questionId,
}: RendererProps<Content, Answer>) {
  const t = useTranslations('attempt.handwriting');
  const loc = useLocalized();
  const lang = content.script === 'hanzi' ? 'zh' : 'ja';
  const id = `hw-${questionId}`;
  const correct =
    review && review.correctAnswer && typeof review.correctAnswer === 'object'
      ? ((review.correctAnswer as { target?: string }).target ?? null)
      : null;
  const state = review ? (review.isCorrect ? 'correct' : 'wrong') : undefined;
  return (
    <div className="space-y-3" data-testid="handwriting">
      {content.reading || content.meaning ? (
        <p className="text-sm">
          {content.reading ? (
            <span
              lang={lang === 'zh' ? 'zh-Latn-pinyin' : 'ja'}
              className="mr-3 text-lg font-semibold"
              data-testid="handwriting-reading"
            >
              {content.reading}
            </span>
          ) : null}
          {content.meaning ? <span className="text-muted-foreground">{loc(content.meaning)}</span> : null}
        </p>
      ) : null}
      <div className="space-y-1.5">
        <Label htmlFor={id}>{t(lang === 'zh' ? 'labelZh' : 'labelJa')}</Label>
        <Input
          id={id}
          lang={lang}
          maxLength={16}
          autoComplete="off"
          value={answer?.text ?? ''}
          onChange={(e) => onChange({ type: 'handwriting', text: e.target.value })}
          disabled={disabled || !!review}
          aria-describedby={`${id}-hint`}
          className={cn(
            'w-40 text-2xl',
            state === 'correct' && 'border-success',
            state === 'wrong' && 'border-destructive',
          )}
          data-testid="handwriting-input"
          data-state={state}
        />
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {t('hint')}
        </p>
      </div>
      {correct ? (
        <p lang={lang} className="text-sm font-medium text-success" data-testid="handwriting-correct">
          {t('correct')} <span className="text-xl">{correct}</span>
        </p>
      ) : null}
    </div>
  );
}
