import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'use-intl';
import { unwrap } from '@allingo/api-client';
import { pickLocalized, type PlanToday } from '@allingo/schemas';
import { useSession } from '@/session';
import { Body, Card, ErrorText, Loading, Screen, Title } from '@/ui';

/** Hôm nay: chuỗi ngày học, phút còn lại, việc của lộ trình (GET /me/plan/today) */
export default function TodayScreen() {
  const t = useTranslations('mobile.today');
  const { api, program, user, locale } = useSession();
  const today = useQuery({
    queryKey: ['plan-today', program],
    queryFn: async () =>
      unwrap(await api.GET('/me/plan/today', { params: { query: { program } } })) as unknown as PlanToday,
  });
  const tasks = today.data ? [...today.data.overdue, ...today.data.tasks] : [];
  const left = tasks.filter((x) => x.status === 'pending').reduce((a, x) => a + x.est_minutes, 0);
  return (
    <Screen>
      <Title>{t('title', { name: user?.display_name ?? '' })}</Title>
      {today.isPending ? (
        <Loading />
      ) : today.isError ? (
        <ErrorText>{t('error')}</ErrorText>
      ) : (
        <>
          <Card>
            <Body>{t('streak', { days: today.data.streak.current })}</Body>
            <Body muted>{t('minutesLeft', { minutes: left })}</Body>
          </Card>
          {!today.data.plan_id ? <Body muted>{t('noPlan')}</Body> : null}
          {tasks.map((task) => (
            <Card key={task.id}>
              <Body style={{ fontWeight: '600' }}>{pickLocalized(task.title, locale)}</Body>
              <Body muted>{t('task', { minutes: task.est_minutes, status: task.status })}</Body>
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}
