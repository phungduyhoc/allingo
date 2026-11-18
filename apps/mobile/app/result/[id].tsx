import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslations } from 'use-intl';
import { unwrap } from '@allingo/api-client';
import type { AttemptResult, AttemptReview } from '@allingo/schemas';
import { useSession } from '@/session';
import { mcqOf } from '@/question-view';
import { Body, Button, Card, colors, ErrorText, Loading, Screen, Title } from '@/ui';

/** Kết quả + xem lại từng câu (đáp án của bạn, đáp án đúng) – GET /attempts/{id}/result + /review */
export default function ResultScreen() {
  const t = useTranslations('mobile.result');
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useSession();
  const router = useRouter();
  const result = useQuery({
    queryKey: ['result', id],
    queryFn: async () =>
      unwrap(
        await api.GET('/attempts/{attemptId}/result', { params: { path: { attemptId: id } } }),
      ) as unknown as AttemptResult,
  });
  const review = useQuery({
    queryKey: ['review', id],
    queryFn: async () =>
      unwrap(
        await api.GET('/attempts/{attemptId}/review', { params: { path: { attemptId: id } } }),
      ) as unknown as AttemptReview,
  });
  if (result.isPending) return <Loading />;
  if (result.isError)
    return (
      <Screen>
        <ErrorText>{t('error')}</ErrorText>
      </Screen>
    );
  const items = review.data?.items ?? [];
  const correct = items.filter((i) => i.is_correct).length;
  return (
    <Screen>
      <Title>{t('title')}</Title>
      <Card>
        <Body style={{ fontWeight: '700', fontSize: 18 }}>{t('score', { correct, total: items.length })}</Body>
        {result.data.scaled_score !== null ? (
          <Body muted>{t('scaled', { score: result.data.scaled_score })}</Body>
        ) : null}
        {result.data.xp_earned ? <Body muted>{t('xp', { xp: result.data.xp_earned })}</Body> : null}
      </Card>
      {items.map((it, i) => {
        const mcq = mcqOf(it.question);
        const yours = (it.your_answer as { selected?: string } | null)?.selected ?? '—';
        const right = (it.correct_answer as { selected?: string } | null)?.selected ?? '—';
        return (
          <Card key={it.question.question_version_id}>
            <Body style={{ fontWeight: '600', color: it.is_correct ? colors.success : colors.danger }}>
              {t('item', { n: i + 1, yours, right })}
            </Body>
            {mcq?.stem ? <Body muted>{mcq.stem}</Body> : null}
          </Card>
        );
      })}
      <Button label={t('back')} onPress={() => router.replace('/practice')} />
    </Screen>
  );
}
