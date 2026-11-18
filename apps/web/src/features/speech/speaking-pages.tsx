'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Clock, Dices, Mic, AudioLines } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { impromptuPartsOf, speakingTasksOf, type SpeakingTask } from '@allingo/schemas/api/speech';
import type { Submission } from '@allingo/schemas/api/writing';
import { Badge, buttonVariants, Card, CardContent, cn, Spinner } from '@allingo/ui';
import { Link, useRouter } from '@/i18n/navigation';
import { CardSkeleton, EmptyState, ErrorState } from '@/components/states';
import { handleExamLockedError } from '@/lib/exam-lock';
import { notifyQuotaExceeded } from '@/lib/quota';
import { getSpeakingTask, getSpeakingTasks, redoSpeaking, speechKeys, submitSpeaking, uploadRecording } from '@/lib/speech-api';
import { getMySubmissions, getSubmission, writingKeys } from '@/lib/writing-api';
import { useFlag } from '@/features/flags/flags-provider';
import { useProgram } from '@/features/program/program-context';
import { formatWritingScore } from '@/features/writing/writing-model';
import { WritingErrorNotice } from '@/features/writing/writing-ui';
import { RecorderPanel } from './recorder-panel';
import type { Recording } from './use-recorder';

function useSpeakingLabel(): (type: string) => string {
  const t = useTranslations('speaking');
  return (type) => (t.has(`taskTypes.${type}` as never) ? t(`taskTypes.${type}` as never) : type);
}

