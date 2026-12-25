'use client';

import { RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button, cn } from '@allingo/ui';
import { RubyText } from '@/components/ruby-text';
import type { AnswerInputOf, PublicQuestionContent } from '@/lib/types';
import type { RendererProps } from './types';

type Content = Extract<PublicQuestionContent, { type: 'ordering' }>;
type Answer = AnswerInputOf<'ordering'>;

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/**
 * Đợt 4 – sắp xếp thành câu (HSK 完成句子, sắp xếp từ): bấm từ ở "Từ cho sẵn" để thêm vào cuối câu, bấm từ trong câu để bỏ ra.
 * Không kéo thả (dùng được bằng bàn phím + trình đọc màn hình). Review: tô đúng/sai từng vị trí + câu đúng.
 */
export function Ordering({ content, answer, onChange, disabled, review, questionId }: RendererProps<Content, Answer>) {
  const t = useTranslations('attempt.ordering');
  const order = answer?.order ?? [];
  const byKey = new Map(content.items.map((i) => [i.key, i.text]));
  const pool = content.items.filter((i) => !order.includes(i.key));
  const correct = review && Array.isArray(review.correctAnswer) ? (review.correctAnswer as string[]) : null;
  const joiner = content.items.some((i) => CJK.test(i.text)) ? '' : ' ';
  const locked = disabled || !!review;
  const set = (next: string[]) => onChange({ type: 'ordering', order: next });

  return (
    <div className="space-y-4" data-testid="ordering">
      <div>
        <p id={`ord-${questionId}-answer`} className="mb-2 text-sm font-medium text-muted-foreground">
          {t('answer')}
        </p>
        <div
          role="list"
          aria-labelledby={`ord-${questionId}-answer`}
          className="flex min-h-12 flex-wrap items-center gap-2 rounded-lg border border-dashed border-border bg-muted/30 p-2"
          data-testid="ordering-answer"
        >
          {order.length === 0 ? <span className="px-1 text-sm text-muted-foreground">{t('empty')}</span> : null}
          {order.map((k, i) => {
            const state = correct ? (correct[i] === k ? 'correct' : 'wrong') : undefined;
            return (
              <span role="listitem" key={k}>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => set(order.filter((x) => x !== k))}
                  aria-label={t('remove', { word: byKey.get(k) ?? k, position: i + 1 })}
                  className={cn(
                    'rounded-md border px-3 py-1.5 text-base outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40',
                    'border-navy bg-navy/5 dark:border-accent dark:bg-accent/10',
                    state === 'correct' && 'border-success bg-success/10',
                    state === 'wrong' && 'border-destructive bg-destructive/10',
                  )}
                  data-testid={`ordering-picked-${k}`}
                  data-state={state}
                >
                  <RubyText text={byKey.get(k) ?? k} />
                </button>
              </span>
            );
          })}
        </div>
      </div>
      {!review ? (
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p id={`ord-${questionId}-pool`} className="text-sm font-medium text-muted-foreground">
              {t('pool')}
            </p>
            {order.length ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => set([])}
                disabled={locked}
                data-testid="ordering-reset"
              >
                <RotateCcw aria-hidden />
                {t('reset')}
              </Button>
            ) : null}
          </div>
          <div
            role="list"
            aria-labelledby={`ord-${questionId}-pool`}
            className="flex flex-wrap gap-2"
            data-testid="ordering-pool"
          >
            {pool.map((i) => (
              <span role="listitem" key={i.key}>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => set([...order, i.key])}
                  aria-label={t('add', { word: i.text })}
                  className="rounded-md border border-border bg-card px-3 py-1.5 text-base outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/40"
                  data-testid={`ordering-pool-${i.key}`}
                >
                  <RubyText text={i.text} />
                </button>
              </span>
            ))}
          </div>
        </div>
      ) : null}
      {order.length ? (
        <p className="text-sm" data-testid="ordering-preview">
          <span className="text-muted-foreground">{t('preview')} </span>
          <RubyText text={order.map((k) => byKey.get(k) ?? k).join(joiner)} />
        </p>
      ) : null}
      {correct ? (
        <p className="text-sm font-medium text-success" data-testid="ordering-correct">
          {t('correct')} <RubyText text={correct.map((k) => byKey.get(k) ?? k).join(joiner)} />
        </p>
      ) : null}
    </div>
  );
}
