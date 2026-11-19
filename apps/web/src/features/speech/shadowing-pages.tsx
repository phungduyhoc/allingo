'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, AudioLines, Languages, Play, Plus, Video, Volume2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ApiError } from '@allingo/api-client';
import type { ShadowingScore, VideoDetail } from '@allingo/schemas/api/speech';
import { hasRuby } from '@allingo/schemas/question/ruby';
import { Badge, Button, buttonVariants, Card, CardContent, cn, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Progress, Spinner, Textarea } from '@allingo/ui';
import { Link, useRouter } from '@/i18n/navigation';
import { FuriganaToggle } from '@/components/furigana-toggle';
import { RubyText } from '@/components/ruby-text';
import { CardSkeleton, EmptyState, ErrorState } from '@/components/states';
import { notifyQuotaExceeded } from '@/lib/quota';
import { createVideo, getVideo, getVideos, scoreShadowing, sentenceAudioUrl, speechKeys, translateVideo, uploadRecording } from '@/lib/speech-api';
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
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        <AddYoutubeVideo />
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
                  {v.mine ? <Badge variant="outline" data-testid="shadowing-mine">{t('youtube.mine')}</Badge> : v.level ? <Badge variant="secondary">{v.level}</Badge> : null}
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
        {v.source === 'youtube' && !v.has_translation ? <TranslateButton videoId={v.id} onDone={() => void set.refetch()} /> : null}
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
  const program = useProgram();
  const s = set.sentences[sentenceIndex]!;
  // D8: tiếng Nhật – `reading` là câu có chú âm {漢字|かな} (furigana); tiếng Trung – pinyin cả câu (dòng riêng)
  const lang = set.language || undefined;
  const furigana = lang === 'ja' && hasRuby(s.reading);
  const pinyin = lang === 'zh' && s.reading ? s.reading : null;
  const [playing, setPlaying] = React.useState(false);
  const [result, setResult] = React.useState<ShadowingScore | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const play = async (rate = 1) => {
    try {
      setPlaying(true);
      // TTS đọc câu thường (không chú âm); giọng của bộ câu, thiếu → giọng mặc định theo locale chương trình
      const url = await sentenceAudioUrl(s.text, set.voice, program);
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
          <div className="flex items-start justify-between gap-2">
            <p lang={lang} className={cn('text-lg font-medium', furigana ? 'leading-[2.4]' : 'leading-relaxed')} data-testid="shadowing-text">
              {furigana ? <RubyText text={s.reading} /> : s.text}
            </p>
            {furigana ? <FuriganaToggle testId="shadowing-ruby-toggle" /> : null}
          </div>
          {pinyin ? (
            <p lang="zh-Latn" className="text-sm text-muted-foreground" data-testid="shadowing-pinyin">
              {pinyin}
            </p>
          ) : null}
          {s.translation ? <p className="text-sm text-muted-foreground">{s.translation}</p> : null}
        </div>
        {set.source === 'youtube' && set.youtube_id ? (
          <YoutubeSegment youtubeId={set.youtube_id} startMs={s.start_ms} endMs={s.end_ms} />
        ) : (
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
        )}
        <RecorderPanel key={result?.submission_id ?? 'new'} maxSeconds={Math.max(8, Math.ceil(((s.end_ms - s.start_ms) / 1000) * 2.5))} submitLabel={t('score')} submitting={score.isPending} onSubmit={(r) => score.mutate(r)} compact testId="shadowing-recorder" />
        <WritingErrorNotice error={score.error} />
        {result ? (
          <div className="space-y-3 border-t border-border pt-4" data-testid="shadowing-result">
            <p className="text-sm">{t('best', { best: Math.round(result.best_score) })}</p>
            <PronunciationView score={result} testId="shadowing-score" language={lang} />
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

// ------------------------------------------------------------------ Đợt 1: video YouTube + phụ đề dán
/** Phát đúng đoạn của câu trong trình phát YouTube nhúng (youtube-nocookie, start/end) – ADR-0016 chỉ nhúng, không tải video */
function YoutubeSegment({ youtubeId, startMs, endMs }: { youtubeId: string; startMs: number; endMs: number }) {
  const t = useTranslations('shadowing');
  const [nonce, setNonce] = React.useState(0);
  const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(youtubeId)}?start=${Math.floor(startMs / 1000)}&end=${Math.ceil(endMs / 1000)}&autoplay=${nonce > 0 ? 1 : 0}&rel=0&modestbranding=1&playsinline=1`;
  return (
    <div className="space-y-2">
      <div className="aspect-video overflow-hidden rounded-md border border-border bg-black">
        <iframe key={nonce} src={src} title={t('youtube.playerTitle')} className="size-full" allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" data-testid="shadowing-youtube" />
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => setNonce((n) => n + 1)} className="gap-1.5" data-testid="shadowing-play-segment">
        <Play className="size-4" aria-hidden />
        {t('youtube.playSegment')}
      </Button>
    </div>
  );
}

/** Dịch phụ đề sang ngôn ngữ giải thích (job – bản dịch dùng chung); theo dõi đến khi xong */
function TranslateButton({ videoId, onDone }: { videoId: string; onDone: () => void }) {
  const t = useTranslations('shadowing');
  const [waiting, setWaiting] = React.useState(false);
  const translate = useMutation({
    mutationFn: () => translateVideo(videoId),
    onSuccess: (r) => {
      if (r.status === 'done') onDone();
      else setWaiting(true);
    },
    onError: (err) => {
      notifyQuotaExceeded(err);
      if (!(err instanceof ApiError && err.status === 429)) toast.error(t('youtube.translateFailed'));
    },
  });
  React.useEffect(() => {
    if (!waiting) return;
    const id = window.setInterval(onDone, 1500);
    return () => window.clearInterval(id);
  }, [waiting, onDone]);
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => translate.mutate()} disabled={translate.isPending || waiting} className="gap-1.5" data-testid="shadowing-translate">
      {translate.isPending || waiting ? <Spinner className="size-4" /> : <Languages className="size-4" aria-hidden />}
      {waiting ? t('youtube.translating') : t('youtube.translate')}
    </Button>
  );
}

/** Dán link YouTube (≤ 10 phút) + phụ đề WebVTT/SRT có mốc → bộ câu của tôi (chỉ mình thấy tới khi biên tập duyệt) */
function AddYoutubeVideo() {
  const t = useTranslations('shadowing');
  const program = useProgram();
  const router = useRouter();
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [url, setUrl] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [subs, setSubs] = React.useState('');
  const create = useMutation({
    mutationFn: () => createVideo({ program: program, youtube_url: url.trim(), subtitles: subs, ...(title.trim() ? { title: title.trim() } : {}) }),
    onSuccess: (v) => {
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ['speech', 'videos'] });
      router.push(`/${program}/shadowing/${v.id}`);
    },
  });
  const reason = create.error instanceof ApiError ? ((create.error.details as { reason?: string } | undefined)?.reason ?? null) : null;
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} className="gap-1.5" data-testid="shadowing-add-youtube">
        <Plus className="size-4" aria-hidden />
        {t('youtube.add')}
      </Button>
      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) create.reset(); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
            data-testid="youtube-form"
          >
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Video className="size-5" aria-hidden />
                {t('youtube.title')}
              </DialogTitle>
              <DialogDescription>{t('youtube.desc')}</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="yt-url">{t('youtube.url')}</Label>
              <Input id="yt-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t('youtube.urlPlaceholder')} required data-testid="youtube-url" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="yt-title">{t('youtube.videoTitle')}</Label>
              <Input id="yt-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} data-testid="youtube-title" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="yt-subs">{t('youtube.subtitles')}</Label>
              <Textarea id="yt-subs" value={subs} onChange={(e) => setSubs(e.target.value)} rows={8} placeholder={t('youtube.subtitlesPlaceholder')} required data-testid="youtube-subtitles" />
              <p className="text-xs text-muted-foreground">{t('youtube.subtitlesHint')}</p>
            </div>
            {create.error ? (
              <p className="text-sm text-destructive" role="alert" data-testid="youtube-error">
                {reason && t.has(`youtube.errors.${reason}` as never) ? t(`youtube.errors.${reason}` as never) : t('youtube.errors.generic')}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {t('youtube.cancel')}
              </Button>
              <Button type="submit" variant="navy" disabled={create.isPending || !url.trim() || subs.trim().length < 10} data-testid="youtube-submit">
                {create.isPending ? <Spinner className="size-4" /> : null}
                {t('youtube.create')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
