import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, loginViaUi } from './billing-helpers';
import { freshGuestStorage, REAL } from './helpers';

/**
 * Đợt 1 – admin "Gói & giá" (mock): đổi giá ngay (lý do bắt buộc) → hẹn giờ giá mới → sửa hạn mức Free → sửa bảng credit tác vụ AI.
 * Quy tắc phía server (đóng giá cũ, một transaction, xoá cache) kiểm ở integration test d1-admin-plans.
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

/** `datetime-local` theo giờ VN, n ngày sau */
const vnLocal = (days: number) => new Date(Date.now() + days * 86_400_000 + 7 * 3_600_000).toISOString().slice(0, 16);

test.beforeEach(async ({ page }) => {
  await freshGuestStorage(page);
});

test('admin gói & giá: đổi giá (lý do bắt buộc) → hẹn giờ → hạn mức Free → bảng credit', async ({ page }) => {
  test.skip(REAL, 'DB dùng chung – sửa giá/hạn mức thật kiểm ở integration test d1-admin-plans');
  test.setTimeout(120_000);
  await loginViaUi(page, ADMIN.email, ADMIN.password);
  await page.goto('/vi/admin/billing/plans');
  await expect(page.getByTestId('admin-billing')).toHaveAttribute('data-tab', 'plans');
  await expect(page.getByTestId('admin-plans')).toBeVisible();
  const row = page.locator('[data-testid="plan-row"][data-code="toeic_pro_monthly"]');
  await expect(row.getByTestId('plan-price')).toContainText('199.000');
  await expectAccessible(page, 'gói & giá');

  // Đổi giá ngay: nút lưu khoá tới khi có lý do
  await row.getByTestId('plan-edit').click();
  await page.getByTestId('plan-amount').fill('179000');
  await expect(page.getByTestId('plan-save')).toBeDisabled();
  await page.getByTestId('plan-reason').fill('Giảm giá thử nghiệm');
  await page.getByTestId('plan-save').click();
  await expect(page.getByText('Đã lưu cấu hình')).toBeVisible();
  await expect(row.getByTestId('plan-price')).toContainText('179.000');

  // Hẹn giờ giá mới
  await row.getByTestId('plan-edit').click();
  await page.getByTestId('plan-amount').fill('159000');
  await page.getByTestId('plan-effective').fill(vnLocal(1));
  await page.getByTestId('plan-reason').fill('Hẹn giá mùa thi');
  await page.getByTestId('plan-save').click();
  await expect(row.getByTestId('plan-scheduled')).toContainText('159.000');
  await expect(row.getByTestId('plan-price')).toContainText('179.000');

  // Hạn mức Free: giải thích AI 10 → 15/ngày
  const quota = page.locator('[data-testid="quota-row"][data-key="free|ai_explain|day"]');
  await quota.getByTestId('quota-limit').fill('15');
  await expect(page.getByTestId('quota-save')).toHaveAttribute('data-count', '1');
  await page.getByTestId('quota-reason').fill('Tăng hạn mức Free');
  await page.getByTestId('quota-save').click();
  await expect(page.getByTestId('quota-save')).toHaveAttribute('data-count', '0');
  await expect(quota.getByTestId('quota-limit')).toHaveValue('15');

  // Bảng credit tác vụ AI
  const cost = page.locator('[data-testid="credit-cost-row"][data-task="explain_mcq"]');
  await cost.getByTestId('credit-cost').fill('2');
  await page.getByTestId('credit-reason').fill('Giá model tăng');
  await page.getByTestId('credit-save').click();
  await expect(page.getByTestId('credit-save')).toHaveAttribute('data-count', '0');

  // Tải lại: cấu hình giữ nguyên
  await page.reload();
  await expect(page.locator('[data-testid="quota-row"][data-key="free|ai_explain|day"]').getByTestId('quota-limit')).toHaveValue('15');
  await expect(page.locator('[data-testid="credit-cost-row"][data-task="explain_mcq"]').getByTestId('credit-cost')).toHaveValue('2');
  await expect(page.locator('[data-testid="plan-row"][data-code="toeic_pro_monthly"]').getByTestId('plan-scheduled')).toContainText('159.000');
});
