'use client';

import * as React from 'react';
import { Mic, Send, Timer } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { countEssayWords } from '@allingo/schemas/api/writing';
import type { ToeicSwFormat } from '@allingo/schemas/api/toeic-sw';
import { Badge, Button, Card, CardContent, cn, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label, Textarea } from '@allingo/ui';
import { useRouter } from '@/i18n/navigation';
import { useSubmitAttempt } from '@/lib/queries';
import { fetchTts } from '@/lib/learning-api';
import { uploadRecording } from '@/lib/speech-api';
import { ensureVoiceConsent } from '@/lib/voice-consent';
import { saveSwAnswers, startSwStep } from '@/lib/toeic-sw-api';
import type { Attempt, QuestionPublic } from '@/lib/types';
import { formatClock } from '@/features/attempt/clock';
import { useSectionLabel } from '@/features/attempt/section-label';
import { useRecorder } from '@/features/speech/use-recorder';
import { PinyinLine, PinyinToggle } from '@/components/pinyin-toggle';
import { HskkListen } from './hskk-listen';
import { hskkLevelOfQuestions, listenAssetOf, questionsWithPinyin, speakingPhaseAt, speakingStepTimeline } from './sw-model';

type Step = ToeicSwFormat['steps'][number];
type Content = Record<string, unknown> & { stem?: string; image_asset_id?: string; reading_text?: string; info_text?: string; questions?: string[]; questions_pinyin?: string[]; keywords?: string[]; request_text?: string; bullets?: string[]; cue_points?: string[] };
type SwKind = ToeicSwFormat['kind'];

/** Giờ server ước tính (`offset` = server − máy học viên) – tick 250 ms */
function useServerNow(serverTimeIso: string): { now: number; offset: number } {
  const [offset] = React.useState(() => Date.parse(serverTimeIso) - Date.now());
  const [now, setNow] = React.useState(() => Date.now() + offset);
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() + offset), 250);
    return () => window.clearInterval(id);
  }, [offset]);
  return { now, offset };
}

/** ms (đồng hồ máy) còn tới mốc giờ server `serverMs` */
const msUntil = (serverMs: number, offset: number) => Math.max(0, serverMs - offset - Date.now());

const stepTotalMs = (s: Step) => (s.read_sec + (s.listen_sec ?? 0) + s.prep_sec + s.response_sec) * 1000;

/**
 * C7 – làm đề TOEIC Speaking/Writing đầy đủ ở Exam Mode như phòng thi (`Attempt.sw_format`): mỗi bước có đồng hồ riêng theo giờ
 * server, chỉ đi tiếp. Speaking: đọc thông tin (Q8) → chuẩn bị → TỰ ghi âm đúng thời gian nói → tải lên → câu kế tiếp (không nghe
 * lại/ghi lại). Writing: viết trong thời gian của bước (Q1–5 chung 8 phút), tự lưu; hết giờ tự chuyển. Bước cuối xong → nộp →
 * trang kết quả (chấm từng câu bất đồng bộ).
 * D8 – đề HSKK (`kind = hskk`): mỗi câu một bước NGHE audio của câu (phát một lần) → chuẩn bị → nói; chữ tiếng Trung `lang="zh-CN"`,
 * câu hỏi 回答问题 có pinyin (bật/tắt), tranh 看图说话 như TOEIC Q3–4.
 */
