'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, AudioLines, Play, Volume2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ShadowingScore, VideoDetail } from '@allingo/schemas/api/speech';
import { Badge, Button, buttonVariants, Card, CardContent, cn, Progress, Spinner } from '@allingo/ui';
import { Link } from '@/i18n/navigation';
import { CardSkeleton, EmptyState, ErrorState } from '@/components/states';
import { notifyQuotaExceeded } from '@/lib/quota';
import { getVideo, getVideos, scoreShadowing, sentenceAudioUrl, speechKeys, uploadRecording } from '@/lib/speech-api';
import { useProgram } from '@/features/program/program-context';
import { WritingErrorNotice } from '@/features/writing/writing-ui';
import { PronunciationView } from './pronunciation-view';
import { RecorderPanel } from './recorder-panel';
import type { Recording } from './use-recorder';

/** C6 – `/[program]/shadowing`: bộ câu luyện nói theo (nghe → nói lặp → chấm phát âm) + tiến độ */
export function ShadowingListPage() {
  const t = useTranslations('shadowing');
  const program = useProgram();
  const sets = useQuery({ queryKey: speechKeys.videos(program), queryFn: () => getVideos(program) });
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6" data-testid="shadowing-list">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
      </header>
      {sets.isPending ? (
        <CardSkeleton />
      ) : sets.isError ? (
        <ErrorState error={sets.error} onRetry={() => void sets.refetch()} />
      ) : (sets.data?.data.length ?? 0) === 0 ? (
        <EmptyState title={t('empty.title')} description={t('empty.desc')} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {sets.data.data.map((v) => (
            <Card key={v.id} data-testid="shadowing-set" data-progress={v.progress}>
              <CardContent className="flex h-full flex-col gap-3 p-5">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium">{v.title}</p>
                  {v.level ? <Badge variant="secondary">{v.level}</Badge> : null}
                </div>
                <p className="text-xs text-muted-foreground">{t('sentences', { count: v.sentence_count })}</p>
                <Progress value={Math.round(v.progress * 100)} aria-label={t('progress')} />
                <Link href={`/${program}/shadowing/${v.id}`} className={cn(buttonVariants({ size: 'sm' }), 'mt-auto gap-1.5 self-end')} data-testid="shadowing-open">
                  <AudioLines className="size-4" aria-hidden />
                  {v.progress > 0 ? t('continue') : t('start')}
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

/** C6 – `/[program]/shadowing/[videoId]`: từng câu – nghe mẫu (TTS), ghi âm lặp, chấm từ/âm vị, điểm cao nhất */
export function ShadowingSetPage({ videoId }: { videoId: string }) {
  const t = useTranslations('shadowing');
  const program = useProgram();
  const set = useQuery({ queryKey: speechKeys.video(videoId), queryFn: () => getVideo(videoId) });
  const [index, setIndex] = React.useState(0);
  if (set.isPending) {
    return (
      <div className="flex justify-center py-16">
        <Spinner label={t('loading')} />
      </div>
    );
  }
  if (set.isError) return <ErrorState error={set.error} onRetry={() => void set.refetch()} />;
  const v = set.data;
  const sentence = v.sentences[index];
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6 sm:px-6" data-testid="shadowing-set-page">
      <Link href={`/${program}/shadowing`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        {t('backToList')}
      </Link>
      <header className="space-y-2">
        <h1 className="text-xl font-semibold">{v.title}</h1>
        <Progress value={Math.round(v.progress * 100)} aria-label={t('progress')} />
      </header>
      <ol className="flex flex-wrap gap-2" aria-label={t('sentenceList')}>
        {v.sentences.map((s, i) => (
          <li key={s.id}>
            <button type="button" onClick={() => setIndex(i)} className={cn('tabular rounded-md border px-2.5 py-1 text-sm', i === index ? 'border-primary bg-primary text-primary-foreground' : 'border-border')} aria-current={i === index ? 'step' : undefined} data-testid="shadowing-sentence-tab">
              {i + 1}
              {s.best_score !== null ? <span className="ml-1 text-xs opacity-80">· {Math.round(s.best_score)}</span> : null}
            </button>
          </li>
        ))}
      </ol>
      {sentence ? <SentencePractice key={sentence.id} set={v} sentenceIndex={index} onNext={index + 1 < v.sentences.length ? () => setIndex(index + 1) : null} /> : null}
    </div>
  );
}

function SentencePractice({ set, sentenceIndex, onNext }: { set: VideoDetail; sentenceIndex: number; onNext: (() => void) | null }) {
  const t = useTranslations('shadowing');
  const qc = useQueryClient();
  const s = set.sentences[sentenceIndex]!;
  const [playing, setPlaying] = React.useState(false);
  const [result, setResult] = React.useState<ShadowingScore | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const play = async (rate = 1) => {
    try {
      setPlaying(true);
      const url = await sentenceAudioUrl(s.text, set.voice);
      audioRef.current?.pause();
      const a = new Audio(url);
      a.playbackRate = rate;
      a.onended = () => setPlaying(false);
      audioRef.current = a;
      await a.play();
    } catch {
      setPlaying(false);
    }
  };
  React.useEffect(() => () => audioRef.current?.pause(), []);
  const score = useMutation({
    mutationFn: async (r: Recording) => scoreShadowing(s.id, await uploadRecording(r.blob, r.mime, r.durationMs)),
    onSuccess: (r) => {
      setResult(r);
      void qc.invalidateQueries({ queryKey: speechKeys.video(set.id) });
      void qc.invalidateQueries({ queryKey: ['speech', 'videos'] });
    },
    onError: (err) => notifyQuotaExceeded(err),
  });
  return (
    <Card data-testid="shadowing-sentence" data-index={sentenceIndex}>
      <CardContent className="space-y-4 p-5">
        <div className="space-y-1">
          <p className="text-lg font-medium leading-relaxed" data-testid="shadowing-text">
            {s.text}
          </p>
          {s.translation ? <p className="text-sm text-muted-foreground">{s.translation}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void play(1)} disabled={playing} className="gap-1.5" data-testid="shadowing-listen">
            <Volume2 className="size-4" aria-hidden />
            {t('listen')}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void play(0.75)} disabled={playing} className="gap-1.5" data-testid="shadowing-listen-slow">
            <Play className="size-4" aria-hidden />
            {t('listenSlow')}
          </Button>
        </div>
        <RecorderPanel key={result?.submission_id ?? 'new'} maxSeconds={Math.max(8, Math.ceil(((s.end_ms - s.start_ms) / 1000) * 2.5))} submitLabel={t('score')} submitting={score.isPending} onSubmit={(r) => score.mutate(r)} compact testId="shadowing-recorder" />
        <WritingErrorNotice error={score.error} />
        {result ? (
          <div className="space-y-3 border-t border-border pt-4" data-testid="shadowing-result">
            <p className="text-sm">{t('best', { best: Math.round(result.best_score) })}</p>
            <PronunciationView score={result} testId="shadowing-score" />
            {onNext ? (
              <Button type="button" size="sm" onClick={onNext} data-testid="shadowing-next">
                {t('next')}
              </Button>
            ) : (
              <p className="text-sm font-medium text-success">{t('done')}</p>
            )}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
