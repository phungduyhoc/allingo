'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Clock, Dices, Mic, AudioLines, Play } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { CJK_SPEAKING_FLAG, hskkLevelOfTask, impromptuPartsOf, speakingLanguageOf, speakingTasksOf, type SpeakingTask } from '@allingo/schemas/api/speech';
import { programDef } from '@allingo/schemas/program/registry';
import type { Submission } from '@allingo/schemas/api/writing';
import { hasRuby } from '@allingo/schemas/question/ruby';
import { Badge, Button, buttonVariants, Card, CardContent, cn, Spinner } from '@allingo/ui';
import { Link, useRouter } from '@/i18n/navigation';
import { FuriganaToggle } from '@/components/furigana-toggle';
import { PinyinLine, PinyinToggle } from '@/components/pinyin-toggle';
import { RubyText } from '@/components/ruby-text';
import { htmlLangOf, questionsWithPinyin } from '@/features/toeic-sw/sw-model';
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
  // D8: luyện nói tiếng Nhật (JLPT) còn cần cờ ra mắt tối `ff.grading.speaking_cjk`
  const lang = speakingLanguageOf(program);
  const cjkEnabled = useFlag(CJK_SPEAKING_FLAG);
  const enabled = useFlag('ff.grading.speaking') && (lang === 'en' || cjkEnabled);
  // Hội thoại giọng nói thời gian thực chỉ có kịch bản tiếng Anh (IELTS/TOEIC)
  const voiceEnabled = useFlag('ff.ai.voice_realtime') && lang === 'en';
  const tasks = useQuery({ queryKey: speechKeys.speakingTasks(program), queryFn: () => getSpeakingTasks(program) });
  const history = useQuery({ queryKey: writingKeys.history({ program, kind: 'speaking' }), queryFn: () => getMySubmissions({ program, kind: 'speaking' }) });
  const groups = speakingTasksOf(program).map((d) => ({ type: d.type, items: (tasks.data?.data ?? []).filter((x) => x.task_type === d.type) }));
  // D8 – HSKK (chương trình hsk): ngân hàng luyện theo dạng câu; đề đầy đủ làm ở mục Đề thi (chỉ Exam Mode)
  const hskk = speakingTasksOf(program).some((d) => d.ai_task === 'grade_speaking_hskk');
  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-8 sm:px-6" data-testid="speaking-list">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        {/* D8: kỹ năng chỉ luyện tập (JLPT không thi nói) – nói rõ thang 0–5 không phải điểm thi */}
        {(programDef(program)?.practice_skills ?? []).includes('speaking') ? (
          <p className="text-sm text-muted-foreground" data-testid="speaking-practice-note">
            {t('practiceNote')}
          </p>
        ) : null}
        {hskk ? (
          <p className="text-sm text-muted-foreground" data-testid="speaking-hskk-note">
            {t('hskk.note')}
          </p>
        ) : null}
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
                      {/* D8 – HSKK 回答问题: xem trước câu hỏi (lời dẫn giống nhau trong cùng dạng câu) */}
                      <p lang={htmlLangOf(task.language)} className={cn('line-clamp-3 text-sm', hasRuby(task.stem) && 'leading-loose')}>
                        <RubyText text={hskkLevelOfTask(task.task_type) && task.questions.length ? task.questions.join(' ') : task.stem} />
                      </p>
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
  // D8: đề tiếng Nhật – chú âm {漢字|かな} hiển thị furigana (bật/tắt), `lang` đúng ngôn ngữ cho phông chữ/trình đọc màn hình
  // (tiếng Trung giản thể – HSKK: zh-CN)
  const lang = htmlLangOf(prompt.language ?? speakingLanguageOf(prompt.program));
  const texts = [prompt.stem, prompt.reading_text, prompt.situation, prompt.listener, ...prompt.cue_points];
  const furigana = lang === 'ja' && texts.some((x) => hasRuby(x));
  const rubyLeading = furigana ? 'leading-[2.2]' : 'leading-relaxed';
  const practice = (programDef(prompt.program)?.practice_skills ?? []).includes('speaking');
  // D8 – HSKK luyện lẻ: audio câu nghe nghe lại được, câu hỏi 回答问题 có pinyin (bật/tắt), thang 0–4 / 0–10 ước tính
  const hskk = !!hskkLevelOfTask(prompt.task_type);
  const pinyinQuestions = prompt.questions_pinyin?.length ? questionsWithPinyin(prompt.questions, prompt.questions_pinyin) : null;
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6 sm:px-6" data-testid="speaking-task-page" data-task-type={prompt.task_type}>
      <Link href={`/${program}/speaking`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        {t('backToList')}
      </Link>
      <Card>
        <CardContent className="space-y-4 p-5" data-testid="speaking-prompt" data-lang={lang}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h1 className="text-lg font-semibold">{label(prompt.task_type)}</h1>
            {furigana ? <FuriganaToggle testId="speaking-ruby-toggle" /> : null}
          </div>
          <p lang={lang} className={cn('whitespace-pre-line text-sm', rubyLeading)} data-testid="speaking-stem">
            <RubyText text={prompt.stem} />
          </p>
          {prompt.audio && hskk ? (
            <PracticeListen url={prompt.audio.url} />
          ) : prompt.audio ? (
            // D8 – nghe rồi kể lại: chỉ phát audio đoạn nghe (văn bản không trả trước khi nộp)
            <div className="space-y-1.5 rounded-md border border-border bg-muted/40 p-3" data-testid="speaking-listen">
              <p className="text-sm font-medium">{t('listenTitle')}</p>
              <audio controls preload="none" src={prompt.audio.url} className="w-full" data-testid="speaking-listen-audio">
                <track kind="captions" />
              </audio>
              <p className="text-xs text-muted-foreground">{t('listenHint')}</p>
            </div>
          ) : null}
          {prompt.situation ? (
            <div className="space-y-1 rounded-md border border-border bg-muted/40 p-3" data-testid="speaking-situation">
              <p className="text-sm font-medium">{t('situation')}</p>
              <p lang={lang} className={cn('text-sm', rubyLeading)}>
                <RubyText text={prompt.situation} />
              </p>
              {prompt.listener ? (
                <p className={cn('text-sm', rubyLeading)} data-testid="speaking-listener">
                  <span className="font-medium">{t('listener')}: </span>
                  <span lang={lang}>
                    <RubyText text={prompt.listener} />
                  </span>
                </p>
              ) : null}
            </div>
          ) : null}
          {prompt.cue_points.length ? (
            <div className="rounded-md border border-border bg-muted/40 p-3" data-testid="speaking-cue-card">
              <p className="text-sm font-medium">{t(practice ? 'pointsToCover' : 'youShouldSay')}</p>
              <ul lang={lang} className={cn('list-disc pl-5 text-sm', furigana && rubyLeading)}>
                {prompt.cue_points.map((c) => (
                  <li key={c}>
                    <RubyText text={c} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {pinyinQuestions ? (
            <div className="space-y-2 rounded-md border border-border bg-muted/40 p-3">
              <div className="flex justify-end">
                <PinyinToggle testId="speaking-pinyin-toggle" />
              </div>
              <ul className="space-y-2" data-testid="speaking-questions">
                {pinyinQuestions.map((q) => (
                  <li key={q.text}>
                    <span lang={lang} className="block text-lg font-medium">
                      {q.text}
                    </span>
                    <PinyinLine text={q.pinyin} testId="speaking-question-pinyin" />
                  </li>
                ))}
              </ul>
            </div>
          ) : prompt.questions.length ? (
            <ol className="list-decimal space-y-1 pl-5 text-sm" data-testid="speaking-questions">
              {prompt.questions.map((q) => (
                <li key={q} lang={hskk ? lang : undefined}>
                  {q}
                </li>
              ))}
            </ol>
          ) : null}
          {prompt.reading_text ? (
            <p lang={lang} className={cn('rounded-md border border-border bg-muted/40 p-3 text-base', furigana ? 'leading-[2.4]' : 'leading-relaxed')} data-testid="speaking-reading-text">
              <RubyText text={prompt.reading_text} />
            </p>
          ) : null}
          {prompt.info_text ? <pre className="whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-3 font-sans text-sm">{prompt.info_text}</pre> : null}
          {/* eslint-disable-next-line @next/next/no-img-element -- ảnh đề qua URL ký hết hạn (không tối ưu bằng next/image) */}
          {prompt.image ? <img src={prompt.image.url} alt={t('imageAlt')} className="w-full rounded-md border border-border bg-white" /> : null}
          <p className="text-xs text-muted-foreground">
            {prompt.scale === 'band' ? t('scaleBand') : practice ? t('scalePractice', { max: prompt.max_score }) : hskk ? t('hskk.scale', { max: prompt.max_score }) : t('scalePoints', { max: prompt.max_score })}
          </p>
        </CardContent>
      </Card>
      <RecorderPanel maxSeconds={prompt.response_seconds} prepSeconds={prompt.prep_seconds} submitLabel={t('submit')} submitting={submit.isPending} onSubmit={(r) => submit.mutate(r)} testId="speaking-recorder" />
      <WritingErrorNotice error={submit.error} />
      <p className="text-xs text-muted-foreground">{t('estimateNote')}</p>
    </div>
  );
}

/**
 * D8 – HSKK luyện lẻ (nghe nhắc lại / nghe trả lời): audio câu nghe (URL ký) – nút Phát / Nghe lại (luyện tập được nghe nhiều lần;
 * phòng thi chỉ phát một lần). Chữ câu nghe chỉ hiện ở trang kết quả sau khi nộp (server không gửi trước).
 */
function PracticeListen({ url }: { url: string }) {
  const t = useTranslations('speaking');
  const audio = React.useRef<HTMLAudioElement>(null);
  const [plays, setPlays] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const play = () => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = 0;
    a.play()
      .then(() => {
        setPlays((n) => n + 1);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  };
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/40 p-3" data-testid="speaking-listen" data-plays={plays} data-playing={playing}>
      <p className="text-sm font-medium">{t('hskk.listenTitle')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" variant="navy" className="gap-1.5" onClick={play} data-testid="speaking-listen-play">
          <Play className="size-4" aria-hidden />
          {plays ? t('hskk.replay') : t('hskk.play')}
        </Button>
        <span className="text-xs text-muted-foreground" role="status" aria-live="polite" data-testid="speaking-listen-status">
          {playing ? t('hskk.playing') : plays ? t('hskk.plays', { count: plays }) : ''}
        </span>
      </div>
      <audio ref={audio} src={url} preload="auto" className="hidden" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} data-testid="speaking-listen-audio">
        <track kind="captions" />
      </audio>
      <p className="text-xs text-muted-foreground">{t('hskk.listenHint')}</p>
      {failed ? (
        <p className="text-xs text-destructive" role="alert">
          {t('hskk.audioError')}
        </p>
      ) : null}
    </div>
  );
}
