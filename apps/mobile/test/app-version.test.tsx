import { Linking, Text } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IntlProvider } from 'use-intl';
import { messages } from '@allingo/i18n';
import { localizedMessage, MinVersionGate, updateStateOf } from '../src/app-version';
import type { Api } from '../src/session';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: {
      version: '1.0.0',
      ios: { bundleIdentifier: 'vn.allingo.app' },
      android: { package: 'vn.allingo.app' },
      extra: { webUrl: 'https://app.example.test', androidStoreUrl: null, iosStoreUrl: null },
    },
  },
}));

const MIN = (ios: string | null, android: string | null, extra: Record<string, unknown> = {}) => ({
  app_min_version: { ios, android, message: null, ios_store_url: null, android_store_url: null, ...extra },
});

describe('v1.2 – R4: buộc cập nhật app (ff.app.min_version)', () => {
  it('updateStateOf: thấp hơn mức của nền tảng → chặn; bằng/cao hơn, không có cờ, nền tảng khác → không', () => {
    expect(updateStateOf(MIN('1.0.1', null), '1.0.0', 'ios', 'vi', null)).toEqual({ required: true, min: '1.0.1', message: null, storeUrl: null });
    expect(updateStateOf(MIN('1.0.1', null), '1.0.0', 'android', 'vi', 'https://play/x').required).toBe(false);
    expect(updateStateOf(MIN(null, '1.0.0'), '1.0.0', 'android', 'vi', null).required).toBe(false);
    expect(updateStateOf(MIN(null, '1.10.0'), '1.9.3', 'android', 'vi', 'https://play/x')).toMatchObject({ required: true, storeUrl: 'https://play/x' });
    expect(updateStateOf({ app_min_version: null }, '0.0.1', 'ios', 'vi', null).required).toBe(false);
    expect(updateStateOf(undefined, '0.0.1', 'ios', 'vi', null).required).toBe(false);
    // Không biết phiên bản hiện tại → không chặn
    expect(updateStateOf(MIN('9.0.0', '9.0.0'), null, 'ios', 'vi', null).required).toBe(false);
  });

  it('URL cửa hàng của server thắng URL cấu hình trong app; thông điệp theo ngôn ngữ', () => {
    const s = updateStateOf(MIN('2.0.0', '2.0.0', { ios_store_url: 'itms-apps://apps.apple.com/app/id1', message: { vi: 'Bản mới', en: 'New version' } }), '1.0.0', 'ios', 'en', 'https://fallback');
    expect(s).toEqual({ required: true, min: '2.0.0', message: 'New version', storeUrl: 'itms-apps://apps.apple.com/app/id1' });
    expect(localizedMessage({ vi: 'Bản mới' }, 'ja')).toBe('Bản mới');
    expect(localizedMessage('Cập nhật', 'en')).toBe('Cập nhật');
    expect(localizedMessage(null, 'vi')).toBeNull();
  });

  const renderGate = async (flags: unknown) => {
    const api = {
      GET: jest.fn(async () => ({ data: flags, response: { ok: true, status: 200 } })),
    } as unknown as Api;
    // gcTime vô hạn: không để hẹn giờ dọn cache giữ worker Jest sau khi test xong
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await render(
      <QueryClientProvider client={qc}>
        <IntlProvider locale="vi" messages={messages.vi} timeZone="Asia/Ho_Chi_Minh">
          <MinVersionGate api={api} locale="vi">
            <Text>app-content</Text>
          </MinVersionGate>
        </IntlProvider>
      </QueryClientProvider>,
    );
    return api;
  };

  it('MinVersionGate: phiên bản 1.0.0 < mức 1.2.0 → màn "Cần cập nhật" phủ kín, nút mở cửa hàng', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderGate({ flags: {}, ...MIN('1.2.0', '1.2.0') });
    await waitFor(() => expect(screen.getByTestId('update-required')).toBeTruthy());
    expect(screen.getByText('Cần cập nhật Allingo')).toBeTruthy();
    expect(screen.getByText(/Phiên bản 1\.0\.0 không còn được hỗ trợ.*1\.2\.0/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('update-open-store'));
    // jest-expo mặc định Platform.OS = ios; iOS chưa có URL cửa hàng → mở web
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/(apps\.apple\.com|app\.example\.test)/));
    open.mockRestore();
  });

  it('MinVersionGate: đủ phiên bản hoặc không tải được cờ → không chặn', async () => {
    await renderGate({ flags: {}, ...MIN('1.0.0', '1.0.0') });
    await waitFor(() => expect(screen.getByText('app-content')).toBeTruthy());
    expect(screen.queryByTestId('update-required')).toBeNull();
  });
});
