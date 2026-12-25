'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Play, Send, Timer } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import {
  compactOutline,
  countEssayWords,
  WRITING_TASKS,
  type Submission,
  type WritingTask,
} from '@allingo/schemas/api/writing';
import { Badge, Button, Card, CardContent, cn, Input, Label, Spinner, Textarea } from '@allingo/ui';
import { Link, useRouter } from '@/i18n/navigation';
import { ErrorState } from '@/components/states';
import { handleExamLockedError } from '@/lib/exam-lock';
import { notifyQuotaExceeded } from '@/lib/quota';
import { createSubmission, getSubmission, getWritingTask, redoSubmission, writingKeys } from '@/lib/writing-api';
import { formatClock, clockTone } from '@/features/attempt/clock';
import { useProgram } from '@/features/program/program-context';
import {
  clearDraft,
  draftKey,
  emptyOutline,
  loadDraft,
  OUTLINE_MAX_POINTS,
  OUTLINE_TASK_TYPES,
  practiceRemaining,
  saveDraft,
  type OutlineDraft,
  type WritingDraft,
} from './writing-model';
import { useTaskTypeLabel, WritingErrorNotice } from './writing-ui';

/**
 * C4 – trình soạn bài Writing `/[program]/writing/[questionId]` (`?redo=<submissionId>` = làm lại cùng phiên bản đề):
 * đề (ảnh biểu đồ/tranh, từ khoá, e-mail, gạch đầu dòng), đếm từ CÙNG quy tắc server (countEssayWords), đồng hồ luyện tập theo
 * thời gian khuyến nghị (hết giờ vẫn nộp được), nháp tự lưu localStorage, nộp → 202 → trang kết quả chờ chấm.
 */
export function WritingEditorPage({ questionId }: { questionId: string }) {
  const t = useTranslations('writing');
  const program = useProgram();
  const search = useSearchParams();
  const redoOf = search.get('redo');
  const task = useQuery({
    queryKey: writingKeys.task(questionId),
    queryFn: () => getWritingTask(questionId),
    enabled: !redoOf,
  });
  const parent = useQuery({
    queryKey: writingKeys.submission(redoOf ?? ''),
    queryFn: () => getSubmission(redoOf!),
    enabled: !!redoOf,
  });
  // Làm lại: đề theo phiên bản bài gốc (nội dung có phiên bản – CLAUDE.md §5.9)
  const prompt: Omit<WritingTask, 'my_last'> | null | undefined = redoOf
    ? writingPromptOf(parent.data?.prompt)
    : task.data;
  const loading = redoOf ? parent.isPending : task.isPending;
  const error = redoOf ? parent.error : task.error;

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner label={t('loading')} />
      </div>
    );
  }
  if (error || !prompt)
    return (
      <ErrorState
        error={error ?? new Error('not_found')}
        onRetry={() => void (redoOf ? parent.refetch() : task.refetch())}
      />
    );
  return (
    <Editor
      key={`${prompt.question_version_id}:${redoOf ?? ''}`}
      prompt={prompt}
      program={program}
      redoOf={redoOf}
      parent={parent.data ?? null}
    />
  );
}

/** Bài gốc của "làm lại" có thể là Speaking (C5) – trình soạn Writing chỉ nhận đề Writing. */
function writingPromptOf(p: Submission['prompt'] | undefined): Omit<WritingTask, 'my_last'> | null | undefined {
  if (!p) return p;
  return 'word_limit' in p ? p : null;
}

