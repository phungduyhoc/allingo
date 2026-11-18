import * as React from 'react';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'use-intl';
import { unwrap } from '@allingo/api-client';
import type { SrsCard } from '@allingo/schemas';
import { useSession } from '@/session';
import { cardFaces } from '@/srs';
import { Body, Button, Card, ErrorText, Loading, Screen, Title } from '@/ui';

/**
 * Ôn từ FSRS: thẻ đến hạn (GET /me/srs/due) → lật → Again/Hard/Good/Easy. Mỗi lượt chấm vào hàng đợi ngoại tuyến với `reviewed_at`
 * (khoá idempotent của server) rồi gửi ngay nếu có mạng – mất mạng vẫn ôn tiếp, đồng bộ sau.
 */
export default function ReviewScreen() {
  const t = useTranslations('mobile.review');
  const { api, program, queue, pending, refreshPending, locale } = useSession();
  const due = useQuery({
    queryKey: ['srs-due', program],
    queryFn: async () =>
      (
        unwrap(await api.GET('/me/srs/due', { params: { query: { program, limit: 30 } } })) as unknown as {
          data: SrsCard[];
        }
      ).data,
  });
  const [index, setIndex] = React.useState(0);
  const [shown, setShown] = React.useState(false);
  const cards = due.data ?? [];
  const card = cards[index];

  const rate = async (rating: 1 | 2 | 3 | 4) => {
    if (!card) return;
    await queue.enqueue({
      kind: 'srs_review',
      id: `${card.id}:${Date.now()}`,
      createdAt: new Date().toISOString(),
      payload: {
        reviews: [{ card_id: card.id, rating, reviewed_at: new Date().toISOString(), review_mode: 'flashcard' }],
      },
    });
    setShown(false);
    setIndex((i) => i + 1);
    await queue.flush().catch(() => undefined);
    await refreshPending();
  };

  return (
    <Screen>
      <Title>{t('title')}</Title>
      {pending > 0 ? <Body muted>{t('queued', { count: pending })}</Body> : null}
      {due.isPending ? (
        <Loading />
      ) : due.isError ? (
        <ErrorText>{t('error')}</ErrorText>
      ) : !card ? (
        <Card>
          <Body>{t('done')}</Body>
          <Button
            variant="outline"
            label={t('reload')}
            onPress={() => {
              setIndex(0);
              void due.refetch();
            }}
          />
        </Card>
      ) : (
        <>
          <Body muted>{t('progress', { n: index + 1, total: cards.length })}</Body>
          <Card>
            <Body style={{ fontSize: 26, fontWeight: '700', textAlign: 'center' }}>
              {cardFaces(card, locale).front}
            </Body>
            {shown
              ? cardFaces(card, locale).back.map((line, i) => (
                  <Body key={i} style={{ textAlign: 'center' }}>
                    {line}
                  </Body>
                ))
              : null}
          </Card>
          {!shown ? (
            <Button label={t('show')} onPress={() => setShown(true)} testID="show" />
          ) : (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {([1, 2, 3, 4] as const).map((r) => (
                <View key={r} style={{ flex: 1 }}>
                  <Button
                    variant={r === 3 ? 'primary' : 'outline'}
                    label={t(`rating${r}`)}
                    onPress={() => void rate(r)}
                    testID={`rate-${r}`}
                  />
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </Screen>
  );
}
