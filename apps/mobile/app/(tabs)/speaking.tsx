import * as React from 'react';
import { Alert } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { AudioModule, RecordingPresets, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useTranslations } from 'use-intl';
import { ApiError, unwrap } from '@allingo/api-client';
import type { SpeakingTask, Submission } from '@allingo/schemas';
import { useSession, type Api } from '@/session';
import { Body, Button, Card, ErrorText, Loading, Screen, Title } from '@/ui';

const MIME = 'audio/mp4';

/** Hỏi đồng ý xử lý giọng nói (S180) khi API trả 403 consent_required → POST /me/consents rồi thử lại một lần */
async function presignWithConsent(
  api: Api,
  body: { kind: 'recording'; mime_type: string; size_bytes: number; duration_ms: number },
  ask: () => Promise<boolean>,
) {
  try {
    return unwrap(await api.POST('/uploads/presign', { body })) as unknown as {
      upload_url: string;
      resource_id: string;
    };
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== 'consent_required') throw err;
    if (!(await ask())) throw err;
    const version = (err.details as { version?: string } | undefined)?.version;
    unwrap(
      await api.POST('/me/consents', {
        body: { type: 'voice_processing', granted: true, ...(version ? { version } : {}) } as never,
      }),
    );
    return unwrap(await api.POST('/uploads/presign', { body })) as unknown as {
      upload_url: string;
      resource_id: string;
    };
  }
}

/**
 * Speaking: chọn đề → ghi âm (expo-audio, m4a) → presign + PUT tệp → POST /submissions (kind speaking) → chờ chấm (thăm dò
 * GET /submissions/{id}) → điểm tổng. Ghi âm là dữ liệu cá nhân – chỉ tải lên URL ký của server, không lưu lại trên máy sau khi gửi.
 */
export default function SpeakingScreen() {
  const t = useTranslations('mobile.speaking');
  const { api, program } = useSession();
  const tasks = useQuery({
    queryKey: ['speaking-tasks', program],
    queryFn: async () =>
      (
        unwrap(
          await api.GET('/programs/{program}/speaking-tasks', { params: { path: { program }, query: {} } }),
        ) as unknown as { data: SpeakingTask[] }
      ).data,
  });
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rec = useAudioRecorderState(recorder);
  const [task, setTask] = React.useState<SpeakingTask | null>(null);
  const [phase, setPhase] = React.useState<'idle' | 'recording' | 'uploading' | 'grading' | 'done'>('idle');
  const [result, setResult] = React.useState<Submission | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const askConsent = () =>
    new Promise<boolean>((resolve) =>
      Alert.alert(t('consentTitle'), t('consentBody'), [
        { text: t('consentDecline'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('consentAccept'), onPress: () => resolve(true) },
      ]),
    );

  const startRec = async () => {
    setError(null);
    const perm = await AudioModule.requestRecordingPermissionsAsync();
    if (!perm.granted) return setError(t('micDenied'));
    await AudioModule.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    setPhase('recording');
  };

  const stopAndSubmit = async () => {
    if (!task) return;
    await recorder.stop();
    const uri = recorder.uri;
    if (!uri) return setError(t('failed'));
    setPhase('uploading');
    try {
      const file = await (await fetch(uri)).blob();
      const up = await presignWithConsent(
        api,
        { kind: 'recording', mime_type: MIME, size_bytes: file.size, duration_ms: Math.round(rec.durationMillis) },
        askConsent,
      );
      const put = await fetch(up.upload_url, { method: 'PUT', headers: { 'Content-Type': MIME }, body: file });
      if (!put.ok) throw new Error(`upload ${put.status}`);
      const sub = unwrap(
        await api.POST('/submissions', {
          params: { header: { 'Idempotency-Key': up.resource_id } },
          body: {
            kind: 'speaking',
            prompt_ref_type: 'question',
            prompt_ref_id: task.question_version_id,
            recording_id: up.resource_id,
          } as never,
        }),
      ) as unknown as Submission;
      setPhase('grading');
      for (let i = 0; i < 60; i++) {
        const s = unwrap(
          await api.GET('/submissions/{submissionId}', { params: { path: { submissionId: sub.id } } }),
        ) as unknown as Submission;
        if (s.status === 'graded' || s.status === 'failed') {
          setResult(s);
          setPhase('done');
          return;
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
      setPhase('done');
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'quota_exceeded'
          ? t('quota')
          : err instanceof ApiError && err.code === 'forbidden'
            ? t('pro')
            : t('failed'),
      );
      setPhase('idle');
    }
  };

  return (
    <Screen>
      <Title>{t('title')}</Title>
      <Body muted>{t('subtitle')}</Body>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {task ? (
        <Card>
          <Body style={{ fontWeight: '600' }}>{task.stem}</Body>
          {task.questions.map((q, i) => (
            <Body key={i}>{`${i + 1}. ${q}`}</Body>
          ))}
          {task.cue_points.map((q, i) => (
            <Body key={`c${i}`} muted>{`• ${q}`}</Body>
          ))}
          {phase === 'idle' ? <Button label={t('record')} onPress={() => void startRec()} testID="record" /> : null}
          {phase === 'recording' ? (
            <Button
              variant="danger"
              label={t('stop', { seconds: Math.round(rec.durationMillis / 1000) })}
              onPress={() => void stopAndSubmit()}
              testID="stop"
            />
          ) : null}
          {phase === 'uploading' ? <Body muted>{t('uploading')}</Body> : null}
          {phase === 'grading' ? <Body muted>{t('grading')}</Body> : null}
          {phase === 'done' && result ? (
            <Body style={{ fontWeight: '700' }}>
              {result.status === 'graded'
                ? t('score', { score: String((result as { overall_score?: number | null }).overall_score ?? '—') })
                : t('failed')}
            </Body>
          ) : null}
          <Button
            variant="outline"
            label={t('back')}
            disabled={phase === 'recording' || phase === 'uploading'}
            onPress={() => {
              setTask(null);
              setPhase('idle');
              setResult(null);
            }}
          />
        </Card>
      ) : tasks.isPending ? (
        <Loading />
      ) : tasks.isError ? (
        <ErrorText>{t('loadFailed')}</ErrorText>
      ) : tasks.data.length === 0 ? (
        <Body muted>{t('empty')}</Body>
      ) : (
        tasks.data.map((x) => (
          <Card key={x.question_version_id}>
            <Body numberOfLines={3}>{x.stem}</Body>
            <Button variant="outline" label={t('choose')} onPress={() => setTask(x)} />
          </Card>
        ))
      )}
    </Screen>
  );
}
