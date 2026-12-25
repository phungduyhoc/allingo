import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { isPushRegistered, pushTargetRoute, registerPush, unregisterPush, type PushApi } from '../src/push';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '0.1.0', extra: { eas: { projectId: 'proj-123' } } } },
}));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  setNotificationHandler: jest.fn(),
  AndroidImportance: { HIGH: 4 },
}));

const N = Notifications as jest.Mocked<typeof Notifications>;
const perm = (granted: boolean, canAskAgain = true) =>
  ({
    granted,
    canAskAgain,
    status: granted ? 'granted' : 'undetermined',
    expires: 'never',
  }) as unknown as Notifications.NotificationPermissionsStatus;

function fakeApi(): PushApi & { calls: unknown[]; removed: string[] } {
  const calls: unknown[] = [];
  const removed: string[] = [];
  return {
    calls,
    removed,
    register: async (body) => {
      calls.push(body);
      return { id: '11111111-1111-4111-8111-111111111111' };
    },
    unregister: async (id) => {
      removed.push(id);
    },
  };
}

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  N.getExpoPushTokenAsync.mockResolvedValue({ type: 'expo', data: 'ExponentPushToken[abcdefghijklmnop]' });
});

describe('Đợt 6 – push app mobile', () => {
  it('đã có quyền → lấy token theo projectId EAS, đăng ký kèm nền tảng/phiên bản/ngôn ngữ, lưu id để huỷ khi đăng xuất', async () => {
    N.getPermissionsAsync.mockResolvedValue(perm(true));
    const api = fakeApi();
    expect(await registerPush(api, { ask: false, locale: 'vi' })).toBe('registered');
    expect(N.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'proj-123' });
    expect(api.calls[0]).toMatchObject({
      token: 'ExponentPushToken[abcdefghijklmnop]',
      app_version: '0.1.0',
      locale: 'vi',
    });
    expect(['ios', 'android']).toContain((api.calls[0] as { platform: string }).platform);
    expect(await isPushRegistered()).toBe(true);
    await unregisterPush(api);
    expect(api.removed).toEqual(['11111111-1111-4111-8111-111111111111']);
    expect(await isPushRegistered()).toBe(false);
  });

  it('chưa có quyền: tự đăng ký lúc mở app không hỏi (denied); bấm "Bật" mới hỏi quyền hệ thống', async () => {
    N.getPermissionsAsync.mockResolvedValue(perm(false));
    const api = fakeApi();
    expect(await registerPush(api, { ask: false, locale: 'vi' })).toBe('denied');
    expect(N.requestPermissionsAsync).not.toHaveBeenCalled();
    N.requestPermissionsAsync.mockResolvedValue(perm(true));
    expect(await registerPush(api, { ask: true, locale: 'en' })).toBe('registered');
    expect(N.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    N.getPermissionsAsync.mockResolvedValue(perm(false, false));
    expect(await registerPush(fakeApi(), { ask: true, locale: 'vi' })).toBe('denied');
  });

  it('API lỗi → failed, không lưu id', async () => {
    N.getPermissionsAsync.mockResolvedValue(perm(true));
    const api: PushApi = { register: async () => null, unregister: async () => undefined };
    expect(await registerPush(api, { ask: false, locale: 'vi' })).toBe('failed');
    expect(await isPushRegistered()).toBe(false);
  });

  it('đường dẫn web trong thông báo → màn hình app (không có màn tương ứng → null, app mở web)', () => {
    expect(pushTargetRoute('/vi/toeic/plan')).toBe('/(tabs)');
    expect(pushTargetRoute('/toeic/dashboard')).toBe('/(tabs)');
    expect(pushTargetRoute('/en/ielts/vocab/review?due=1')).toBe('/(tabs)/review');
    expect(pushTargetRoute('/vi/toeic/practice')).toBe('/(tabs)/practice');
    expect(pushTargetRoute('/vi/attempts/0f8fad5b-d9cb-469f-a165-70867728950e/result')).toBe(
      '/result/0f8fad5b-d9cb-469f-a165-70867728950e',
    );
    expect(pushTargetRoute('/vi/account/billing')).toBe('/(tabs)/account');
    // v1.2 – R1: thông báo dẫn tới trang mua → tab Tài khoản (không mở web để mua)
    expect(pushTargetRoute('/vi/pricing')).toBe('/(tabs)/account');
    expect(pushTargetRoute('/checkout?price_id=1')).toBe('/(tabs)/account');
    expect(pushTargetRoute('/vi/blog/meo-lam-part-5')).toBeNull();
    expect(pushTargetRoute('https://evil.example')).toBeNull();
    expect(pushTargetRoute(undefined)).toBeNull();
  });
});
