'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, CircleAlert, Lightbulb, RotateCcw, Sparkles, TriangleAlert, XCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { sentenceAround, type ErrorSpan, type GradingResult, type PhrasingFixOutput, type Submission } from '@allingo/schemas/api/writing';
import { Alert, AlertDescription, AlertTitle, Badge, Button, buttonVariants, Card, CardContent, CardHeader, CardTitle, cn, Label, Spinner, Textarea } from '@allingo/ui';
import { Link } from '@/i18n/navigation';
import { useLocalized } from '@/lib/localized';
import { ErrorState } from '@/components/states';
import { handleExamLockedError } from '@/lib/exam-lock';
import { notifyQuotaExceeded } from '@/lib/quota';
import { getSubmission, isSettledSubmission, postPhrasingFix, submissionPollInterval, writingKeys } from '@/lib/writing-api';
import { useRealtimeEvent } from '@/features/realtime/realtime-provider';
import { ProgramProvider } from '@/features/program/program-context';
import { essaySegments, formatWritingScore, highlightPhrases } from './writing-model';
import { IELTS_CRITERIA, IELTS_SPEAKING_CRITERIA, useTaskTypeLabel, WritingErrorNotice } from './writing-ui';
import { PronunciationView } from '@/features/speech/pronunciation-view';
import { FuriganaToggle } from '@/components/furigana-toggle';
import { PinyinLine, PinyinToggle } from '@/components/pinyin-toggle';
import { RubyText } from '@/components/ruby-text';
import { speakingLanguageOf } from '@allingo/schemas/api/speech';
import { hasRuby } from '@allingo/schemas/question/ruby';
import { htmlLangOf } from '@/features/toeic-sw/sw-model';

/**
 * C4 – `/submissions/[id]`: chờ chấm (Socket.IO `submission.graded`, dự phòng polling 2 → 5 → 15 s) → kết quả: band/điểm ước tính,
 * cảnh báo (quá ngắn, lạc đề…), 4 tiêu chí IELTS (tên chính thức + giải nghĩa) hoặc yêu cầu TOEIC, bài viết tô lỗi →
 * "Upgrade your phrasing" (tự sửa, AI chấm fixed/partly/not_yet; bản sửa chỉ lộ khi đạt hoặc sau 3 lần), bài mẫu tô cụm hay, làm lại.
 */
