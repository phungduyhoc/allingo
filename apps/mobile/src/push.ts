import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { AppLocale } from '@allingo/i18n';

/**
 * Đợt 6 (S216) – thông báo đẩy trên app qua Expo: xin quyền → `getExpoPushTokenAsync({ projectId })` (cần EAS projectId) →
 * `POST /me/push-tokens`; đăng xuất → `DELETE /me/push-tokens/{id}`. Bấm thông báo → màn hình tương ứng (`data.url` là đường
 * dẫn web) qua `pushTargetRoute`. Không gửi token ra log.
 */
export type PushRegisterResult = 'registered' | 'denied' | 'unsupported' | 'no_project' | 'failed';

/** Phần API cần dùng (dễ giả lập trong test) */
export interface PushApi {
  register(body: {
    token: string;
    platform: 'ios' | 'android';
    app_version?: string;
    locale?: AppLocale;
  }): Promise<{ id: string } | null>;
  unregister(id: string): Promise<void>;
}

const KEY = 'allingo.push.tokenId';

export function easProjectId(): string | null {
  const extra = (Constants.expoConfig?.extra ?? {}) as { eas?: { projectId?: string } };
  return (
    extra.eas?.projectId ??
    (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId ??
    null
  );
}

/** Hiện thông báo cả khi app đang mở (banner + âm thanh), không đổi badge */
export function configureForegroundPush(): void {
  Notifications.setNotificationHandler({
    handleNotification: () =>
      Promise.resolve({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

export async function pushPermission(): Promise<'granted' | 'denied' | 'undetermined'> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

/**
 * Đăng ký thiết bị. `ask = false`: chỉ đăng ký khi đã có quyền (mở app sau đăng nhập – không hỏi bất ngờ);
 * `ask = true`: người dùng bấm "Bật thông báo" → hỏi quyền hệ thống.
 */
export async function registerPush(
  api: PushApi,
  opts: { ask: boolean; locale: AppLocale },
): Promise<PushRegisterResult> {
  if (!Device.isDevice) return 'unsupported';
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) {
    if (!opts.ask || !perm.canAskAgain) return 'denied';
    perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) return 'denied';
  }
  const projectId = easProjectId();
  if (!projectId) return 'no_project';
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Allingo',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    const r = await api.register({
      token,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      app_version: Constants.expoConfig?.version,
      locale: opts.locale,
    });
    if (!r) return 'failed';
    await AsyncStorage.setItem(KEY, r.id);
    return 'registered';
  } catch {
    return 'failed';
  }
}

/** Đăng xuất / tắt: xoá đăng ký phía server (lỗi mạng bỏ qua – token sẽ chuyển chủ hoặc bị xoá khi Expo báo hết hạn) */
export async function unregisterPush(api: PushApi): Promise<void> {
  const id = await AsyncStorage.getItem(KEY);
  if (!id) return;
  await api.unregister(id).catch(() => undefined);
  await AsyncStorage.removeItem(KEY);
}

export async function isPushRegistered(): Promise<boolean> {
  return !!(await AsyncStorage.getItem(KEY));
}

/**
 * Đường dẫn web trong thông báo (`/vi/toeic/plan`, `/toeic/vocab/review`…) → màn hình app; không có màn tương ứng → null
 * (app mở trang web).
 */
export function pushTargetRoute(url: unknown): string | null {
  if (typeof url !== 'string' || !url.startsWith('/')) return null;
  const path =
    url
      .replace(/^\/(vi|en|ja|ko|th)(?=\/|$)/, '')
      .replace(/^\/(toeic|ielts|jlpt|hsk)(?=\/|$)/, '')
      .split(/[?#]/)[0] ?? '';
  if (path === '' || path === '/' || /^\/(dashboard|today|plan)\b/.test(path)) return '/(tabs)';
  if (/^\/vocab\/review\b/.test(path) || /^\/flashcards\b/.test(path)) return '/(tabs)/review';
  if (/^\/(practice|test-sets)\b/.test(path)) return '/(tabs)/practice';
  if (/^\/speaking\b/.test(path)) return '/(tabs)/speaking';
  if (/^\/(account|settings|notifications)\b/.test(path)) return '/(tabs)/account';
  // v1.2 – R1 (ADR-0055): app không dẫn ra trang mua (bảng giá/checkout trên web) – mở tab Tài khoản (thông báo năm ra mắt)
  if (/^\/(pricing|checkout)\b/.test(path)) return '/(tabs)/account';
  const result = /^\/attempts\/([0-9a-f-]{36})\/(result|review)\b/.exec(path);
  if (result) return `/result/${result[1]}`;
  return null;
}
