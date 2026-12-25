import { Redirect, Tabs } from 'expo-router';
import { useTranslations } from 'use-intl';
import { useSession } from '@/session';
import { colors, Loading } from '@/ui';

/** Năm tab chính; chưa đăng nhập → màn đăng nhập */
export default function TabsLayout() {
  const t = useTranslations('mobile.tabs');
  const { status } = useSession();
  if (status === 'loading') return <Loading />;
  if (status === 'signedOut') return <Redirect href="/login" />;
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.navy }}>
      <Tabs.Screen name="index" options={{ title: t('today') }} />
      <Tabs.Screen name="practice" options={{ title: t('practice') }} />
      <Tabs.Screen name="review" options={{ title: t('review') }} />
      <Tabs.Screen name="speaking" options={{ title: t('speaking') }} />
      <Tabs.Screen name="account" options={{ title: t('account') }} />
    </Tabs>
  );
}