function Editor({
  prompt,
  program,
  redoOf,
  parent,
}: {
  prompt: Omit<WritingTask, 'my_last'>;
  program: string;
  redoOf: string | null;
  parent: Submission | null;
}) {
  const t = useTranslations('writing');
  const label = useTaskTypeLabel();
  const router = useRouter();
  const qc = useQueryClient();
  const def = WRITING_TASKS[prompt.task_type];
  const key = draftKey(prompt.question_version_id, redoOf);
  const [draft, setDraft] = React.useState<WritingDraft>(
    () =>
      loadDraft(key) ?? {
        text: parent?.text_body ?? '',
        outline: parent?.outline
          ? {
              thesis: parent.outline.thesis ?? '',
              main_points: parent.outline.main_points.length ? parent.outline.main_points : ['', ''],
              conclusion: parent.outline.conclusion ?? '',
            }
          : undefined,
        started_at: null,
        idem_key: crypto.randomUUID(),
        updated_at: Date.now(),
      },
  );
  const withOutline = OUTLINE_TASK_TYPES.includes(prompt.task_type);
  const setOutline = (o: OutlineDraft) => setDraft((d) => ({ ...d, outline: o, updated_at: Date.now() }));
  const [now, setNow] = React.useState(() => Date.now());
  const words = countEssayWords(draft.text);
  // Đợt 4: HSK đếm theo chữ Hán (countEssayWords tính mỗi chữ một đơn vị)
  const chars = WRITING_TASKS[prompt.task_type]?.length_unit === 'chars';
  const min = prompt.word_limit.min;
  const max = prompt.word_limit.max;
  const remaining = practiceRemaining(draft.started_at, prompt.time_limit_sec, now);

  React.useEffect(() => {
    if (draft.started_at === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [draft.started_at]);

  // Tự lưu nháp (trễ 400 ms)
  React.useEffect(() => {
    const id = window.setTimeout(() => saveDraft(key, draft), 400);
    return () => window.clearTimeout(id);
  }, [key, draft]);

  const update = (text: string) =>
    setDraft((d) => ({
      ...d,
      text,
      started_at: d.started_at ?? (text.trim() ? Date.now() : null),
      updated_at: Date.now(),
    }));
  const start = () => setDraft((d) => ({ ...d, started_at: d.started_at ?? Date.now() }));

  const submit = useMutation({
    mutationFn: () => {
      const timeSpent = draft.started_at
        ? Math.min(7200, Math.round((Date.now() - draft.started_at) / 1000))
        : undefined;
      // Đợt 1: dàn ý rỗng (mọi ô trống) không gửi
      const outline = withOutline ? compactOutline(draft.outline) : undefined;
      return redoOf
        ? redoSubmission(
            redoOf,
            { text_body: draft.text, time_spent_sec: timeSpent, ...(outline ? { outline } : {}) },
            draft.idem_key,
          )
        : createSubmission(
            {
              program: prompt.program,
              kind: 'writing',
              prompt_ref_type: 'question',
              prompt_ref_id: prompt.question_version_id,
              text_body: draft.text,
              time_spent_sec: timeSpent,
              ...(outline ? { outline } : {}),
            },
            draft.idem_key,
          );
    },
    onSuccess: (s) => {
      clearDraft(key);
      qc.setQueryData(writingKeys.submission(s.id), s);
      void qc.invalidateQueries({ queryKey: ['writing', 'history'] });
      router.push(`/submissions/${s.id}`);
    },
    onError: (err) => {
      handleExamLockedError(err);
      notifyQuotaExceeded(err);
      // Khoá đã dùng với nội dung khác (409) → khoá mới cho lần nộp sau
      setDraft((d) => ({ ...d, idem_key: crypto.randomUUID() }));
    },
  });

  const tooFew = words < def.accept_min_words;
  const overMax = max !== null && words > max;
  const tone = clockTone(remaining);

  return (
    <div
      className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-6"
      data-testid="writing-editor"
      data-task-type={prompt.task_type}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/${program}/writing`}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          {t('backToList')}
        </Link>
        <div className="flex items-center gap-2">
          {redoOf ? <Badge variant="secondary">{t('editor.redoBadge')}</Badge> : null}
          {remaining === null ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={start}
              className="gap-1.5"
              data-testid="writing-start-timer"
            >
              <Play className="size-4" aria-hidden />
              {t('editor.startTimer', { minutes: Math.round(prompt.time_limit_sec / 60) })}
            </Button>
          ) : (
            <span
              className={cn(
                'tabular inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-semibold',
                remaining <= 0 || tone === 'danger'
                  ? 'bg-destructive/10 text-destructive'
                  : tone === 'warning'
                    ? 'bg-accent/20 text-accent-foreground'
                    : 'bg-muted',
              )}
              data-testid="writing-timer"
              data-tone={remaining <= 0 ? 'expired' : tone}
              role="timer"
            >
              <Timer className="size-4" aria-hidden />
              {remaining > 0 ? formatClock(remaining) : t('editor.timeUp')}
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardContent className="space-y-4 p-5" data-testid="writing-prompt">
            <h1 className="text-lg font-semibold">{label(prompt.task_type)}</h1>
            <p className="whitespace-pre-line text-sm leading-relaxed">{prompt.stem}</p>
            {/* eslint-disable-next-line @next/next/no-img-element -- ảnh đề qua URL ký hết hạn (không tối ưu bằng next/image) */}
            {prompt.image ? (
              <img
                src={prompt.image.url}
                alt={t('editor.imageAlt')}
                className="w-full rounded-md border border-border bg-white"
                data-testid="writing-image"
              />
            ) : null}
            {prompt.keywords.length ? (
              <div className="flex flex-wrap items-center gap-2" data-testid="writing-keywords">
                <span className="text-sm text-muted-foreground">{t('editor.keywords')}</span>
                {prompt.keywords.map((k) => (
                  <Badge key={k} variant="outline" className="text-sm">
                    {k}
                  </Badge>
                ))}
              </div>
            ) : null}
            {prompt.request_text ? (
              <pre className="whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-3 font-sans text-sm">
                {prompt.request_text}
              </pre>
            ) : null}
            {prompt.bullets.length ? (
              <div className="space-y-1">
                <p className="text-sm font-medium">{t('editor.bullets')}</p>
                <ul className="list-disc space-y-0.5 pl-5 text-sm">
                  {prompt.bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p className="text-xs text-muted-foreground">
              {prompt.scale === 'band' ? t('editor.scaleBand') : t('editor.scalePoints', { max: prompt.max_score })}
            </p>
          </CardContent>
        </Card>

        <div className="space-y-3">
          {withOutline ? (
            <OutlineBox value={draft.outline ?? emptyOutline()} onChange={setOutline} initiallyOpen={!!draft.outline} />
          ) : null}
          <div className="space-y-1.5">
            <div className="flex items-end justify-between gap-2">
              <Label htmlFor="writing-text">{t('editor.yourAnswer')}</Label>
              <span
                className={cn(
                  'tabular text-sm',
                  min > 0 && words < min ? 'text-accent-foreground' : overMax ? 'text-destructive' : 'text-success',
                )}
                data-testid="writing-word-count"
                data-words={words}
                aria-live="polite"
              >
                {chars
                  ? min > 0
                    ? t('editor.charsOfMin', { count: words, min })
                    : max
                      ? t('editor.charsOfMax', { count: words, max })
                      : t('editor.chars', { count: words })
                  : min > 0
                    ? t('editor.wordsOfMin', { count: words, min })
                    : max
                      ? t('editor.wordsOfMax', { count: words, max })
                      : t('editor.words', { count: words })}
              </span>
            </div>
            <Textarea
              lang={chars ? 'zh' : undefined}
              id="writing-text"
              value={draft.text}
              onChange={(e) => update(e.target.value)}
              rows={prompt.task_type === 'toeic_w_q1_5' ? 4 : 18}
              spellCheck={false}
              autoComplete="off"
              className="font-[inherit] leading-relaxed"
              placeholder={t('editor.placeholder')}
              data-testid="writing-textarea"
            />
            <p className="text-xs text-muted-foreground">{t('editor.draftSaved')}</p>
          </div>
          <WritingErrorNotice error={submit.error} />
          {tooFew && draft.text.trim() ? (
            <p className="text-sm text-muted-foreground">{t('errors.tooShort', { min: def.accept_min_words })}</p>
          ) : null}
          <div className="flex flex-wrap items-center justify-end gap-3">
            <p className="text-xs text-muted-foreground">{t('editor.estimateNote')}</p>
            <Button
              type="button"
              onClick={() => submit.mutate()}
              disabled={submit.isPending || tooFew || overMax}
              className="gap-1.5"
              data-testid="writing-submit"
            >
              {submit.isPending ? <Spinner className="size-4" aria-hidden /> : <Send className="size-4" aria-hidden />}
              {t('editor.submit')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Đợt 1 – "Dàn ý của tôi" (S176): luận điểm, 2–6 ý chính, kết luận. Tuỳ chọn – AI dùng để nhận xét bài có bám dàn ý (không chấm
 * dàn ý); lưu cùng nháp localStorage.
 */
function OutlineBox({
  value,
  onChange,
  initiallyOpen,
}: {
  value: OutlineDraft;
  onChange: (o: OutlineDraft) => void;
  initiallyOpen: boolean;
}) {
  const t = useTranslations('writing');
  const setPoint = (i: number, v: string) =>
    onChange({ ...value, main_points: value.main_points.map((p, j) => (j === i ? v : p)) });
  return (
    <details className="rounded-lg border border-border bg-card p-4" open={initiallyOpen} data-testid="writing-outline">
      <summary className="cursor-pointer text-sm font-semibold" data-testid="writing-outline-toggle">
        {t('editor.outline.title')}
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-muted-foreground">{t('editor.outline.hint')}</p>
        <div className="space-y-1">
          <Label htmlFor="outline-thesis" className="text-xs">
            {t('editor.outline.thesis')}
          </Label>
          <Input
            id="outline-thesis"
            value={value.thesis}
            maxLength={300}
            onChange={(e) => onChange({ ...value, thesis: e.target.value })}
            data-testid="outline-thesis"
          />
        </div>
        {value.main_points.map((p, i) => (
          <div key={i} className="space-y-1">
            <Label htmlFor={`outline-point-${i}`} className="text-xs">
              {t('editor.outline.point', { n: i + 1 })}
            </Label>
            <Input
              id={`outline-point-${i}`}
              value={p}
              maxLength={300}
              onChange={(e) => setPoint(i, e.target.value)}
              data-testid={`outline-point-${i}`}
            />
          </div>
        ))}
        {value.main_points.length < OUTLINE_MAX_POINTS ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChange({ ...value, main_points: [...value.main_points, ''] })}
            data-testid="outline-add-point"
          >
            {t('editor.outline.addPoint')}
          </Button>
        ) : null}
        <div className="space-y-1">
          <Label htmlFor="outline-conclusion" className="text-xs">
            {t('editor.outline.conclusion')}
          </Label>
          <Input
            id="outline-conclusion"
            value={value.conclusion}
            maxLength={300}
            onChange={(e) => onChange({ ...value, conclusion: e.target.value })}
            data-testid="outline-conclusion"
          />
        </div>
      </div>
    </details>
  );
}
