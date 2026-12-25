'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Dices, Lightbulb } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { ApiError } from '@allingo/api-client';
import { IMPROMPTU_TOPIC_GROUPS, impromptuPartsOf, type ImpromptuPart, type ImpromptuTopicGroup } from '@allingo/schemas/api/speech';
import type { Submission } from '@allingo/schemas/api/writing';
import { Alert, AlertDescription, Badge, Button, Card, CardContent, Spinner } from '@allingo/ui';
import { Link, useRouter } from '@/i18n/navigation';
import { EmptyState } from '@/components/states';
import { handleExamLockedError } from '@/lib/exam-lock';
import { notifyQuotaExceeded } from '@/lib/quota';
import { drawImpromptu, submitImpromptu, uploadRecording } from '@/lib/speech-api';
import { getMySubmissions, writingKeys } from '@/lib/writing-api';
import { useProgram } from '@/features/program/program-context';
import { formatWritingScore } from '@/features/writing/writing-model';
import { WritingErrorNotice } from '@/features/writing/writing-ui';
import { RecorderPanel } from './recorder-panel';
import type { Recording } from './use-recorder';

function Chip({ active, onClick, children, testId }: { active: boolean; onClick: () => void; children: React.ReactNode; testId: string }) {
  return (
    <Button type="button" size="sm" variant={active ? 'navy' : 'outline'} aria-pressed={active} onClick={onClick} data-testid={testId}>
      {children}
    </Button>
  );
}

/**
 * Đợt 1 – `/[program]/speaking/impromptu`: chọn Part + nhóm chủ đề → "Quay đề" (POST /impromptu/draw, không tốn credit) → đề + khung
 * gợi ý (framework, cụm từ, từ nối) → chuẩn bị/ghi âm như phòng thi → nộp `kind = impromptu` → trang kết quả Speaking. "Đề khác"
 * gửi `exclude` các đề vừa gặp để tránh lặp.
 */