export function SwExamRunner({ attempt }: { attempt: Attempt }) {
  const t = useTranslations('toeicSw');
  const fmt = attempt.sw_format!;
  // Đợt 2: phần Writing → Speaking của đề IELTS 4 kỹ năng (mỗi bước một kỹ năng)
  const ielts = fmt.kind === 'ielts_ws';
  const hskk = fmt.kind === 'hskk';
  const hskkLevel = React.useMemo(() => (hskk ? hskkLevelOfQuestions(attempt.questions) : null), [hskk, attempt.questions]);
  const router = useRouter();
  const submit = useSubmitAttempt(attempt.id);
  const { now, offset } = useServerNow(attempt.server_time);
  const [index, setIndex] = React.useState(fmt.current_step);
  const [starts, setStarts] = React.useState<Record<string, number>>(() => Object.fromEntries(fmt.steps.filter((s) => s.started_at).map((s) => [s.key, Date.parse(s.started_at!)])));
  const [finished, setFinished] = React.useState(false);
  const busy = React.useRef(false);
  const questions = React.useMemo(() => new Map(attempt.questions.map((q) => [q.question_id, q])), [attempt.questions]);
  const initialText = React.useMemo(() => new Map(attempt.draft_answers.map((a) => [a.question_id, a.answer.type === 'essay' ? a.answer.text : ''])), [attempt.draft_answers]);
  const step = fmt.steps[index]!;
  const stepSkill = step.skill ?? fmt.skill;
  // Đợt 1 (S180): bước Speaking ghi âm tự động theo giờ – hỏi đồng ý xử lý giọng nói ngay khi tới phần nói (không chờ lần tải đầu)
  React.useEffect(() => {
    if (stepSkill === 'speaking') void ensureVoiceConsent();
  }, [stepSkill]);
  const startMs = starts[step.key] ?? now;
  const endMs = startMs + stepTotalMs(step);

  const advance = React.useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const next = fmt.steps[index + 1];
      if (!next) {
        setFinished(true);
        await submit.mutateAsync();
        router.replace(`/attempts/${attempt.id}/result`);
        return;
      }
      await startSwStep(attempt.id, next.key).catch(() => undefined);
      setStarts((s) => ({ ...s, [next.key]: s[next.key] ?? Date.now() + offset }));
      setIndex(index + 1);
    } catch {
      setFinished(false);
      toast.error(t('submitFailed'));
    } finally {
      busy.current = false;
    }
  }, [attempt.id, fmt.steps, index, offset, router, submit, t]);

  const numbers = ielts
    ? stepSkill === 'writing'
      ? t('ielts.writingSteps')
      : t('ielts.part', { n: step.numbers[0]! })
    : step.numbers.length > 1
      ? t('questionRange', { from: step.numbers[0]!, to: step.numbers.at(-1)! })
      : t('question', { n: step.numbers[0]! });
  return (
    <div className="min-h-dvh bg-background" data-testid="sw-exam" data-skill={stepSkill} data-kind={fmt.kind}>
      <header className="flex h-14 items-center justify-between gap-3 bg-navy px-4 text-navy-foreground">
        <span className="font-semibold">{ielts ? t(`ielts.title.${stepSkill}`) : hskk ? t('hskk.title', { level: t(`hskk.levels.${hskkLevel ?? 'hskk_beginner'}`) }) : t(`title.${fmt.skill}`)}</span>
        <span className="tabular text-sm" data-testid="sw-progress">
          {t('progress', { current: index + 1, total: fmt.steps.length })}
        </span>
      </header>
      <main className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg font-semibold" data-testid="sw-step-title">
            {numbers}
          </h1>
          <Badge variant="secondary">{t('noReturn')}</Badge>
        </div>
        {finished ? (
          <p className="py-10 text-center text-muted-foreground" data-testid="sw-submitting">
            {t('submitting')}
          </p>
        ) : stepSkill === 'speaking' ? (
          <SpeakingStep key={step.key} kind={fmt.kind} attemptId={attempt.id} step={step} question={questions.get(step.question_ids[0]!)} startMs={startMs} nowMs={now} offset={offset} onDone={advance} canStopEarly={ielts} />
        ) : (
          <WritingStep key={step.key} attemptId={attempt.id} step={step} questions={step.question_ids.map((id) => questions.get(id)).filter((q): q is QuestionPublic => !!q)} initial={initialText} endMs={endMs} nowMs={now} offset={offset} last={index === fmt.steps.length - 1} onDone={advance} ielts={ielts} />
        )}
      </main>
    </div>
  );
}

function imageUrlOf(q: QuestionPublic | undefined, content: Content): string | null {
  return content.image_asset_id ? (q?.media.find((m) => m.id === content.image_asset_id)?.url ?? null) : null;
}

