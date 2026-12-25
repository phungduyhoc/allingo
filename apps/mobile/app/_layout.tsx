import * as React from 'react';
import * as Notifications from 'expo-notifications';
import { Linking } from 'react-native';
import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { WEB_URL } from '@/config';
import { configureForegroundPush, pushTargetRoute } from '@/push';
import { MinVersionGate } from '@/app-version';
import { SessionProvider, useSession } from '@/session';

configureForegroundPush();

/** Đợt 6 (S216): bấm thông báo đẩy → màn hình app tương ứng; không có màn hình → mở trang web */
function usePushNavigation() {
  React.useEffect(() => {
    const open = (r: Notifications.NotificationResponse | null) => {
      const url = (r?.notification.request.content.data as { url?: unknown } | undefined)?.url;
      if (url === undefined) return;
      const route = pushTargetRoute(url);
      if (route) router.push(route);
      else if (typeof url === 'string' && url.startsWith('/')) void Linking.openURL(`${WEB_URL}${url}`);
    };
    // App mở từ thông báo khi đang tắt
    void Notifications.getLastNotificationResponseAsync().then(open);
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);
}

/** v1.2 – R4: phiên bản app thấp hơn `ff.app.min_version` → màn "Cần cập nhật" thay toàn bộ điều hướng */
function GatedStack() {
  const { api, locale } = useSession();
  return (
    <MinVersionGate api={api} locale={locale}>
      <Stack screenOptions={{ headerShown: false }} />
    </MinVersionGate>
  );
}

/** Gốc app: phiên (token bearer, API, i18n, hàng đợi ngoại tuyến) + điều hướng ngăn xếp + điều hướng từ thông báo */
export default function RootLayout() {
  usePushNavigation();
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="dark" />
        <GatedStack />
      </SessionProvider>
    </SafeAreaProvider>
  );
}