export function ImpromptuPage() {
  const t = useTranslations('speaking');
  const tw = useTranslations('writing');
  const format = useFormatter();
  const program = useProgram();
  const router = useRouter();
  const qc = useQueryClient();
  const parts = impromptuPartsOf(program);
  const [part, setPart] = React.useState<ImpromptuPart | null>(parts[0] ?? null);
  const [topic, setTopic] = React.useState<ImpromptuTopicGroup | null>(null);
  const [seen, setSeen] = React.useState<string[]>([]);
  const [idem, setIdem] = React.useState(() => crypto.randomUUID());
  const history = useQuery({ queryKey: writingKeys.history({ program, kind: 'impromptu' }), queryFn: () => getMySubmissions({ program, kind: 'impromptu' }), enabled: parts.length > 0 });

  const draw = useMutation({
    mutationFn: () => drawImpromptu({ program: program as 'ielts' | 'toeic', ...(part ? { part } : {}), ...(topic ? { topic_group: topic } : {}), exclude: seen.slice(-20) }),
    onSuccess: (p) => {
      setSeen((s) => [...s, p.prompt_id]);
      setIdem(crypto.randomUUID());
    },
  });
  const prompt = draw.data;
  const submit = useMutation({
    mutationFn: async (r: Recording) => {
      const recordingId = await uploadRecording(r.blob, r.mime, r.durationMs);
      return submitImpromptu({ program, promptId: prompt!.prompt_id, recordingId }, idem);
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
  const notFound = draw.error instanceof ApiError && draw.error.status === 404;

  if (!parts.length) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <EmptyState title={t('impromptu.title')} description={t('impromptu.unsupported')} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-6" data-testid="impromptu-page">
      <Link href={`/${program}/speaking`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        {t('backToList')}
      </Link>
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{t('impromptu.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('impromptu.subtitle')}</p>
      </header>

      <Card>
        <CardContent className="space-y-4 p-5">
          {parts.length > 1 ? (
            <div className="space-y-2">
              <p className="text-sm font-medium">{t('impromptu.part')}</p>
              <div className="flex flex-wrap gap-2">
                {parts.map((p) => (
                  <Chip key={p} active={part === p} onClick={() => setPart(p)} testId={`impromptu-part-${p}`}>
                    {t(`impromptu.parts.${p}`)}
                  </Chip>
                ))}
              </div>
            </div>
          ) : null}
          <div className="space-y-2">
            <p className="text-sm font-medium">{t('impromptu.topic')}</p>
            <div className="flex flex-wrap gap-2">
              <Chip active={topic === null} onClick={() => setTopic(null)} testId="impromptu-topic-any">
                {t('impromptu.anyTopic')}
              </Chip>
              {IMPROMPTU_TOPIC_GROUPS.map((g) => (
                <Chip key={g} active={topic === g} onClick={() => setTopic(g)} testId={`impromptu-topic-${g}`}>
                  {t(`impromptu.topics.${g}`)}
                </Chip>
              ))}
            </div>
          </div>
          <Button variant="gold" onClick={() => draw.mutate()} disabled={draw.isPending || submit.isPending} data-testid="impromptu-draw">
            {draw.isPending ? <Spinner className="size-4" /> : <Dices aria-hidden />}
            {prompt ? t('impromptu.drawAgain') : t('impromptu.draw')}
          </Button>
          {notFound ? (
            <Alert data-testid="impromptu-none">
              <AlertDescription>{t('impromptu.none')}</AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      {prompt ? (
        <>
          <Card>
            <CardContent className="space-y-3 p-5" data-testid="impromptu-prompt" data-part={prompt.part} data-topic={prompt.topic_group}>
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">{t(`impromptu.parts.${prompt.part}`)}</Badge>
                <Badge variant="outline">{t(`impromptu.topics.${prompt.topic_group}`)}</Badge>
              </div>
              <p className="text-lg font-semibold leading-snug" data-testid="impromptu-text">
                {prompt.text}
              </p>
              {prompt.cue_card.length ? (
                <div className="rounded-md border border-border bg-muted/40 p-3" data-testid="impromptu-cue-card">
                  <p className="text-sm font-medium">{t('youShouldSay')}</p>
                  <ul className="list-disc pl-5 text-sm">
                    {prompt.cue_card.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {prompt.questions.length ? (
                <ol className="list-decimal space-y-1 pl-5 text-sm">
                  {prompt.questions.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ol>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-3 p-5" data-testid="impromptu-hints">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Lightbulb className="size-4 text-accent-foreground" aria-hidden />
                {t('impromptu.hintsTitle')}
              </p>
              {prompt.framework ? (
                <div className="space-y-1">
                  <p className="text-sm font-medium" data-testid="impromptu-framework">
                    {t('impromptu.framework', { name: prompt.framework.name })}
                  </p>
                  <ul className="list-disc pl-5 text-sm text-muted-foreground">
                    {prompt.framework.hints.map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {prompt.useful_phrases.length ? (
                <div className="space-y-1">
                  <p className="text-sm font-medium">{t('impromptu.phrases')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {prompt.useful_phrases.map((p) => (
                      <Badge key={p} variant="outline" className="font-normal">
                        {p}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
              {prompt.connectors.length ? (
                <div className="space-y-1">
                  <p className="text-sm font-medium">{t('impromptu.connectors')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {prompt.connectors.map((c) => (
                      <Badge key={c} variant="secondary" className="font-normal">
                        {c}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
          <RecorderPanel key={prompt.prompt_id} maxSeconds={prompt.answer_seconds} prepSeconds={prompt.prep_seconds} submitLabel={t('submit')} submitting={submit.isPending} onSubmit={(r) => submit.mutate(r)} testId="impromptu-recorder" />
          <WritingErrorNotice error={submit.error} />
          <p className="text-xs text-muted-foreground">{prompt.scale === 'band' ? t('scaleBand') : t('scalePoints', { max: prompt.max_score })}</p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t('impromptu.pickFirst')}</p>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('impromptu.history')}</h2>
        {(history.data?.data.length ?? 0) === 0 ? (
          <p className="text-sm text-muted-foreground">{t('impromptu.historyEmpty')}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border" data-testid="impromptu-history">
            {(history.data?.data ?? []).map((s: Submission) => (
              <li key={s.id}>
                <Link href={`/submissions/${s.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/50">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{s.prompt?.stem ?? t('impromptu.title')}</span>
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