/** `lang` (D8 – HSKK: zh-CN) đặt trên chữ của đề (lời dẫn, câu hỏi) cho phông chữ/trình đọc màn hình */
function PromptView({ q, content, compact = false, lang }: { q: QuestionPublic | undefined; content: Content; compact?: boolean; lang?: string }) {
  const t = useTranslations('toeicSw');
  const image = imageUrlOf(q, content);
  // D8 – HSKK 回答问题: câu hỏi kèm pinyin (bật/tắt)
  const withPinyin = content.questions_pinyin?.length ? questionsWithPinyin(content.questions, content.questions_pinyin) : null;
  return (
    <div className="space-y-3">
      {content.stem && !compact ? (
        <p lang={lang} className="whitespace-pre-line text-sm text-muted-foreground" data-testid="sw-stem">
          {content.stem}
        </p>
      ) : null}
      {content.reading_text ? (
        <p className="rounded-md border border-border bg-muted/40 p-4 text-base leading-relaxed" data-testid="sw-reading-text">
          {content.reading_text}
        </p>
      ) : null}
      {/* eslint-disable-next-line @next/next/no-img-element -- ảnh đề qua URL ký hết hạn (không tối ưu bằng next/image) */}
      {image ? <img src={image} alt={t('imageAlt')} className="w-full max-w-lg rounded-md border border-border bg-white" data-testid="sw-image" /> : null}
      {content.info_text ? (
        <pre className="whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-4 font-sans text-sm" data-testid="sw-info">
          {content.info_text}
        </pre>
      ) : null}
      {content.request_text ? (
        <pre className="whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-4 font-sans text-sm" data-testid="sw-request">
          {content.request_text}
        </pre>
      ) : null}
      {content.bullets?.length ? (
        <ul className="list-disc pl-5 text-sm">
          {content.bullets.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      ) : null}
      {content.keywords?.length ? (
        <p className="flex flex-wrap items-center gap-2 text-sm" data-testid="sw-keywords">
          <span className="text-muted-foreground">{t('keywords')}</span>
          {content.keywords.map((k) => (
            <Badge key={k} variant="outline" className="text-sm">
              {k}
            </Badge>
          ))}
        </p>
      ) : null}
      {content.cue_points?.length ? (
        <div className="rounded-md border border-border bg-muted/40 p-4" data-testid="sw-cue-card">
          <p className="text-sm text-muted-foreground">{t('ielts.cuePoints')}</p>
          <ul className="mt-1 list-disc pl-5 text-base">
            {content.cue_points.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {withPinyin ? (
        <div className="space-y-2 rounded-md border border-border bg-muted/40 p-4">
          <div className="flex justify-end">
            <PinyinToggle testId="sw-pinyin-toggle" />
          </div>
          <ul className="space-y-2" data-testid="sw-questions">
            {withPinyin.map((x) => (
              <li key={x.text}>
                <span lang={lang} className="block text-lg font-medium">
                  {x.text}
                </span>
                <PinyinLine text={x.pinyin} testId="sw-question-pinyin" />
              </li>
            ))}
          </ul>
        </div>
      ) : content.questions?.length ? (
        <ul className="space-y-1 text-base font-medium" data-testid="sw-questions">
          {content.questions.map((x) => (
            <li key={x} lang={lang}>
              {x}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ Speaking
/**
 * Đợt 1 (S191): đọc câu hỏi bằng TTS (GET /tts – cache server) khi tới pha nghe; dừng khi hết pha để không lọt vào ghi âm.
 * Trình duyệt chặn tự phát → câu hỏi vẫn hiển thị chữ (như trước).
 */
function useQuestionAudio(text: string, fromMs: number, toMs: number, offset: number) {
  React.useEffect(() => {
    if (!text.trim()) return;
    let audio: HTMLAudioElement | null = null;
    let cancelled = false;
    const startTimer = window.setTimeout(() => {
      void fetchTts(text)
        .then((r) => {
          if (cancelled || !r.url) return;
          audio = new Audio(r.url);
          return audio.play();
        })
        .catch(() => undefined);
    }, Math.max(0, msUntil(fromMs, offset)));
    const stopTimer = window.setTimeout(() => audio?.pause(), Math.max(0, msUntil(toMs, offset)));
    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      window.clearTimeout(stopTimer);
      audio?.pause();
    };
  }, [text, fromMs, toMs, offset]);
}

function SpeakingStep({ kind, attemptId, step, question, startMs, nowMs, offset, onDone, canStopEarly = false }: { kind: SwKind; attemptId: string; step: Step; question: QuestionPublic | undefined; startMs: number; nowMs: number; offset: number; onDone: () => void; canStopEarly?: boolean }) {
  const t = useTranslations('toeicSw');
  const ts = useTranslations('speechCommon');
  const sectionLabel = useSectionLabel();
  const content = (question?.content ?? {}) as Content;
  const hskk = kind === 'hskk';
  const rec = useRecorder({ maxMs: step.response_sec * 1000 + 500 });
  const { start, stop } = rec;
  // Đợt 1 (S191): đọc thông tin → NGHE câu hỏi (TTS, Q5–10) → chuẩn bị → nói. D8 – HSKK: NGHE audio của câu (một lần)
  const { listenAt, prepAt, recordAt, recordEnd } = speakingStepTimeline(step, startMs);
  const done = React.useRef(false);
  const { phase, left } = speakingPhaseAt({ listenAt, prepAt, recordAt, recordEnd }, nowMs);
  // TTS đọc lời dẫn tiếng Anh chỉ cho TOEIC; HSKK phát audio của chính câu (HskkListen)
  useQuestionAudio(!hskk && step.listen_sec ? (content.stem ?? '') : '', listenAt, prepAt, offset);
  const assetId = hskk ? listenAssetOf(content) : null;

  // onDone của runner đổi danh tính mỗi tick đồng hồ – giữ bản mới nhất qua ref để lịch ghi âm KHÔNG bị lên lại (ghi âm một lần)
  const onDoneRef = React.useRef(onDone);
  React.useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);
  const begun = React.useRef(false);

  // Ranh giới pha theo giờ server: tự bắt đầu/dừng ghi âm (tải lại trang giữa chừng → ghi phần thời gian còn lại)
  React.useEffect(() => {
    const t1 = window.setTimeout(() => {
      if (begun.current) return;
      begun.current = true;
      void start();
    }, msUntil(recordAt, offset));
    const t2 = window.setTimeout(() => stop(), msUntil(recordEnd, offset));
    // Không có ghi âm (micro bị chặn / lỗi) → vẫn sang câu sau khi hết giờ
    const t3 = window.setTimeout(() => {
      if (done.current) return;
      done.current = true;
      onDoneRef.current();
    }, msUntil(recordEnd, offset) + 4000);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [recordAt, recordEnd, offset, start, stop]);

  React.useEffect(() => {
    const r = rec.recording;
    if (!r || done.current) return;
    done.current = true;
    void (async () => {
      try {
        const id = await uploadRecording(r.blob, r.mime, r.durationMs);
        await saveSwAnswers(attemptId, [{ question_id: step.question_ids[0]!, answer: { type: 'speaking', recording_id: id }, time_spent_ms: Math.round(r.durationMs) }]);
      } catch {
        toast.error(t('saveFailed'));
      } finally {
        onDoneRef.current();
      }
    })();
  }, [rec.recording, attemptId, step.question_ids, t]);

  return (
    <Card data-testid="sw-step" data-step={step.key} data-phase={phase} data-section={step.section_code}>
      <CardContent className="space-y-4 p-5">
        {hskk ? (
          // D8 – HSKK: tên phần thi + hướng dẫn ngắn bằng ngôn ngữ giao diện (lời dẫn tiếng Trung ở dưới)
          <div className="space-y-1" data-testid="sw-part">
            <p className="font-semibold">{sectionLabel(step.section_code)}</p>
            {t.has(`hskk.hint.${step.section_code}`) ? <p className="text-sm text-muted-foreground">{t(`hskk.hint.${step.section_code}` as never)}</p> : null}
          </div>
        ) : null}
        <PromptView q={question} content={content} lang={hskk ? 'zh-CN' : undefined} />
        {hskk && step.listen_sec > 0 ? <HskkListen attemptId={attemptId} stepKey={step.key} assetId={assetId} fallbackUrl={(assetId ? question?.media.find((m) => m.id === assetId) : question?.media.find((m) => m.kind === 'audio'))?.url ?? null} listenAt={listenAt} listenEnd={prepAt} offset={offset} /> : null}
        <div className={cn('flex items-center justify-between gap-3 rounded-md border p-3', phase === 'record' ? 'border-destructive/50 bg-destructive/5' : 'border-border bg-muted/30')}>
          <span className="inline-flex items-center gap-2 text-sm font-medium">
            {phase === 'record' ? <span className="size-2.5 animate-pulse rounded-full bg-destructive" aria-hidden /> : phase === 'save' ? <Mic className="size-4" aria-hidden /> : <Timer className="size-4" aria-hidden />}
            {hskk && phase === 'listen' ? t('hskk.phaseListen') : t(`phase.${phase}`)}
          </span>
          {phase !== 'save' ? (
            <span className="tabular text-lg font-semibold" role="timer" data-testid="sw-phase-timer">
              {formatClock(left)}
            </span>
          ) : null}
        </div>
        {rec.error ? <p className="text-sm text-destructive" data-testid="sw-mic-error">{ts(`errors.${rec.error}`)}</p> : null}
        {/* Đợt 2 – IELTS: nói xong trước thời gian tối đa → dừng ghi âm, tải lên và sang phần kế */}
        {canStopEarly && phase === 'record' ? (
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={() => stop()} data-testid="sw-stop-early">
              {t('ielts.stopEarly')}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------------ Writing
function WritingStep({ attemptId, step, questions, initial, endMs, nowMs, offset, last, onDone, ielts = false }: { attemptId: string; step: Step; questions: QuestionPublic[]; initial: ReadonlyMap<string, string>; endMs: number; nowMs: number; offset: number; last: boolean; onDone: () => void; ielts?: boolean }) {
  const t = useTranslations('toeicSw');
  const [texts, setTexts] = React.useState<Record<string, string>>(() => Object.fromEntries(step.question_ids.map((id) => [id, initial.get(id) ?? ''])));
  const [confirm, setConfirm] = React.useState(false);
  const textsRef = React.useRef(texts);
  const dirty = React.useRef(new Set<string>());
  const done = React.useRef(false);

  const flush = React.useCallback(async () => {
    const ids = [...dirty.current];
    dirty.current.clear();
    await saveSwAnswers(attemptId, ids.map((id) => ({ question_id: id, answer: { type: 'essay', text: textsRef.current[id] ?? '' } }))).catch(() => {
      for (const id of ids) dirty.current.add(id);
    });
  }, [attemptId]);

  // onDone của runner đổi danh tính mỗi tick đồng hồ – giữ qua ref để hẹn giờ hết bước không bị lên lại mỗi 250 ms
  const onDoneRef = React.useRef(onDone);
  React.useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);
  const finish = React.useCallback(async () => {
    if (done.current) return;
    done.current = true;
    await flush();
    onDoneRef.current();
  }, [flush]);

  React.useEffect(() => {
    textsRef.current = texts;
    const id = window.setTimeout(() => void flush(), 2500);
    return () => window.clearTimeout(id);
  }, [texts, flush]);

  // Hết giờ bước → lưu lần cuối và tự chuyển (giờ server)
  React.useEffect(() => {
    const id = window.setTimeout(() => void finish(), msUntil(endMs, offset));
    return () => window.clearTimeout(id);
  }, [endMs, offset, finish]);

  const left = Math.max(0, endMs - nowMs);
  return (
    <div className="space-y-4" data-testid="sw-step" data-step={step.key} data-phase="write">
      <div className={cn('sticky top-0 z-10 flex items-center justify-between rounded-md border bg-background p-3', left < 60_000 ? 'border-destructive/50' : 'border-border')}>
        <span className="inline-flex items-center gap-2 text-sm font-medium">
          <Timer className="size-4" aria-hidden />
          {t('timeLeft')}
        </span>
        <span className="tabular text-lg font-semibold" role="timer" data-testid="sw-phase-timer">
          {formatClock(left)}
        </span>
      </div>
      {ielts ? (
        <p className="text-sm text-muted-foreground" data-testid="sw-writing-hint">
          {t('ielts.writingHint')}
        </p>
      ) : null}
      {questions.map((q) => {
        const content = q.content as Content & { question_number?: number; word_limit?: { min: number; max?: number } };
        // IELTS: số Task theo kế hoạch bước (1, 2); TOEIC: số câu trong đề
        const n = ielts ? (step.numbers[step.question_ids.indexOf(q.question_id)] ?? 1) : (content.question_number ?? q.order_no);
        const words = countEssayWords(texts[q.question_id] ?? '');
        return (
          <Card key={q.question_id} data-testid={`sw-q-${n}`}>
            <CardContent className="space-y-3 p-5">
              <p className="font-semibold">{ielts ? t('ielts.task', { n }) : t('question', { n })}</p>
              <PromptView q={q} content={content} compact={!ielts && questions.length > 1 && n > (step.numbers[0] ?? 0)} />
              <Label htmlFor={`sw-essay-${n}`} className="sr-only">
                {t('answerLabel', { n })}
              </Label>
              <Textarea
                id={`sw-essay-${n}`}
                value={texts[q.question_id] ?? ''}
                onChange={(e) => {
                  const v = e.target.value;
                  dirty.current.add(q.question_id);
                  setTexts((s) => ({ ...s, [q.question_id]: v }));
                }}
                rows={content.word_limit?.min && content.word_limit.min >= 50 ? 12 : 3}
                spellCheck={false}
                data-testid={`sw-essay-${n}`}
              />
              <p className="tabular text-xs text-muted-foreground" data-testid={`sw-words-${n}`} data-words={words}>
                {t('words', { count: words })}
                {ielts && content.word_limit?.min ? ` · ${t('ielts.minWords', { min: content.word_limit.min })}` : ''}
              </p>
            </CardContent>
          </Card>
        );
      })}
      <div className="flex justify-end">
        <Button type="button" variant="navy" className="gap-1.5" onClick={() => setConfirm(true)} data-testid="sw-next">
          <Send className="size-4" aria-hidden />
          {last ? t('submit') : t('next')}
        </Button>
      </div>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{last ? t('confirmSubmitTitle') : t('confirmNextTitle')}</DialogTitle>
            <DialogDescription>{t('confirmDesc')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)}>
              {t('stay')}
            </Button>
            <Button
              variant="navy"
              onClick={() => {
                setConfirm(false);
                void finish();
              }}
              data-testid="sw-confirm-next"
            >
              {last ? t('submit') : t('next')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
