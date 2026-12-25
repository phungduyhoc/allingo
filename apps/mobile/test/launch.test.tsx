import { render, screen } from '@testing-library/react-native';
import { IntlProvider } from 'use-intl';
import { messages } from '@allingo/i18n';
import { formatLaunchDate, launchInfoOf, LaunchNotice } from '../src/launch';

const ENDS = '2027-11-30T23:59:59+07:00';
const NOW = Date.parse('2026-11-20T10:00:00+07:00');

const wrap = (ui: React.ReactElement, locale: 'vi' | 'en' = 'vi') =>
  render(
    <IntlProvider locale={locale} messages={messages[locale]} timeZone="Asia/Ho_Chi_Minh">
      {ui}
    </IntlProvider>,
  );

describe('v1.2 – R1: năm ra mắt trên app (ADR-0055)', () => {
  it('launchInfoOf: entitlements thắng cờ công khai; cờ tắt / đã qua mốc → không còn năm ra mắt', () => {
    expect(launchInfoOf({ launch_ends_at: ENDS }, null, NOW)).toEqual({ active: true, endsAt: ENDS });
    expect(launchInfoOf(null, { flags: { 'ff.billing.launch_access': true }, launch_access_ends_at: ENDS }, NOW)).toEqual({ active: true, endsAt: ENDS });
    expect(launchInfoOf({ launch_ends_at: null }, { flags: { 'ff.billing.launch_access': false } }, NOW)).toEqual({ active: false, endsAt: null });
    expect(launchInfoOf({ launch_ends_at: ENDS }, null, Date.parse('2027-12-01T00:00:00+07:00'))).toEqual({ active: false, endsAt: null });
    // Cờ bật nhưng API cũ chưa có mốc → vẫn năm ra mắt, câu không có ngày
    expect(launchInfoOf(undefined, { flags: { 'ff.billing.launch_access': true } }, NOW)).toEqual({ active: true, endsAt: null });
  });

  it('formatLaunchDate: theo ngôn ngữ, giờ Việt Nam; ISO hỏng → null', () => {
    expect(formatLaunchDate(ENDS, 'vi')).toContain('2027');
    expect(formatLaunchDate(ENDS, 'en')).toBe('30 November 2027');
    expect(formatLaunchDate('x', 'vi')).toBeNull();
    expect(formatLaunchDate(null, 'en')).toBeNull();
  });

  it('LaunchNotice: "Năm ra mắt – miễn phí đến <ngày>", không có nút mua; ngoài năm ra mắt → không hiện', async () => {
    const { rerender } = await wrap(<LaunchNotice info={{ active: true, endsAt: ENDS }} locale="vi" />);
    expect(screen.getByTestId('launch-notice')).toBeTruthy();
    expect(screen.getByText(/^Năm ra mắt – miễn phí đến .*2027$/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/Xem gói|Mua gói/)).toBeNull();
    await rerender(
      <IntlProvider locale="en" messages={messages.en} timeZone="Asia/Ho_Chi_Minh">
        <LaunchNotice info={{ active: true, endsAt: ENDS }} locale="en" />
      </IntlProvider>,
    );
    expect(screen.getByText('Launch year – free until 30 November 2027')).toBeTruthy();
    await rerender(
      <IntlProvider locale="en" messages={messages.en} timeZone="Asia/Ho_Chi_Minh">
        <LaunchNotice info={{ active: false, endsAt: null }} locale="en" />
      </IntlProvider>,
    );
    expect(screen.queryByTestId('launch-notice')).toBeNull();
  });
});
