'use client';

import * as React from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, Headphones, Play, RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { programDef } from '@allingo/schemas/program/registry';
import type { DictationItem, DictationResult } from '@allingo/schemas/api/speech';
import { Button, Card, CardContent, cn, Label, NativeSelect, Spinner, Textarea } from '@allingo/ui';
import { EmptyState, ErrorState } from '@/components/states';
import { isSubmitEnter } from '@/lib/ime';
import { applyStoredRubyPref } from '@/lib/ruby-pref';
import { checkDictation, getDictationItems, speechKeys } from '@/lib/speech-api';
import { useSectionLabel } from '@/features/attempt/section-label';
import { useProgram } from '@/features/program/program-context';

/** Phát một đoạn [start_ms, end_ms] của audio (dừng ở mốc cuối) */
export function playSegment(audio: HTMLAudioElement, startMs: number, endMs: number, rate = 1): Promise<void> {
  audio.pause();
  audio.playbackRate = rate;
  audio.currentTime = startMs / 1000;
  const stopAt = endMs / 1000;
  const onTime = () => {
    if (audio.currentTime >= stopAt) {
      audio.pause();
      audio.removeEventListener('timeupdate', onTime);
    }
  };
  audio.addEventListener('timeupdate', onTime);
  return audio.play();
}

const STATUS_CLASS: Record<DictationResult['words'][number]['status'], string> = {
  correct: 'bg-success/15',
  close: 'bg-accent/25',
  wrong: 'bg-destructive/15 line-through decoration-destructive',
  missing: 'bg-muted text-muted-foreground',
};

/**
 * C6 – `/[program]/dictation`: nghe từng câu trong audio Listening → gõ lại → so khớp từng từ (server).
 * D8: JLPT/HSK (`unit = char`) – gõ bằng bộ gõ (Enter an toàn với IME), kết quả từng chữ liền nhau, nhóm chú âm hiện furigana.
 */
