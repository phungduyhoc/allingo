import { appPathForLink } from '../src/deep-link';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0', extra: {} } } }));
jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-notifications', () => ({ setNotificationHandler: jest.fn() }));

describe('v1.2 – R4: Universal Links / App Links → màn hình app (+native-intent)', () => {
  it('đường dẫn web có locale + chương trình → tab/màn tương ứng (nhóm (tabs) không nằm trong URL)', () => {
    expect(appPathForLink('https://app.example.vn/vi/toeic/dashboard')).toBe('/');
    expect(appPathForLink('https://app.example.vn/en/ielts/practice?x=1')).toBe('/practice');
    expect(appPathForLink('https://app.example.vn/vi/toeic/vocab/review')).toBe('/review');
    expect(appPathForLink('https://app.example.vn/vi/jlpt/speaking')).toBe('/speaking');
    expect(appPathForLink('https://app.example.vn/vi/attempts/00000000-0000-4000-8000-0000000000ab/review')).toBe('/result/00000000-0000-4000-8000-0000000000ab');
  });

  it('đường dẫn không có màn tương ứng → trang đầu; liên kết scheme riêng/dev client giữ nguyên', () => {
    expect(appPathForLink('https://app.example.vn/vi/blog/abc')).toBe('/');
    expect(appPathForLink('allingo://result/abc')).toBe('allingo://result/abc');
    expect(appPathForLink('exp+allingo://expo-development-client/?url=http%3A%2F%2F10.0.2.2%3A8081')).toBe('exp+allingo://expo-development-client/?url=http%3A%2F%2F10.0.2.2%3A8081');
    expect(appPathForLink('/login')).toBe('/login');
  });
});
