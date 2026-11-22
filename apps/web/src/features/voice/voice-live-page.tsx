'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, AudioLines, Mic, MicOff, PhoneOff, Radio } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { VOICE_SCENARIOS_BY_PROGRAM, VOICE_SCENARIO_MAX_SECONDS, type RealtimeToken, type VoiceScenario, type VoiceSession } from '@allingo/schemas/api/voice';
import { Alert, AlertDescription, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Spinner, cn } from '@allingo/ui';
import { Link } from '@/i18n/navigation';
import { useEntitlements, useMe } from '@/lib/queries';
import { endVoiceSession, getVoiceSessions, issueVoiceToken, openSessionIdOf, voiceErrorKey, voiceKeys } from '@/lib/voice-api';
import { ensureVoiceConsent, withVoiceConsent } from '@/lib/voice-consent';
import { useFlag } from '@/features/flags/flags-provider';
import { useLaunchAccess } from '@/features/billing/launch';
import { useProgram } from '@/features/program/program-context';
import { createVoiceRoom, type VoiceRoomClient, type VoiceRoomState } from './voice-room';

/** Lỗi có thông điệp riêng (voiceLive.errors.*) */
const KNOWN_ERRORS = new Set(['consent_required', 'quota_exceeded', 'session_open', 'scenario_unavailable', 'exam_mode_locked', 'feature_disabled', 'guest_not_allowed', 'mic_denied', 'connect_failed']);

const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

/**
 * Đợt 5 (ADR-0049) – Speaking → Hội thoại AI `/[program]/speaking/live`: chọn kịch bản (theo chương trình), xem phút còn lại
 * (`voice_minutes`), đồng ý xử lý giọng nói → token phòng → nói chuyện thời gian thực với AI (LiveKit + Gemini Live; mock ở dev) →
 * đếm ngược theo max_seconds → kết thúc → số phút đã tính. Không ghi âm; quyền/hạn mức do server quyết định.
 */