export function DictationPage() {
  const t = useTranslations('dictation');
  const program = useProgram();
  const sectionLabel = useSectionLabel();
  const sections = (programDef(program)?.sections ?? []).filter((s) => s.skill === 'listening').map((s) => s.code);
  const [section, setSection] = React.useState<string>('');
  const items = useQuery({ queryKey: speechKeys.dictation(program, section || null), queryFn: () => getDictationItems(program, section || null) });
  const list = items.data?.data ?? [];
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6" data-testid="dictation-page">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
      </header>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="dictation-section">{t('section')}</Label>
          <NativeSelect id="dictation-section" value={section} onChange={(e) => setSection(e.target.value)} data-testid="dictation-section">
            <option value="">{t('allSections')}</option>
            {sections.map((s) => (
              <option key={s} value={s}>
                {sectionLabel(s)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => void items.refetch()} className="gap-1.5" data-testid="dictation-shuffle">
          <RotateCcw className="size-4" aria-hidden />
          {t('newSet')}
        </Button>
      </div>
      {items.isPending ? (
        <div className="flex justify-center py-10">
          <Spinner label={t('loading')} />
        </div>
      ) : items.isError ? (
        <ErrorState error={items.error} onRetry={() => void items.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState title={t('empty.title')} description={t('empty.desc')} />
      ) : (
        // key theo lần tải: "Lượt câu mới"/đổi phần thi → quay về câu 1
        <DictationRun key={items.dataUpdatedAt} list={list} />
      )}
    </div>
  );
}

function DictationRun({ list }: { list: DictationItem[] }) {
  const t = useTranslations('dictation');
  const [index, setIndex] = React.useState(0);
  const item = list[Math.min(index, list.length - 1)]!;
  return (
    <>
      <p className="tabular text-sm text-muted-foreground">{t('progress', { current: index + 1, total: list.length })}</p>
      <DictationCard key={item.id} item={item} onNext={index + 1 < list.length ? () => setIndex(index + 1) : null} />
    </>
  );
}

function DictationCard({ item, onNext }: { item: DictationItem; onNext: (() => void) | null }) {
  const t = useTranslations('dictation');
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const [text, setText] = React.useState('');
  const check = useMutation({ mutationFn: () => checkDictation(item.id, text) });
  const lang = programDef(item.program)?.target_language ?? 'en';
  const charUnit = item.unit === 'char';
  const hintId = `dict-${item.id}-hint`;
  React.useEffect(() => () => audioRef.current?.pause(), []);
  // Furigana của kết quả theo tuỳ chọn người học (ẩn/hiện `<rt>` bằng CSS trên <html>)
  React.useEffect(() => {
    if (lang === 'ja') applyStoredRubyPref();
  }, [lang]);
  const play = (rate: number) => {
    audioRef.current ??= new Audio(item.audio_url);
    void playSegment(audioRef.current, item.start_ms, item.end_ms, rate).catch(() => undefined);
  };
  const r = check.data;
  const submit = () => {
    if (text.trim() && !check.isPending && !r) check.mutate();
  };
  return (
    <Card data-testid="dictation-card">
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" onClick={() => play(1)} className="gap-1.5" data-testid="dictation-play">
            <Headphones className="size-4" aria-hidden />
            {t('play')}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => play(0.75)} className="gap-1.5" data-testid="dictation-play-slow">
            <Play className="size-4" aria-hidden />
            {t('playSlow')}
          </Button>
          <span className="text-xs text-muted-foreground" data-testid="dictation-count">
            {charUnit ? t('chars', { count: item.word_count }) : t('words', { count: item.word_count })}
          </span>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`dict-${item.id}`}>{t('typeWhatYouHear')}</Label>
          <Textarea
            id={`dict-${item.id}`}
            lang={lang}
            value={text}
            onChange={(e) => setText(e.target.value)}
            // Enter kiểm tra, Shift+Enter xuống dòng; KHÔNG kiểm tra khi Enter đang chốt chữ của bộ gõ tiếng Nhật/Trung
            onKeyDown={(e) => {
              if (isSubmitEnter(e)) {
                e.preventDefault();
                submit();
              }
            }}
            rows={3}
            spellCheck={false}
            autoComplete="off"
            disabled={!!r}
            aria-describedby={hintId}
            data-testid="dictation-input"
          />
          <p id={hintId} className="text-xs text-muted-foreground">
            {lang === 'en' ? null : <span className="block">{t('hintCjk')}</span>}
            <span className="block">{t('enterHint')}</span>
          </p>
        </div>
        {!r ? (
          <Button type="button" onClick={submit} disabled={!text.trim() || check.isPending} className="gap-1.5" data-testid="dictation-check">
            {check.isPending ? <Spinner className="size-4" aria-hidden /> : <Check className="size-4" aria-hidden />}
            {t('check')}
          </Button>
        ) : (
          <div className="space-y-3" data-testid="dictation-result" data-correct={r.is_correct}>
            <p className="text-sm font-medium">{r.is_correct ? t('resultCorrect', { score: Math.round(r.score * 100) }) : t('resultScore', { score: Math.round(r.score * 100) })}</p>
            {/* Tiếng Anh: từng từ cách nhau; tiếng Nhật/Trung: từng chữ / nhóm chú âm liền nhau, furigana trên chữ Hán */}
            <p lang={lang} className={cn('flex flex-wrap', charUnit ? 'text-lg leading-10' : 'gap-1 leading-8')} data-testid="dictation-diff" data-unit={item.unit}>
              {r.words.map((w, i) => (
                <span
                  key={i}
                  className={cn('rounded', charUnit ? 'px-px' : 'px-1', STATUS_CLASS[w.status])}
                  title={w.typed && w.status !== 'correct' ? t('youTyped', { typed: w.typed }) : w.ruby ? `${w.expected}（${w.ruby}）` : undefined}
                  data-testid="dictation-word"
                  data-status={w.status}
                >
                  {w.ruby ? (
                    <ruby data-testid="ruby">
                      {w.expected}
                      <rp>(</rp>
                      <rt>{w.ruby}</rt>
                      <rp>)</rp>
                    </ruby>
                  ) : (
                    w.expected
                  )}
                </span>
              ))}
            </p>
            {r.extra.length ? (
              <p className="text-xs text-muted-foreground" lang={charUnit ? lang : undefined}>
                {charUnit ? t('extraChars', { chars: r.extra.join('、') }) : t('extra', { words: r.extra.join(', ') })}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">{t('legend')}</p>
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => { setText(''); check.reset(); }} data-testid="dictation-retry">
                {t('retry')}
              </Button>
              {onNext ? (
                <Button type="button" size="sm" onClick={onNext} data-testid="dictation-next">
                  {t('next')}
                </Button>
              ) : null}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
