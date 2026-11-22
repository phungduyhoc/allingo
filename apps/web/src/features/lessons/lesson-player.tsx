'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, CheckCircle2, CircleDot, Dumbbell, Lock, PartyPopper, XCircle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ApiError } from '@allingo/api-client';
import type { LessonDetail, LessonStep, LessonStepResult } from '@allingo/schemas/api/lessons';
import { pickLocalized, type LocalizedText } from '@allingo/schemas/common';
import { Alert, AlertDescription, AlertTitle, Badge, Button, buttonVariants, Card, CardContent, Progress, Spinner } from '@allingo/ui';
import { Link } from '@/i18n/navigation';
import { Markdown } from '@/components/markdown';
import { PageHeader } from '@/components/page-header';
import { CardSkeleton, ErrorState } from '@/components/states';
import { QuestionRenderer } from '@/features/attempt/question-renderer';
import { QuestionStem } from '@/features/attempt/question-stem';
import { useInvalidatePlan } from '@/features/plan/queries';
import { useProgram, useProgramHref } from '@/features/program/program-context';
import { UpgradeCta, useLaunchAccess } from '@/features/billing/launch';
import { completeLessonStep, getLesson } from '@/lib/lessons-api';
import { useLocalized } from '@/lib/localized';
import type { AnswerInput, PublicQuestionContent } from '@/lib/types';

type CheckResult = NonNullable<LessonStepResult['result']>;

/** Bước đang làm = bước đầu tiên chưa xong (null khi đã xong cả bài) */
function currentStepOf(l: LessonDetail): number | null {
  return l.steps.find((s) => !s.done)?.step_no ?? null;
}

function lessonKey(lessonId: string) {
  return ['lessons', lessonId] as const;
}

/**
 * Đợt 1 – bài học từng bước (`/lessons/{id}`): thanh tiến độ, các bước đã xong + bước đang làm (bước sau ẩn), bước `teach` đọc
 * rồi "Tiếp tục", bước `check` trả lời → server chấm (đáp án + giải thích chỉ có trong kết quả), `practice`/`drill`/`ai_grade`
 * tự báo xong. Bước cuối → thẻ hoàn thành (% đúng, XP); lộ trình tự đánh dấu task bài học (sự kiện lesson.completed).
 */
