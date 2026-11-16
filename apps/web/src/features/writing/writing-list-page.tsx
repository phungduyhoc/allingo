'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, FileText, History, PenLine } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { writingTasksOf, type Submission, type WritingTask } from '@allingo/schemas/api/writing';
import { Badge, buttonVariants, Card, CardContent, cn } from '@allingo/ui';
import { Link } from '@/i18n/navigation';
import { CardSkeleton, EmptyState, ErrorState } from '@/components/states';
import { getMySubmissions, getWritingTasks, writingKeys } from '@/lib/writing-api';
import { useFlag } from '@/features/flags/flags-provider';
import { useProgram } from '@/features/program/program-context';
import { formatWritingScore } from './writing-model';
import { useTaskTypeLabel } from './writing-ui';

/**
 * C4 – `/[program]/writing`: đề Writing đã phát hành theo nhiệm vụ (IELTS Task 1 Academic/General, Task 2; TOEIC Q1–5/6–7/8)
 * kèm lần nộp gần nhất, và lịch sử bài đã chấm. Chấm AI chỉ Pro – server quyết định (403 upgrade khi nộp).
 */
export function WritingListPage() {
  const t = useTranslations('writing');
  const program = useProgram();
  const label = useTaskTypeLabel();
  const enabled = useFlag('ff.grading.writing');
  const tasks = useQuery({ queryKey: writingKeys.tasks(program), queryFn: () => getWritingTasks(program) });
  const history = useQuery({ queryKey: writingKeys.history({ program, kind: 'writing' }), queryFn: () => getMySubmissions({ program, kind: 'writing' }) });
  const groups = writingTasksOf(program).map((d) => ({ type: d.type, items: (tasks.data?.data ?? []).filter((x) => x.task_type === d.type) }));

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-8 sm:px-6" data-testid="writing-list">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        {!enabled ? (
          <p className="text-sm text-destructive" data-testid="writing-disabled">
            {t('disabled')}
          </p>
        ) : null}
      </header>

      {tasks.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : tasks.isError ? (
        <ErrorState error={tasks.error} onRetry={() => void tasks.refetch()} />
      ) : (tasks.data?.data.length ?? 0) === 0 ? (
        <EmptyState title={t('empty.title')} description={t('empty.desc')} />
      ) : (
        groups
          .filter((g) => g.items.length > 0)
          .map((g) => (
            <section key={g.type} className="space-y-3" aria-labelledby={`wt-${g.type}`} data-testid={`writing-group-${g.type}`}>
              <h2 id={`wt-${g.type}`} className="text-lg font-semibold">
                {label(g.type)}
              </h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {g.items.map((task) => (
                  <TaskCard key={task.question_id} task={task} program={program} />
                ))}
              </div>
            </section>
          ))
      )}

      <section className="space-y-3" aria-labelledby="writing-history">
        <h2 id="writing-history" className="flex items-center gap-2 text-lg font-semibold">
          <History className="size-5" aria-hidden />
          {t('history.title')}
        </h2>
        {history.isPending ? (
          <CardSkeleton lines={2} />
        ) : history.isError ? (
          <ErrorState error={history.error} onRetry={() => void history.refetch()} />
        ) : (history.data?.data.length ?? 0) === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="writing-history-empty">
            {t('history.empty')}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border" data-testid="writing-history">
            {(history.data?.data ?? []).map((s) => (
              <HistoryRow key={s.id} s={s} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function TaskCard({ task, program }: { task: WritingTask; program: string }) {
  const t = useTranslations('writing');
  return (
    <Card className="flex flex-col" data-testid="writing-task">
      <CardContent className="flex flex-1 flex-col gap-3 p-5">
        <p className="line-clamp-3 text-sm">{task.stem.split(/\n\s*\n/)[0]}</p>
        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <FileText className="size-3.5" aria-hidden />
            {task.word_limit.min > 0 ? t('task.minWords', { min: task.word_limit.min }) : task.word_limit.max ? t('task.maxWords', { max: task.word_limit.max }) : null}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3.5" aria-hidden />
            {t('task.minutes', { minutes: Math.max(1, Math.round(task.time_limit_sec / 60)) })}
          </span>
          {task.image ? <Badge variant="secondary">{t('task.hasImage')}</Badge> : null}
        </div>
        <div className="mt-auto flex items-center justify-between gap-2">
          {task.my_last ? (
            <Badge variant={task.my_last.status === 'graded' ? 'default' : 'secondary'} data-testid="writing-task-last">
              {task.my_last.status === 'graded' ? t('task.lastScore', { score: formatWritingScore(task.my_last.overall_score, task.scale, task.max_score) }) : t(`status.${task.my_last.status}` as never)}
            </Badge>
          ) : (
            <span />
          )}
          <Link href={`/${program}/writing/${task.question_id}`} className={cn(buttonVariants({ size: 'sm' }), 'gap-1.5')} data-testid="writing-start">
            <PenLine className="size-4" aria-hidden />
            {task.my_last ? t('task.writeAgain') : t('task.write')}
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

function HistoryRow({ s }: { s: Submission }) {
  const t = useTranslations('writing');
  const format = useFormatter();
  const label = useTaskTypeLabel();
  const scale = s.result?.scale ?? s.prompt?.scale ?? 'band';
  const max = s.result?.max_score ?? s.prompt?.max_score ?? 9;
  return (
    <li>
      <Link href={`/submissions/${s.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/50" data-testid="writing-history-item">
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{s.prompt ? label(s.prompt.task_type) : t('history.unknownTask')}</span>
          <span className="block text-xs text-muted-foreground">
            {format.dateTime(new Date(s.created_at), { dateStyle: 'medium', timeStyle: 'short' })} · {t('history.words', { count: s.word_count ?? 0 })}
          </span>
        </span>
        <Badge variant={s.status === 'graded' ? 'default' : s.status === 'failed' ? 'destructive' : 'secondary'} className="tabular shrink-0">
          {s.status === 'graded' ? formatWritingScore(s.result?.overall_score, scale, max) : t(`status.${s.status}` as never)}
        </Badge>
      </Link>
    </li>
  );
}