export function SubmissionPage({ id }: { id: string }) {
  const t = useTranslations('writing');
  const ts = useTranslations('speaking');
  const [startedAt] = React.useState(() => Date.now());
  const sub = useQuery({
    queryKey: writingKeys.submission(id),
    queryFn: () => getSubmission(id),
    refetchInterval: (q) => (isSettledSubmission(q.state.data?.status) ? false : submissionPollInterval(Date.now() - startedAt)),
    refetchIntervalInBackground: true,
  });
  useRealtimeEvent('submission.graded', (data) => {
    if ((data as { submission_id?: string } | null)?.submission_id === id) void sub.refetch();
  });

  if (sub.isPending) {
    return (
      <div className="flex justify-center py-16">
        <Spinner label={t('loading')} />
      </div>
    );
  }
  if (sub.isError) return <ErrorState error={sub.error} onRetry={() => void sub.refetch()} />;
  const s = sub.data;
  const program = s.program;
  // Đợt 1: bài nói ngẫu hứng làm lại qua trang Speaking (?redo= – prompt lấy từ bài gốc)
  const area = s.kind === 'speaking' || s.kind === 'impromptu' ? 'speaking' : 'writing';
  const editorHref = s.prompt ? `/${program}/${area}/${s.prompt.question_id}?redo=${s.id}` : `/${program}/${area}`;

  return (
    <ProgramProvider program={program}>
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6" data-testid="submission-page" data-status={s.status}>
      {/* D8: bài nói quay về danh sách đề Speaking (JLPT không có trang Writing) */}
      <Link href={`/${program}/${area}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        {area === 'speaking' ? ts('backToList') : t('backToList')}
      </Link>
      {!isSettledSubmission(s.status) ? (
        <Card data-testid="submission-pending">
          <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
            <Spinner className="size-8" aria-hidden />
            <h1 className="text-xl font-semibold">{t('result.pendingTitle')}</h1>
            <p className="text-sm text-muted-foreground">{t('result.pendingDesc')}</p>
          </CardContent>
        </Card>
      ) : s.status === 'failed' || !s.result ? (
        <Alert variant="destructive" data-testid="submission-failed" data-code={s.error_code ?? 'internal'}>
          <XCircle aria-hidden />
          <AlertTitle>{t('result.failedTitle')}</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{t(`result.failed.${s.error_code && t.has(`result.failed.${s.error_code}` as never) ? s.error_code : 'ai_failed'}` as never)}</p>
            <Link href={editorHref} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))} data-testid="submission-retry">
              {t('result.retry')}
            </Link>
          </AlertDescription>
        </Alert>
      ) : (
        <Graded s={s} result={s.result} editorHref={editorHref} />
      )}
      {s.outline ? <OutlineCard outline={s.outline} /> : null}
    </div>
    </ProgramProvider>
  );
}

/** Đợt 1 – dàn ý của tôi (đã nộp kèm bài) */
function OutlineCard({ outline }: { outline: NonNullable<Submission['outline']> }) {
  const t = useTranslations('writing');
  return (
    <Card data-testid="submission-outline">
      <CardHeader>
        <CardTitle className="text-base">{t('result.outlineTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {outline.thesis ? (
          <p>
            <span className="font-medium">{t('editor.outline.thesis')}: </span>
            {outline.thesis}
          </p>
        ) : null}
        {outline.main_points.length ? (
          <ol className="list-decimal space-y-1 pl-5">
            {outline.main_points.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ol>
        ) : null}
        {outline.conclusion ? (
          <p>
            <span className="font-medium">{t('editor.outline.conclusion')}: </span>
            {outline.conclusion}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Graded({ s, result, editorHref }: { s: Submission; result: GradingResult; editorHref: string }) {
  const t = useTranslations('writing');
  const ts = useTranslations('speaking');
  const writingLabel = useTaskTypeLabel();
  const speaking = s.kind === 'speaking' || s.kind === 'impromptu';
  const label = (type: string) => (speaking && ts.has(`taskTypes.${type}` as never) ? ts(`taskTypes.${type}` as never) : writingLabel(type));
  // D8: ngôn ngữ bài nói (đề Speaking có `language`; thiếu → theo chương trình) – `lang` của transcript/bảng phát âm/bài mẫu
  const speechLang = speaking ? ((s.prompt && 'language' in s.prompt ? s.prompt.language : null) ?? speakingLanguageOf(s.program)) : undefined;
  // Chữ tiếng Trung giản thể (HSKK) → lang="zh-CN"; bảng phát âm nhận mã ngôn ngữ chấm (en | ja | zh)
  const lang = htmlLangOf(speechLang);
  const [selected, setSelected] = React.useState<number | null>(null);
  const delta = result.previous_overall !== null && result.overall_score !== null ? result.overall_score - result.previous_overall : null;
  const selectedError = result.errors.find((e) => e.index === selected) ?? null;

  return (
    <>
      <Card data-testid="submission-score">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">{s.prompt ? label(s.prompt.task_type) : ''}</p>
            <h1 className="text-xl font-semibold">{result.scale === 'band' ? t('result.bandTitle') : t('result.pointsTitle')}</h1>
            <p className="text-xs text-muted-foreground">{t('result.estimateNote')}</p>
          </div>
          <div className="text-right">
            <p className="tabular text-4xl font-bold text-primary" data-testid="submission-overall">
              {formatWritingScore(result.overall_score, result.scale, result.max_score)}
            </p>
            {delta !== null ? (
              <p className={cn('tabular text-sm font-medium', delta > 0 ? 'text-success' : delta < 0 ? 'text-destructive' : 'text-muted-foreground')} data-testid="submission-delta">
                {t('result.delta', { delta: `${delta > 0 ? '+' : ''}${result.scale === 'band' ? delta.toFixed(1) : delta}`, previous: formatWritingScore(result.previous_overall, result.scale, result.max_score) })}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">{t('result.meta', { words: s.word_count ?? 0, credits: s.credits_charged ?? 0 })}</p>
          </div>
        </CardContent>
      </Card>

      {result.warnings.length ? (
        <Alert variant="gold" data-testid="submission-warnings">
          <TriangleAlert aria-hidden />
          <AlertTitle>{t('result.warningsTitle')}</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-5">
              {result.warnings.map((w) => (
                <li key={w}>{t.has(`warnings.${w}` as never) ? t(`warnings.${w}` as never) : w}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardContent className="space-y-3 p-6">
          <p className="text-sm leading-relaxed" data-testid="submission-summary">
            {result.feedback.summary}
          </p>
          {result.feedback.fix_first ? (
            <p className="flex items-start gap-2 rounded-md bg-accent/15 p-3 text-sm" data-testid="submission-fix-first">
              <Lightbulb className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                <strong>{t('result.fixFirst')}</strong> {result.feedback.fix_first}
              </span>
            </p>
          ) : null}
        </CardContent>
      </Card>

      {speaking ? (
        <Card data-testid="submission-speech">
          <CardHeader>
            <CardTitle className="text-base">{ts('result.pronunciation')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {s.recording_url ? (
              <audio controls src={s.recording_url} className="w-full" data-testid="submission-recording">
                <track kind="captions" />
              </audio>
            ) : null}
            {result.pronunciation ? <PronunciationView score={result.pronunciation} testId="submission-pronunciation" language={speechLang} /> : null}
            {result.connectors_used.length ? <p className="text-sm">{ts('result.connectors', { list: result.connectors_used.join(', ') })}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      {result.scale === 'band' ? <Criteria result={result} /> : <Requirements result={result} />}
      <DimensionNotes result={result} />

      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{speaking ? ts('result.transcript') : t('result.yourEssay')}</CardTitle>
            <p className="text-xs text-muted-foreground">{result.errors.length ? t('result.errorsHint', { count: result.errors.length }) : t('result.noErrors')}</p>
          </CardHeader>
          <CardContent>
            <AnnotatedEssay text={s.text_body ?? ''} errors={result.errors} selected={selected} onSelect={setSelected} lang={lang} />
          </CardContent>
        </Card>
        <div className="space-y-4">
          {selectedError && speaking ? (
            <Card data-testid="speech-error-detail">
              <CardContent className="space-y-2 p-5 text-sm">
                <p className="font-medium">&ldquo;{selectedError.quote}&rdquo;</p>
                <p className="text-muted-foreground">{selectedError.explanation}</p>
                {selectedError.suggestion ? (
                  <p className="rounded-md bg-success/10 p-3">
                    <strong>{t('phrasing.suggestion')}</strong> {selectedError.suggestion}
                  </p>
                ) : null}
                <Button type="button" size="sm" variant="outline" onClick={() => setSelected(null)}>
                  {ts('result.backToErrors')}
                </Button>
              </CardContent>
            </Card>
          ) : selectedError ? (
            <PhrasingPanel key={selectedError.index} submissionId={s.id} resultId={result.id} error={selectedError} text={s.text_body ?? ''} />
          ) : (
            <ErrorList errors={result.errors} onSelect={setSelected} />
          )}
        </div>
      </div>

      {result.model_answer ? <ModelAnswer result={result} lang={lang} /> : null}

      <HeardText meta={s.author_meta} lang={lang} />

      <AuthorGuide s={s} lang={lang} />

      <div className="flex flex-wrap justify-end gap-3">
        <Link href={editorHref} className={cn(buttonVariants({ variant: 'outline' }), 'gap-1.5')} data-testid="submission-redo">
          <RotateCcw className="size-4" aria-hidden />
          {t('result.redo')}
        </Link>
      </div>
    </>
  );
}

function Criteria({ result }: { result: GradingResult }) {
  const t = useTranslations('writing');
  return (
    <div className="grid gap-4 sm:grid-cols-2" data-testid="submission-criteria">
      {('fluency_coherence' in result.criterion_scores ? IELTS_SPEAKING_CRITERIA : IELTS_CRITERIA).map((code) => {
        const band = result.criterion_scores[code];
        const fb = result.feedback.by_criterion[code];
        const weakest = result.weakest_criterion === code;
        return (
          <Card key={code} className={cn(weakest && 'border-accent')} data-testid={`criterion-${code}`}>
            <CardContent className="space-y-2 p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{t(`criteria.${code}.name` as never)}</p>
                  <p className="text-xs text-muted-foreground">{t(`criteria.${code}.gloss` as never)}</p>
                </div>
                <span className="tabular text-2xl font-bold">{band !== undefined ? band.toFixed(1) : '—'}</span>
              </div>
              {weakest ? <Badge variant="gold">{t('result.weakest')}</Badge> : null}
              <FeedbackList icon="ok" items={fb?.strengths ?? []} />
              <FeedbackList icon="issue" items={fb?.issues ?? []} />
              <FeedbackList icon="tip" items={fb?.how_to_improve ?? []} />
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function FeedbackList({ icon, items }: { icon: 'ok' | 'issue' | 'tip'; items: string[] }) {
  if (!items.length) return null;
  const Icon = icon === 'ok' ? CheckCircle2 : icon === 'issue' ? CircleAlert : Lightbulb;
  return (
    <ul className="space-y-1 text-sm">
      {items.map((x) => (
        <li key={x} className="flex items-start gap-2">
          <Icon className={cn('mt-0.5 size-4 shrink-0', icon === 'ok' ? 'text-success' : icon === 'issue' ? 'text-destructive' : 'text-accent-foreground')} aria-hidden />
          <span>{x}</span>
        </li>
      ))}
    </ul>
  );
}

function Requirements({ result }: { result: GradingResult }) {
  const t = useTranslations('writing');
  if (!result.feedback.requirements_met.length) return null;
  return (
    <Card data-testid="submission-requirements">
      <CardHeader>
        <CardTitle className="text-base">{t('result.requirements')}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-1 text-sm">
          {result.feedback.requirements_met.map((r) => (
            <li key={r.requirement} className="flex items-center gap-2">
              {r.met ? <CheckCircle2 className="size-4 text-success" aria-label={t('result.met')} /> : <XCircle className="size-4 text-destructive" aria-label={t('result.notMet')} />}
              {r.requirement}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/** D8: nhận xét theo chiều của luyện nói JLPT (phát âm, trôi chảy, ngữ pháp, từ vựng, kính ngữ, nội dung) – chỉ chiều AI chấm */
function DimensionNotes({ result }: { result: GradingResult }) {
  const t = useTranslations('speaking');
  const notes = Object.entries(result.feedback.dimension_notes ?? {});
  if (!notes.length) return null;
  return (
    <Card data-testid="submission-dimensions">
      <CardHeader>
        <CardTitle className="text-base">{t('result.dimensions')}</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {notes.map(([k, v]) => (
            <div key={k} className="rounded-md border border-border p-3" data-testid={`dimension-${k}`}>
              <dt className="font-medium">{t.has(`dimensions.${k}` as never) ? t(`dimensions.${k}` as never) : k}</dt>
              <dd className="mt-1 text-muted-foreground">{v}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

function AnnotatedEssay({ text, errors, selected, onSelect, lang }: { text: string; errors: ErrorSpan[]; selected: number | null; onSelect: (i: number) => void; lang?: string }) {
  const t = useTranslations('writing');
  return (
    <div lang={lang} className="whitespace-pre-wrap text-sm leading-7" data-testid="annotated-essay">
      {essaySegments(text, errors).map((seg, i) =>
        seg.error ? (
          <button
            key={i}
            type="button"
            onClick={() => onSelect(seg.error!.index)}
            className={cn(
              'rounded-sm px-0.5 underline decoration-2 underline-offset-4',
              seg.error.fix?.verdict === 'fixed' ? 'bg-success/15 decoration-success' : seg.error.severity === 'major' ? 'bg-destructive/10 decoration-destructive' : 'bg-accent/20 decoration-accent',
              selected === seg.error.index && 'ring-2 ring-primary',
            )}
            aria-label={t('result.errorAria', { type: t.has(`errorTypes.${seg.error.type}` as never) ? t(`errorTypes.${seg.error.type}` as never) : seg.error.type, text: seg.text })}
            data-testid="essay-error"
            data-index={seg.error.index}
          >
            {seg.text}
          </button>
        ) : (
          <React.Fragment key={i}>{seg.text}</React.Fragment>
        ),
      )}
    </div>
  );
}

function ErrorList({ errors, onSelect }: { errors: ErrorSpan[]; onSelect: (i: number) => void }) {
  const t = useTranslations('writing');
  if (!errors.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('result.errorsTitle')}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2" data-testid="error-list">
          {errors.map((e) => (
            <li key={e.index}>
              <button type="button" onClick={() => onSelect(e.index)} className="w-full rounded-md border border-border p-3 text-left text-sm hover:bg-muted/50" data-testid="error-list-item">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium">&ldquo;{e.quote}&rdquo;</span>
                  <Badge variant={e.fix?.verdict === 'fixed' ? 'default' : e.severity === 'major' ? 'destructive' : 'secondary'}>{e.fix?.verdict === 'fixed' ? t('phrasing.verdict.fixed') : t(`severity.${e.severity}` as never)}</Badge>
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">{t.has(`errorTypes.${e.type}` as never) ? t(`errorTypes.${e.type}` as never) : e.type}</span>
              </button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function PhrasingPanel({ submissionId, resultId, error, text }: { submissionId: string; resultId: string; error: ErrorSpan; text: string }) {
  const t = useTranslations('writing');
  const qc = useQueryClient();
  const [rewrite, setRewrite] = React.useState(() => error.fix?.last_rewrite ?? (error.span && text ? sentenceAround(text, error.span) : error.quote));
  const [last, setLast] = React.useState<PhrasingFixOutput | null>(null);
  const fix = useMutation({
    mutationFn: () => postPhrasingFix(resultId, { error_index: error.index, user_rewrite: rewrite.trim() }),
    onSuccess: (r) => {
      setLast(r);
      void qc.invalidateQueries({ queryKey: writingKeys.submission(submissionId) });
    },
    onError: (err) => {
      handleExamLockedError(err);
      notifyQuotaExceeded(err);
    },
  });
  const suggestion = last?.suggestion ?? error.suggestion;
  const verdict = last?.verdict ?? error.fix?.verdict ?? null;
  return (
    <Card data-testid="phrasing-panel" data-index={error.index}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Sparkles className="size-4" aria-hidden />
          {t('phrasing.title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>
          <span className="font-medium">&ldquo;{error.quote}&rdquo;</span> · {t.has(`errorTypes.${error.type}` as never) ? t(`errorTypes.${error.type}` as never) : error.type}
        </p>
        <p className="text-muted-foreground">{error.explanation}</p>
        <div className="space-y-1.5">
          <Label htmlFor={`rewrite-${error.index}`}>{t('phrasing.label')}</Label>
          <Textarea id={`rewrite-${error.index}`} value={rewrite} onChange={(e) => setRewrite(e.target.value)} rows={3} maxLength={600} data-testid="phrasing-input" />
        </div>
        <WritingErrorNotice error={fix.error} />
        {verdict ? (
          <Alert variant={verdict === 'fixed' ? 'success' : verdict === 'partly' ? 'gold' : 'info'} data-testid="phrasing-verdict" data-verdict={verdict}>
            {verdict === 'fixed' ? <CheckCircle2 aria-hidden /> : <CircleAlert aria-hidden />}
            <AlertTitle>{t(`phrasing.verdict.${verdict}` as never)}</AlertTitle>
            {last ? <AlertDescription>{last.note}</AlertDescription> : null}
          </Alert>
        ) : null}
        {suggestion ? (
          <p className="rounded-md bg-success/10 p-3" data-testid="phrasing-suggestion">
            <strong>{t('phrasing.suggestion')}</strong> {suggestion}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">{t('phrasing.hiddenHint')}</p>
        )}
        <div className="flex items-center justify-between gap-2">
          {last?.remaining_today !== null && last?.remaining_today !== undefined ? <span className="text-xs text-muted-foreground">{t('phrasing.remaining', { count: last.remaining_today })}</span> : <span />}
          <Button type="button" size="sm" onClick={() => fix.mutate()} disabled={fix.isPending || !rewrite.trim()} data-testid="phrasing-submit">
            {fix.isPending ? <Spinner className="size-4" aria-hidden /> : null}
            {t('phrasing.check')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * D7: hướng dẫn làm bài + bài mẫu của tác giả cho đề đã nộp (API trả null khi người dùng đang có đề Exam Mode chưa nộp).
 * D8: bài mẫu luyện nói JLPT có chú âm `{漢字|かな}` → furigana (RubyText) + `lang`.
 */
export function AuthorGuide({ s, lang }: { s: Pick<Submission, 'author_explanation' | 'author_model_answer'> & Partial<Pick<Submission, 'author_meta'>>; lang?: string }) {
  const t = useTranslations('writing');
  const L = useLocalized();
  const guide = s.author_explanation ? L(s.author_explanation) : '';
  const model = s.author_model_answer ?? '';
  const ruby = hasRuby(model);
  // D8 – HSKK: pinyin bài mẫu của tác giả (bí mật tới khi nộp – Submission.author_meta)
  const modelPinyin = s.author_meta?.model_answer_pinyin ?? null;
  if (!guide && !model) return null;
  return (
    <Card data-testid="author-guide">
      <CardHeader>
        <CardTitle className="text-base">{t('result.authorGuideTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {guide ? (
          <p className="leading-7 whitespace-pre-line" data-testid="author-guide-text">
            {guide}
          </p>
        ) : null}
        {model ? (
          <div>
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t('result.authorModelAnswer')}</p>
            <p lang={lang} className={cn('mt-1 whitespace-pre-wrap', ruby ? 'leading-[2.4]' : 'leading-7')} data-testid="author-model-answer">
              <RubyText text={model} />
            </p>
            <PinyinLine text={modelPinyin} className="mt-1 block leading-6 text-muted-foreground" testId="author-model-pinyin" />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * D8 – câu/đoạn người học đã NGHE (HSKK nghe nhắc lại / nghe trả lời, JLPT nghe rồi kể lại): chỉ mở sau khi nộp
 * (`Submission.author_meta.listen_text` + pinyin) – trước khi nộp server không gửi chữ câu nghe.
 */
function HeardText({ meta, lang }: { meta: Submission['author_meta']; lang?: string }) {
  const ts = useTranslations('speaking');
  if (!meta?.listen_text) return null;
  return (
    <Card data-testid="submission-heard">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="text-base">{ts('result.heardTitle')}</CardTitle>
          {meta.listen_pinyin ? <PinyinToggle testId="submission-heard-pinyin-toggle" /> : hasRuby(meta.listen_text) ? <FuriganaToggle testId="submission-heard-ruby-toggle" /> : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-1">
        <p lang={lang} className={cn('whitespace-pre-wrap text-base', hasRuby(meta.listen_text) ? 'leading-[2.4]' : 'leading-7')} data-testid="submission-heard-text">
          <RubyText text={meta.listen_text} />
        </p>
        <PinyinLine text={meta.listen_pinyin} testId="submission-heard-pinyin" />
      </CardContent>
    </Card>
  );
}

function ModelAnswer({ result, lang }: { result: GradingResult; lang?: string }) {
  const t = useTranslations('writing');
  const highlights = result.model_answer_meta?.highlights ?? [];
  // D8: luyện nói JLPT – bài nói cải thiện có chú âm (model_answer_meta.ruby) → furigana + nút bật/tắt
  const ruby = result.model_answer_meta?.ruby && hasRuby(result.model_answer_meta.ruby) ? result.model_answer_meta.ruby : null;
  // D8: HSKK – pinyin có dấu thanh của bài nói cải thiện (dưới chữ Hán, bật/tắt)
  const pinyin = result.model_answer_meta?.pinyin?.trim() ? result.model_answer_meta.pinyin : null;
  return (
    <Card data-testid="model-answer">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="text-base">{result.scale === 'band' && result.model_answer_meta?.target_band ? t('result.modelAnswerBand', { band: result.model_answer_meta.target_band.toFixed(1) }) : t('result.modelAnswer')}</CardTitle>
          {ruby ? <FuriganaToggle testId="model-answer-ruby-toggle" /> : pinyin ? <PinyinToggle testId="model-answer-pinyin-toggle" /> : null}
        </div>
        <p className="text-xs text-muted-foreground">{t('result.modelAnswerHint')}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {ruby ? (
          <p lang={lang} className="whitespace-pre-wrap text-base leading-[2.4]" data-testid="model-answer-ruby">
            <RubyText text={ruby} />
          </p>
        ) : (
          <p lang={lang} className="whitespace-pre-wrap text-sm leading-7">
            {highlightPhrases(result.model_answer ?? '', highlights.map((h) => h.phrase)).map((p, i) =>
              p.phrase ? (
                <mark key={i} className="rounded-sm bg-primary/10 px-0.5 text-foreground" title={highlights.find((h) => h.phrase === p.phrase)?.function}>
                  {p.text}
                </mark>
              ) : (
                <React.Fragment key={i}>{p.text}</React.Fragment>
              ),
            )}
          </p>
        )}
        <PinyinLine text={pinyin} className="block text-sm leading-6 text-muted-foreground" testId="model-answer-pinyin" />
        {highlights.length ? (
          <ul className="flex flex-wrap gap-2">
            {highlights.map((h) => (
              <li key={h.phrase}>
                <Badge variant="outline">
                  {h.phrase} · {h.function}
                </Badge>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}