/** C5 – `/[program]/speaking`: đề Speaking theo phần thi + lịch sử bài nói đã chấm */
export function SpeakingListPage() {
  const t = useTranslations('speaking');
  const tw = useTranslations('writing');
  const format = useFormatter();
  const program = useProgram();
  const label = useSpeakingLabel();
  const enabled = useFlag('ff.grading.speaking');
  const voiceEnabled = useFlag('ff.ai.voice_realtime');
  const tasks = useQuery({ queryKey: speechKeys.speakingTasks(program), queryFn: () => getSpeakingTasks(program) });
  const history = useQuery({ queryKey: writingKeys.history({ program, kind: 'speaking' }), queryFn: () => getMySubmissions({ program, kind: 'speaking' }) });
  const groups = speakingTasksOf(program).map((d) => ({ type: d.type, items: (tasks.data?.data ?? []).filter((x) => x.task_type === d.type) }));
  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-8 sm:px-6" data-testid="speaking-list">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        {!enabled ? <p className="text-sm text-destructive">{t('disabled')}</p> : null}
      </header>
      {/* Đợt 5: hội thoại giọng nói thời gian thực với AI */}
      {voiceEnabled ? (
        <Card className="border-navy/30 bg-navy/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="min-w-0 space-y-1">
              <p className="font-semibold">{t('live.entry')}</p>
              <p className="text-sm text-muted-foreground">{t('live.entryDesc')}</p>
            </div>
            <Link href={`/${program}/speaking/live`} className={cn(buttonVariants({ variant: 'navy', size: 'sm' }), 'gap-1.5')} data-testid="speaking-live">
              <AudioLines className="size-4" aria-hidden />
              {t('live.start')}
            </Link>
          </CardContent>
        </Card>
      ) : null}
      {impromptuPartsOf(program).length ? (
        <Card className="border-accent/50 bg-accent/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="min-w-0 space-y-1">
              <p className="font-semibold">{t('impromptu.entry')}</p>
              <p className="text-sm text-muted-foreground">{t('impromptu.entryDesc')}</p>
            </div>
            <Link href={`/${program}/speaking/impromptu`} className={cn(buttonVariants({ variant: 'gold', size: 'sm' }), 'gap-1.5')} data-testid="speaking-impromptu">
              <Dices className="size-4" aria-hidden />
              {t('impromptu.draw')}
            </Link>
          </CardContent>
        </Card>
      ) : null}
      {tasks.isPending ? (
        <CardSkeleton />
      ) : tasks.isError ? (
        <ErrorState error={tasks.error} onRetry={() => void tasks.refetch()} />
      ) : (tasks.data?.data.length ?? 0) === 0 ? (
        <EmptyState title={t('empty.title')} description={t('empty.desc')} />
      ) : (
        groups
          .filter((g) => g.items.length > 0)
          .map((g) => (
            <section key={g.type} className="space-y-3" data-testid={`speaking-group-${g.type}`}>
              <h2 className="text-lg font-semibold">{label(g.type)}</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {g.items.map((task) => (
                  <Card key={task.question_id} data-testid="speaking-task">
                    <CardContent className="flex h-full flex-col gap-3 p-5">
                      <p className="line-clamp-3 text-sm">{task.stem}</p>
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Clock className="size-3.5" aria-hidden />
                        {task.prep_seconds > 0 ? t('task.prepAndSpeak', { prep: task.prep_seconds, speak: task.response_seconds }) : t('task.speak', { speak: task.response_seconds })}
                      </span>
                      <div className="mt-auto flex items-center justify-between gap-2">
                        {task.my_last ? <Badge variant={task.my_last.status === 'graded' ? 'default' : 'secondary'}>{task.my_last.status === 'graded' ? tw('task.lastScore', { score: formatWritingScore(task.my_last.overall_score, task.scale, task.max_score) }) : tw(`status.${task.my_last.status}` as never)}</Badge> : <span />}
                        <Link href={`/${program}/speaking/${task.question_id}`} className={cn(buttonVariants({ size: 'sm' }), 'gap-1.5')} data-testid="speaking-start">
                          <Mic className="size-4" aria-hidden />
                          {t('task.start')}
                        </Link>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          ))
      )}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{tw('history.title')}</h2>
        {(history.data?.data.length ?? 0) === 0 ? (
          <p className="text-sm text-muted-foreground">{t('historyEmpty')}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border" data-testid="speaking-history">
            {(history.data?.data ?? []).map((s: Submission) => (
              <li key={s.id}>
                <Link href={`/submissions/${s.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/50" data-testid="speaking-history-item">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{s.prompt ? label(s.prompt.task_type) : t('title')}</span>
                    <span className="block text-xs text-muted-foreground">{format.dateTime(new Date(s.created_at), { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </span>
                  <Badge variant={s.status === 'graded' ? 'default' : s.status === 'failed' ? 'destructive' : 'secondary'} className="tabular shrink-0">
                    {s.status === 'graded' ? formatWritingScore(s.result?.overall_score, s.result?.scale ?? 'band', s.result?.max_score ?? 9) : tw(`status.${s.status}` as never)}
                  </Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** C5 – `/[program]/speaking/[questionId]` (`?redo=<id>`): đề (cue card, câu hỏi, đoạn đọc to, thông tin, tranh) → chuẩn bị → ghi âm → nộp */
export function SpeakingTaskPage({ questionId }: { questionId: string }) {
  const t = useTranslations('speaking');
  const search = useSearchParams();
  const redoOf = search.get('redo');
  const task = useQuery({ queryKey: speechKeys.speakingTask(questionId), queryFn: () => getSpeakingTask(questionId), enabled: !redoOf });
  const parent = useQuery({ queryKey: writingKeys.submission(redoOf ?? ''), queryFn: () => getSubmission(redoOf!), enabled: !!redoOf });
  const prompt = (redoOf ? parent.data?.prompt : task.data) as Omit<SpeakingTask, 'my_last'> | null | undefined;
  if (redoOf ? parent.isPending : task.isPending) {
    return (
      <div className="flex justify-center py-16">
        <Spinner label={t('loading')} />
      </div>
    );
  }
  if (!prompt || !('prep_seconds' in prompt)) return <ErrorState error={(redoOf ? parent.error : task.error) ?? new Error('not_found')} />;
  return <SpeakingTaskView prompt={prompt} redoOf={redoOf} />;
}

function SpeakingTaskView({ prompt, redoOf }: { prompt: Omit<SpeakingTask, 'my_last'>; redoOf: string | null }) {
  const t = useTranslations('speaking');
  const program = useProgram();
  const label = useSpeakingLabel();
  const router = useRouter();
  const qc = useQueryClient();
  const [idem] = React.useState(() => crypto.randomUUID());
  const submit = useMutation({
    mutationFn: async (r: Recording) => {
      const recordingId = await uploadRecording(r.blob, r.mime, r.durationMs);
      return redoOf ? redoSpeaking(redoOf, recordingId, idem) : submitSpeaking({ program: prompt.program, questionVersionId: prompt.question_version_id, recordingId }, idem);
    },
    onSuccess: (s) => {
      qc.setQueryData(writingKeys.submission(s.id), s);
      void qc.invalidateQueries({ queryKey: ['writing', 'history'] });
      router.push(`/submissions/${s.id}`);
    },
    onError: (err) => {
      handleExamLockedError(err);
      notifyQuotaExceeded(err);
    },
  });
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6 sm:px-6" data-testid="speaking-task-page" data-task-type={prompt.task_type}>
      <Link href={`/${program}/speaking`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        {t('backToList')}
      </Link>
      <Card>
        <CardContent className="space-y-4 p-5" data-testid="speaking-prompt">
          <h1 className="text-lg font-semibold">{label(prompt.task_type)}</h1>
          <p className="whitespace-pre-line text-sm leading-relaxed">{prompt.stem}</p>
          {prompt.cue_points.length ? (
            <div className="rounded-md border border-border bg-muted/40 p-3" data-testid="speaking-cue-card">
              <p className="text-sm font-medium">{t('youShouldSay')}</p>
              <ul className="list-disc pl-5 text-sm">
                {prompt.cue_points.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {prompt.questions.length ? (
            <ol className="list-decimal space-y-1 pl-5 text-sm" data-testid="speaking-questions">
              {prompt.questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ol>
          ) : null}
          {prompt.reading_text ? <p className="rounded-md border border-border bg-muted/40 p-3 text-base leading-relaxed" data-testid="speaking-reading-text">{prompt.reading_text}</p> : null}
          {prompt.info_text ? <pre className="whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-3 font-sans text-sm">{prompt.info_text}</pre> : null}
          {/* eslint-disable-next-line @next/next/no-img-element -- ảnh đề qua URL ký hết hạn (không tối ưu bằng next/image) */}
          {prompt.image ? <img src={prompt.image.url} alt={t('imageAlt')} className="w-full rounded-md border border-border bg-white" /> : null}
          <p className="text-xs text-muted-foreground">{prompt.scale === 'band' ? t('scaleBand') : t('scalePoints', { max: prompt.max_score })}</p>
        </CardContent>
      </Card>
      <RecorderPanel maxSeconds={prompt.response_seconds} prepSeconds={prompt.prep_seconds} submitLabel={t('submit')} submitting={submit.isPending} onSubmit={(r) => submit.mutate(r)} testId="speaking-recorder" />
      <WritingErrorNotice error={submit.error} />
      <p className="text-xs text-muted-foreground">{t('estimateNote')}</p>
    </div>
  );
}