export function LessonPage({ lessonId }: { lessonId: string }) {
  const t = useTranslations('taskContent');
  const L = useLocalized();
  const program = useProgram();
  const href = useProgramHref();
  const qc = useQueryClient();
  const invalidatePlan = useInvalidatePlan();
  const lesson = useQuery({ queryKey: lessonKey(lessonId), queryFn: () => getLesson(lessonId) });
  const [results, setResults] = React.useState<Record<number, CheckResult>>({});
  const [earned, setEarned] = React.useState<number | null>(null);
  const tl = useTranslations('launch');
  const launch = useLaunchAccess();

  const complete = useMutation({
    mutationFn: (v: { stepNo: number; answer?: AnswerInput | null }) => completeLessonStep(lessonId, v.stepNo, v.answer),
    onSuccess: (r) => {
      const result = r.result;
      if (result) setResults((m) => ({ ...m, [r.step_no]: result }));
      qc.setQueryData<LessonDetail>(lessonKey(lessonId), (old) =>
        old ? { ...old, progress: r.progress, steps: old.steps.map((s) => ({ ...s, done: r.progress.status === 'completed' || s.step_no < r.progress.current_step })) } : old,
      );
      if (r.lesson_completed) {
        setEarned(r.xp_earned);
        invalidatePlan(program);
      }
    },
    onError: (err) => {
      const outOfOrder = err instanceof ApiError && (err.details as { reason?: string } | undefined)?.reason === 'step_out_of_order';
      toast.error(outOfOrder ? t('outOfOrder') : t('stepFailed'));
      if (outOfOrder) void lesson.refetch();
    },
  });

  if (lesson.isPending) return <CardSkeleton lines={6} />;
  if (lesson.isError) return <ErrorState error={lesson.error} onRetry={() => void lesson.refetch()} />;
  const l = lesson.data;
  const total = l.steps.length;
  const doneCount = l.steps.filter((s) => s.done).length;
  const current = currentStepOf(l);
  const visible = l.locked ? [] : l.steps.filter((s) => s.done || s.step_no === current);
  const finished = l.progress?.status === 'completed';

  return (
    <div className="mx-auto max-w-3xl space-y-6" data-testid="lesson-page">
      <PageHeader title={L(l.title)} description={l.summary ? L(l.summary) : undefined} />
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">
          <BookOpen aria-hidden />
          {t(`lessonKind.${l.kind}`)}
        </Badge>
        {l.est_minutes ? <Badge variant="outline">{t('minutes', { count: l.est_minutes })}</Badge> : null}
      </div>
      <div className="space-y-1.5" data-testid="lesson-progress" data-done={doneCount} data-total={total}>
        <p className="tabular text-sm text-muted-foreground">{t('progressLabel', { done: doneCount, total })}</p>
        <Progress value={total ? (doneCount / total) * 100 : 0} tone={finished ? 'success' : 'primary'} label={t('progressLabel', { done: doneCount, total })} />
      </div>

      {l.locked ? (
        <Alert data-testid="lesson-locked">
          <Lock aria-hidden />
          {/* v1.2 – R1: năm ra mắt – bài khoá chỉ còn với khách → mời đăng ký miễn phí */}
          <AlertTitle>{launch.active ? tl('lockedTitle') : t('lockedTitle')}</AlertTitle>
          <AlertDescription className="space-y-3">
            <span className="block">{launch.active ? tl('lockedDesc') : t('lockedDesc')}</span>
            <UpgradeCta className={buttonVariants({ variant: 'gold', size: 'sm' })}>{t('upgrade')}</UpgradeCta>
          </AlertDescription>
        </Alert>
      ) : null}

      <ol className="space-y-4">
        {visible.map((s) => (
          <li key={s.step_no}>
            <StepCard
              step={s}
              total={total}
              isCurrent={s.step_no === current}
              result={results[s.step_no] ?? null}
              pending={complete.isPending && complete.variables?.stepNo === s.step_no}
              onComplete={(answer) => complete.mutate({ stepNo: s.step_no, answer })}
            />
          </li>
        ))}
      </ol>

      {finished ? (
        <Card className="border-success/40" data-testid="lesson-complete">
          <CardContent className="space-y-3">
            <p className="flex items-center gap-2 font-semibold">
              <PartyPopper className="size-5 text-success" aria-hidden />
              {t('completedTitle')}
            </p>
            <p className="text-sm text-muted-foreground">{t('completedDesc')}</p>
            <div className="flex flex-wrap gap-2">
              {l.progress?.score !== null && l.progress?.score !== undefined ? (
                <Badge variant="outline" data-testid="lesson-score">
                  {t('scoreLabel', { score: Math.round(l.progress.score) })}
                </Badge>
              ) : null}
              {earned ? (
                <Badge variant="secondary" data-testid="lesson-xp">
                  {t('xpEarned', { xp: earned })}
                </Badge>
              ) : null}
            </div>
            <Link href={href('today')} className={buttonVariants({ variant: 'navy' })} data-testid="lesson-back-today">
              <ArrowLeft aria-hidden />
              {t('backToday')}
            </Link>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

interface StepCardProps {
  step: LessonStep;
  total: number;
  isCurrent: boolean;
  result: CheckResult | null;
  pending: boolean;
  onComplete: (answer?: AnswerInput | null) => void;
}

function StepCard({ step, total, isCurrent, result, pending, onComplete }: StepCardProps) {
  const t = useTranslations('taskContent');
  const locale = useLocale();
  const ref = React.useRef<HTMLDivElement>(null);
  // Bước mới mở → cuộn tới (không cuộn ở lần tải đầu khi đang ở bước 1)
  React.useEffect(() => {
    if (isCurrent && step.step_no > 1) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [isCurrent, step.step_no]);

  const doneButton = (label: string, testId = 'lesson-step-continue') =>
    isCurrent ? (
      <Button variant="navy" onClick={() => onComplete()} disabled={pending} data-testid={testId}>
        {pending ? <Spinner className="size-4" /> : <CheckCircle2 aria-hidden />}
        {label}
      </Button>
    ) : null;

  return (
    <Card ref={ref} className={isCurrent ? 'border-primary/50' : undefined} data-testid={`lesson-step-${step.step_no}`} data-step-type={step.step_type} data-state={step.done ? 'done' : 'current'}>
      <CardContent className="space-y-3">
        <p className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
          {step.done ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <CircleDot className="size-4 text-primary" aria-hidden />}
          {t('stepOf', { n: step.step_no, total })} · {t(`stepType.${step.step_type}`)}
        </p>
        {step.step_type === 'teach' ? (
          <>
            <Markdown source={pickLocalized(step.content as LocalizedText, locale)} className="text-sm leading-relaxed" />
            {doneButton(t('continue'))}
          </>
        ) : step.step_type === 'check' ? (
          <CheckStep step={step} isCurrent={isCurrent} result={result} pending={pending} onSubmit={(a) => onComplete(a)} />
        ) : step.step_type === 'practice' || step.step_type === 'drill' ? (
          <>
            <p className="flex items-center gap-2 text-sm">
              <Dumbbell className="size-4 text-muted-foreground" aria-hidden />
              {t('practiceStep', { count: practiceCount(step.content) })}
            </p>
            {doneButton(t('practiceDone'))}
          </>
        ) : (
          <>
            <p className="text-sm">{t('aiGradeStep')}</p>
            {doneButton(t('markStepDone'))}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function practiceCount(content: Record<string, unknown>): number {
  const ids = content.question_ids ?? content.question_keys;
  return Array.isArray(ids) ? ids.length : 0;
}

function CheckStep({ step, isCurrent, result, pending, onSubmit }: { step: LessonStep; isCurrent: boolean; result: CheckResult | null; pending: boolean; onSubmit: (a: AnswerInput) => void }) {
  const t = useTranslations('taskContent');
  const locale = useLocale();
  const [answer, setAnswer] = React.useState<AnswerInput | null>(null);
  const question = (step.content as { question?: PublicQuestionContent }).question;
  // Đã trả lời ở phiên trước (tải lại trang) – server không trả lại đáp án
  if (step.done && !result) return <p className="text-sm text-muted-foreground">{t('checkDone')}</p>;
  if (!question) return null;
  return (
    <div className="space-y-3">
      {/* id khớp aria-labelledby của radiogroup (`q-<questionId>-stem`) */}
      <QuestionStem id={`q-lesson-${step.step_no}-stem`} stem={question.stem} className="text-base leading-relaxed" />
      <QuestionRenderer
        questionId={`lesson-${step.step_no}`}
        content={question}
        answer={answer}
        onChange={setAnswer}
        disabled={!isCurrent || pending}
        review={result ? { correctAnswer: result.correct_answer, details: null, isCorrect: result.correct } : undefined}
      />
      {result ? (
        <Alert variant={result.correct ? 'success' : 'destructive'} data-testid="lesson-check-result" data-correct={result.correct}>
          {result.correct ? <CheckCircle2 aria-hidden /> : <XCircle aria-hidden />}
          <AlertTitle>{result.correct ? t('correct') : t('incorrect')}</AlertTitle>
          {result.explanation ? (
            <AlertDescription>
              <Markdown source={pickLocalized(result.explanation, locale)} className="text-sm" />
            </AlertDescription>
          ) : null}
        </Alert>
      ) : isCurrent ? (
        <Button variant="navy" onClick={() => answer && onSubmit(answer)} disabled={!answer || pending} data-testid="lesson-check-submit">
          {pending ? <Spinner className="size-4" /> : null}
          {t('checkAnswer')}
        </Button>
      ) : null}
    </div>
  );
}