export function VoiceLivePage() {
  const t = useTranslations('voiceLive');
  const tl = useTranslations('launch');
  const launch = useLaunchAccess();
  const program = useProgram();
  const fmt = useFormatter();
  const qc = useQueryClient();
  const me = useMe();
  const enabled = useFlag('ff.ai.voice_realtime');
  const ent = useEntitlements(program);
  const history = useQuery({ queryKey: voiceKeys.sessions, queryFn: () => getVoiceSessions(5) });
  const scenarios = VOICE_SCENARIOS_BY_PROGRAM[program] ?? ['free_talk'];
  const [scenario, setScenario] = React.useState<VoiceScenario>(scenarios[0]!);
  const [topic, setTopic] = React.useState('');
  const [session, setSession] = React.useState<RealtimeToken | null>(null);
  const [roomState, setRoomState] = React.useState<VoiceRoomState>('idle');
  const [agentSpeaking, setAgentSpeaking] = React.useState(false);
  const [agentJoined, setAgentJoined] = React.useState(false);
  const [micOn, setMicOn] = React.useState(true);
  const [liveAt, setLiveAt] = React.useState<number | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  const [summary, setSummary] = React.useState<VoiceSession | null>(null);
  const [error, setError] = React.useState<{ key: string; openSessionId: string | null } | null>(null);
  const roomRef = React.useRef<VoiceRoomClient | null>(null);
  const endingRef = React.useRef(false);

  const quota = ent.data?.quotas.find((q) => q.feature === 'voice_minutes') ?? null;
  const remaining = quota ? (quota.remaining ?? (quota.limit === null ? null : Math.max(0, quota.limit - quota.used))) : null;
  const isGuest = !!me.data?.is_guest;

  const refresh = React.useCallback(() => {
    void qc.invalidateQueries({ queryKey: voiceKeys.sessions });
    void ent.refetch();
  }, [qc, ent]);

  const finish = React.useCallback(
    async (sessionId: string) => {
      if (endingRef.current) return;
      endingRef.current = true;
      try {
        await roomRef.current?.disconnect().catch(() => undefined);
        roomRef.current = null;
        const s = await endVoiceSession(sessionId);
        setSummary(s);
      } catch {
        toast.error(t('errors.endFailed'));
      } finally {
        setSession(null);
        setLiveAt(null);
        setRoomState('idle');
        endingRef.current = false;
        refresh();
      }
    },
    [refresh, t],
  );

  const start = useMutation({
    mutationFn: async () => {
      if (!(await ensureVoiceConsent())) throw Object.assign(new Error('consent'), { voiceKey: 'consent_required' });
      return withVoiceConsent(() => issueVoiceToken({ program, scenario, topic: scenario === 'free_talk' && topic.trim() ? topic.trim() : null }));
    },
    onMutate: () => {
      setError(null);
      setSummary(null);
    },
    onSuccess: async (tok) => {
      setSession(tok);
      setAgentJoined(false);
      setMicOn(true);
      const room = createVoiceRoom(tok.provider, {
        onState: (s) => {
          setRoomState(s);
          if (s === 'live') setLiveAt((v) => v ?? Date.now());
        },
        onAgentSpeaking: setAgentSpeaking,
        onAgentJoined: () => setAgentJoined(true),
      });
      roomRef.current = room;
      try {
        await room.connect(tok.url, tok.token);
      } catch (err) {
        const denied = err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        setError({ key: denied ? 'mic_denied' : 'connect_failed', openSessionId: null });
        await finish(tok.session_id);
      }
    },
    onError: (err) => {
      const key = (err as { voiceKey?: string }).voiceKey ?? voiceErrorKey(err) ?? 'generic';
      setError({ key, openSessionId: openSessionIdOf(err) });
    },
  });

  // Đếm ngược + tự kết thúc ở max_seconds (agent cũng dừng cứng phía server)
  const left = session && liveAt ? Math.max(0, session.max_seconds - Math.floor((now - liveAt) / 1000)) : (session?.max_seconds ?? 0);
  React.useEffect(() => {
    if (!session || !liveAt) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (session.max_seconds - Math.floor((t - liveAt) / 1000) <= 0) void finish(session.session_id);
    }, 500);
    return () => clearInterval(id);
  }, [session, liveAt, finish]);
  // Rời trang khi đang thoại → ngắt phòng (server tính phút qua webhook)
  React.useEffect(() => () => void roomRef.current?.disconnect().catch(() => undefined), []);

  const toggleMic = async () => {
    const next = !micOn;
    setMicOn(next);
    await roomRef.current?.setMicEnabled(next).catch(() => setMicOn(!next));
  };

  const endOld = useMutation({
    mutationFn: (id: string) => endVoiceSession(id),
    onSuccess: () => {
      setError(null);
      refresh();
      toast.success(t('oldEnded'));
    },
  });

  const live = !!session;
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6" data-testid="voice-live-page" data-state={live ? roomState : summary ? 'summary' : 'setup'}>
      <Link href={`/${program}/speaking`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        {t('back')}
      </Link>
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <AudioLines className="size-6" aria-hidden />
          {t('title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
      </header>

      {!enabled ? (
        <Alert variant="info">
          <AlertDescription>{t('disabled')}</AlertDescription>
        </Alert>
      ) : isGuest ? (
        <Alert variant="info">
          <AlertDescription>{t('guest')}</AlertDescription>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="destructive" data-testid="voice-error" data-error={error.key}>
          <AlertDescription className="space-y-2">
            {/* v1.2 – R1: năm ra mắt – hết phút không mời nâng cấp */}
            <span className="block">{launch.active && error.key === 'quota_exceeded' ? tl('voiceQuota') : t(`errors.${KNOWN_ERRORS.has(error.key) ? error.key : 'generic'}`)}</span>
            {error.openSessionId ? (
              <Button size="sm" variant="outline" disabled={endOld.isPending} onClick={() => endOld.mutate(error.openSessionId!)} data-testid="voice-end-old">
                {t('endOld')}
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      {live ? (
        <Card data-testid="voice-live-card">
          <CardContent className="space-y-6 p-6 text-center">
            <div className="flex flex-col items-center gap-3" aria-live="polite">
              <span className={cn('flex size-24 items-center justify-center rounded-full border-4 transition-colors', agentSpeaking ? 'border-accent bg-accent/15' : 'border-border bg-muted')} aria-hidden>
                <Radio className={cn('size-10', agentSpeaking ? 'text-accent-foreground dark:text-accent' : 'text-muted-foreground')} />
              </span>
              <p className="text-base font-semibold" data-testid="voice-status">
                {roomState === 'connecting' ? t('status.connecting') : !agentJoined ? t('status.waitingAgent') : agentSpeaking ? t('status.agentSpeaking') : t('status.listening')}
              </p>
              <p className="tabular text-3xl font-bold" data-testid="voice-countdown" aria-label={t('timeLeft', { time: mmss(left) })}>
                {mmss(left)}
              </p>
              <Badge variant="muted">{t(`scenarios.${session.scenario}.name`)}</Badge>
              {session.provider === 'mock' ? <p className="text-xs text-muted-foreground" data-testid="voice-mock">{t('mock')}</p> : null}
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" onClick={() => void toggleMic()} aria-pressed={!micOn} data-testid="voice-mic">
                {micOn ? <Mic aria-hidden /> : <MicOff aria-hidden />}
                {micOn ? t('mute') : t('unmute')}
              </Button>
              <Button variant="destructive" onClick={() => void finish(session.session_id)} data-testid="voice-end">
                <PhoneOff aria-hidden />
                {t('end')}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{t('privacyLive')}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          {summary ? (
            <Alert variant="success" data-testid="voice-summary">
              <AlertDescription>{t('summary', { minutes: summary.billed_minutes ?? 0, seconds: summary.billed_seconds ?? 0 })}</AlertDescription>
            </Alert>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>{t('setupTitle')}</CardTitle>
              <CardDescription>{remaining === null ? t('minutesUnlimited') : t('minutesLeft', { minutes: remaining })}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">{t('scenarioLabel')}</legend>
                <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('scenarioLabel')}>
                  {scenarios.map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={scenario === s}
                      onClick={() => setScenario(s)}
                      className={cn('rounded-xl border p-3 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40', scenario === s ? 'border-navy bg-navy/5' : 'border-border hover:border-navy/40')}
                      data-testid={`voice-scenario-${s}`}
                    >
                      <span className="block font-semibold">{t(`scenarios.${s}.name`)}</span>
                      <span className="block text-xs text-muted-foreground">{t(`scenarios.${s}.desc`)}</span>
                      <span className="mt-1 block text-xs text-muted-foreground">{t('upTo', { minutes: Math.round(VOICE_SCENARIO_MAX_SECONDS[s] / 60) })}</span>
                    </button>
                  ))}
                </div>
              </fieldset>
              {scenario === 'free_talk' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="voice-topic">{t('topicLabel')}</Label>
                  <Input id="voice-topic" value={topic} maxLength={80} placeholder={t('topicPlaceholder')} onChange={(e) => setTopic(e.target.value)} />
                </div>
              ) : null}
              <p className="text-xs text-muted-foreground">{t('privacy')}</p>
              <Button variant="navy" disabled={!enabled || isGuest || start.isPending || remaining === 0} onClick={() => start.mutate()} data-testid="voice-start">
                {start.isPending ? <Spinner aria-hidden /> : <Mic aria-hidden />}
                {t('start')}
              </Button>
            </CardContent>
          </Card>
          {history.data?.data.length ? (
            <section className="space-y-2" aria-labelledby="voice-history">
              <h2 id="voice-history" className="text-sm font-semibold">
                {t('historyTitle')}
              </h2>
              <ul className="divide-y rounded-xl border" data-testid="voice-history">
                {history.data.data.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium">{t(`scenarios.${s.scenario as VoiceScenario}.name`)}</span>
                      <span className="ml-2 text-muted-foreground">{fmt.dateTime(new Date(s.created_at), { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    </span>
                    <span className="text-muted-foreground">{s.status === 'expired' ? t('statusExpired') : t('billed', { minutes: s.billed_minutes ?? 0 })}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
