import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useTranslations } from 'use-intl';
import { ApiError, unwrap } from '@allingo/api-client';
import { pickLocalized, type TestSetSummary } from '@allingo/schemas';
import { useSession } from '@/session';
import { Body, Button, Card, ErrorText, Loading, Screen, Title } from '@/ui';

/** Luyện tập: đề luyện theo Part / đề mini (GET /programs/{p}/test-sets) → POST /attempts (practice, Idempotency-Key) */
export default function PracticeScreen() {
  const t = useTranslations('mobile.practice');
  const { api, program, locale } = useSession();
  const router = useRouter();
  const [starting, setStarting] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const sets = useQuery({
    queryKey: ['test-sets', program],
    queryFn: async () =>
      (
        unwrap(
          await api.GET('/programs/{program}/test-sets', { params: { path: { program }, query: {} } }),
        ) as unknown as { data: TestSetSummary[] }
      ).data.filter((s) => s.kind === 'part_drill' || s.kind === 'mini'),
  });

  const start = async (set: TestSetSummary) => {
    setStarting(set.id);
    setError(null);
    try {
      const a = unwrap(
        await api.POST('/attempts', {
          params: { header: { 'Idempotency-Key': `${set.id}:${Date.now()}` } },
          body: { program, mode: 'practice', test_set_id: set.id } as never,
        }),
      ) as unknown as { id: string };
      router.push(`/attempt/${a.id}`);
    } catch (err) {
      setError(
        err instanceof ApiError && (err.code === 'quota_exceeded' || err.code === 'forbidden')
          ? t('locked')
          : t('error'),
      );
    } finally {
      setStarting(null);
    }
  };

  return (
    <Screen>
      <Title>{t('title')}</Title>
      <Body muted>{t('subtitle')}</Body>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {sets.isPending ? (
        <Loading />
      ) : sets.isError ? (
        <ErrorText>{t('error')}</ErrorText>
      ) : sets.data.length === 0 ? (
        <Body muted>{t('empty')}</Body>
      ) : (
        sets.data.map((set) => (
          <Card key={set.id}>
            <Body style={{ fontWeight: '600' }}>{pickLocalized(set.title, locale)}</Body>
            <Body muted>
              {t('meta', { count: set.question_count, minutes: Math.round((set.duration_sec ?? 0) / 60) })}
            </Body>
            <Button
              label={t('start')}
              busy={starting === set.id}
              disabled={!!starting || set.locked}
              onPress={() => void start(set)}
              testID={`start-${set.code}`}
            />
          </Card>
        ))
      )}
    </Screen>
  );
}
