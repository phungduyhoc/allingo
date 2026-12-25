import * as React from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslations } from 'use-intl';
import { unwrap } from '@allingo/api-client';
import type { Attempt } from '@allingo/schemas';
import { useSession } from '@/session';
import { QuestionView } from '@/question-view';
import { Body, Button, ErrorText, Loading, Screen, Title } from '@/ui';

type Feedback = Record<string, { is_correct: boolean | null; correct_answer?: unknown }>;

/**
 * Làm bài (chế độ luyện tập): từng câu, lưu đáp án qua PUT /attempts/{id}/answers – mất mạng → hàng đợi ngoại tuyến (gửi lại khi có
 * mạng, idempotent); phản hồi đúng/sai theo `feedback`; nộp → kết quả.
 */
export default function AttemptScreen() {
  const t = useTranslations('mobile.attempt');
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api, queue, refreshPending } = useSession();
  const router = useRouter();
  const [index, setIndex] = React.useState(0);
  const [answers, setAnswers] = React.useState<Record<string, string>>({});
  const [feedback, setFeedback] = React.useState<Feedback>({});
  const [offline, setOffline] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const attempt = useQuery({
    queryKey: ['attempt', id],
    queryFn: async () =>
      unwrap(await api.GET('/attempts/{attemptId}', { params: { path: { attemptId: id } } })) as unknown as Attempt,
  });

  const questions = attempt.data?.questions ?? [];
  const q = questions[index];

  const select = async (key: string) => {
    if (!q) return;
    setAnswers((a) => ({ ...a, [q.question_version_id]: key }));
    const payload = {
      answers: [{ question_version_id: q.question_version_id, answer: { type: 'mcq_single', selected: key } }],
    };
    try {
      const res = await api.PUT('/attempts/{attemptId}/answers', {
        params: { path: { attemptId: id } },
        body: payload as never,
      });
      if (res.response.status >= 500 || res.response.status === 0) throw new Error('retry');
      const body = (res.data ?? {}) as { feedback?: Feedback };
      if (body.feedback) setFeedback((f) => ({ ...f, ...body.feedback }));
      setOffline(false);
    } catch {
      await queue.enqueue({
        kind: 'attempt_answers',
        id: `${id}:${Date.now()}`,
        createdAt: new Date().toISOString(),
        payload: { attemptId: id, answers: payload.answers },
      });
      await refreshPending();
      setOffline(true);
    }
  };

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await queue.flush();
      unwrap(await api.POST('/attempts/{attemptId}/submit', { params: { path: { attemptId: id } } }));
      router.replace(`/result/${id}`);
    } catch {
      setError(t('submitFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  if (attempt.isPending) return <Loading />;
  if (attempt.isError || !q)
    return (
      <Screen>
        <ErrorText>{t('loadFailed')}</ErrorText>
      </Screen>
    );
  return (
    <Screen>
      <Title>{t('question', { n: index + 1, total: questions.length })}</Title>
      {offline ? <Body muted>{t('savedOffline')}</Body> : null}
      <QuestionView
        q={q}
        selected={answers[q.question_version_id] ?? null}
        feedback={feedback[q.question_version_id] ?? null}
        onSelect={(k) => void select(k)}
      />
      {error ? <ErrorText>{error}</ErrorText> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button
            variant="outline"
            label={t('prev')}
            disabled={index === 0}
            onPress={() => setIndex((i) => Math.max(0, i - 1))}
          />
        </View>
        <View style={{ flex: 1 }}>
          {index < questions.length - 1 ? (
            <Button label={t('next')} onPress={() => setIndex((i) => i + 1)} testID="next" />
          ) : (
            <Button
              variant="gold"
              label={t('submit')}
              busy={submitting}
              onPress={() => void submit()}
              testID="submit"
            />
          )}
        </View>
      </View>
    </Screen>
  );
}
