import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { registerNewUser } from './billing-helpers';
import { freshGuestStorage, REAL } from './helpers';

/**
 * Đợt 5 – Cài đặt → Tích hợp (mock): kết nối Google Calendar (authorize → route callback web /api/integrations/google-calendar/
 * callback → trang nhận code, gửi lên API, xoá query) → đồng bộ ngay → ngắt kết nối có xác nhận; state sai → thông báo lỗi.
 * OAuth/đồng bộ thật (state JWT, token mã hoá, chênh lệch sự kiện) kiểm ở integration test d5-google-calendar.
 */
async function expectAccessible(page: Page, label: string): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).slice(0, 5).join(' | ')}`), `${label}: axe serious/critical`).toEqual([]);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `${label}: tràn ngang`).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  await freshGuestStorage(page);
});

test('Google Calendar: kết nối qua callback → đồng bộ ngay → ngắt kết nối', async ({ page }) => {
  test.skip(REAL, 'OAuth Google thật không chạy trong E2E – luồng API kiểm ở integration test d5-google-calendar');
  await registerNewUser(page, 'gcal');
  await page.goto('/vi/settings');
  await page.getByTestId('settings-integrations-link').click();
  await expect(page).toHaveURL(/\/vi\/settings\/integrations$/);
  const card = page.getByTestId('gcal-card');
  await expect(card).toHaveAttribute('data-connected', 'false');
  await expect(page.getByTestId('gcal-mock')).toBeVisible();
  await expectAccessible(page, 'tích hợp – chưa kết nối');

  await page.getByTestId('gcal-connect').click();
  // authorize → /api/…/callback (route web) → /vi/settings/integrations?gcal_code=… → POST → query bị xoá
  await expect(card).toHaveAttribute('data-connected', 'true');
  await expect(page).toHaveURL(/\/vi\/settings\/integrations$/);
  await expect(page.getByTestId('gcal-status')).toHaveText('Đã kết nối');
  await expect(page.getByTestId('gcal-events')).toContainText('7 ngày');
  await expectAccessible(page, 'tích hợp – đã kết nối');

  await page.getByTestId('gcal-sync').click();
  await expect(page.getByText('Đã đồng bộ lịch học.')).toBeVisible();

  await page.getByTestId('gcal-disconnect').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByTestId('gcal-disconnect-confirm').click();
  await expect(card).toHaveAttribute('data-connected', 'false');
  await expect(page.getByText('Đã ngắt kết nối và xoá lịch Allingo.')).toBeVisible();
});

test('Google Calendar: state không khớp / người dùng huỷ trên Google → báo lỗi, không kết nối', async ({ page }) => {
  test.skip(REAL, 'Giả lập OAuth');
  await registerNewUser(page, 'gcal-bad');
  await page.goto('/api/integrations/google-calendar/callback?code=mock_web&state=not-mine');
  await expect(page).toHaveURL(/\/vi\/settings\/integrations$/);
  await expect(page.getByTestId('gcal-error')).toContainText('Phiên kết nối đã hết hạn');
  await expect(page.getByTestId('gcal-card')).toHaveAttribute('data-connected', 'false');

  await page.goto('/api/integrations/google-calendar/callback?error=access_denied');
  await expect(page.getByTestId('gcal-error')).toContainText('Bạn đã huỷ cấp quyền trên Google.');
});
