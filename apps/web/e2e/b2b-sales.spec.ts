import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, loginViaUi, logoutViaUi } from './billing-helpers';
import { freshGuestStorage, REAL } from './helpers';

/**
 * Đợt 6 (S204) – bán gói B2B (mock): quản trị tổ chức xem báo giá demo → chấp thuận kèm MST (lỗi MST hiện đúng chỗ) + đồng ý điều
 * khoản → hướng dẫn chuyển khoản; nhân viên Allingo lập báo giá (xem trước chiết khấu theo bậc), xác nhận chuyển khoản → tổ chức thấy
 * "đã thanh toán" và số ghế tăng. RLS/đơn hàng/hoá đơn thật kiểm ở integration test d6-b2b-sales (vai trò allingo_app).
 */
const DEMO_PASSWORD = 'Allingo@2026';
const ORG = 'Trung tâm Ngoại ngữ ABC (demo)';

async function expectAccessible(page: Page, label: string): Promise<void> {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(
    bad.map(
      (v) =>
        `${v.id} (${v.impact}): ${v.nodes
          .map((n) => n.target.join(' '))
          .slice(0, 5)
          .join(' | ')}`,
    ),
    `${label}: axe serious/critical`,
  ).toEqual([]);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `${label}: tràn ngang`).toBeLessThanOrEqual(1);
}

async function openBilling(page: Page): Promise<void> {
  await page.goto('/vi/org');
  await page.getByTestId('org-list').locator('li', { hasText: ORG }).getByRole('link').click();
  await expect(page.getByTestId('org-detail')).toBeVisible();
  await page.getByTestId('org-tab-billing').click();
  await expect(page.getByTestId('org-quotes')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await freshGuestStorage(page);
});

test('báo giá ghế: tổ chức chấp thuận (MST) → nhân viên xác nhận chuyển khoản → đã thanh toán', async ({ page }) => {
  test.skip(REAL, 'Luồng bán B2B với API thật kiểm ở integration test d6-b2b-sales');
  test.setTimeout(150_000);
  // ---- Quản trị tổ chức: báo giá demo 60 ghế × 12 tháng (chiết khấu 15 %)
  await loginViaUi(page, 'org_admin@allingo.dev', DEMO_PASSWORD);
  await openBilling(page);
  await expect(page.getByTestId('org-quote-row').first()).toContainText('60 ghế × 12 tháng');
  const detail = page.getByTestId('org-quote-detail');
  await expect(detail).toHaveAttribute('data-status', 'sent');
  await expect(page.getByTestId('quote-total')).toContainText('60.588.000');
  await expectAccessible(page, 'Báo giá – chờ chấp thuận');

  // MST sai → lỗi tại ô, chưa gửi
  await page.getByTestId('buyer-company').fill('Công ty TNHH Trung tâm ABC');
  await page.getByTestId('buyer-tax_code').fill('12345');
  await page.getByTestId('buyer-address').fill('12 Lê Lợi, Quận 1, TP.HCM');
  await page.getByTestId('buyer-email').fill('ketoan@abc.example');
  await page.getByTestId('quote-agree').check();
  await page.getByTestId('quote-accept').click();
  await expect(page.locator('#buyer-tax_code-err')).toBeVisible();
  await expect(page.getByTestId('buyer-tax_code')).toHaveAttribute('aria-invalid', 'true');
  await page.getByTestId('buyer-tax_code').fill('0312345678');
  await page.getByTestId('quote-accept').click();
  await expect(detail).toHaveAttribute('data-status', 'accepted');
  const pay = page.getByTestId('quote-payment');
  await expect(pay).toBeVisible();
  await expect(page.getByTestId('quote-transfer-content')).toHaveText(/^ALLINGO Q\d{6}[0-9A-F]{6}$/);
  await expect(page.getByTestId('quote-pay-online')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByTestId('quote-pdf').click();
  expect((await download).suggestedFilename()).toMatch(/^allingo-Q\d{6}-[0-9A-F]{6}\.pdf$/);
  await expectAccessible(page, 'Báo giá – chờ thanh toán');
  await logoutViaUi(page);

  // ---- Nhân viên Allingo: lập báo giá mới (xem trước 15 %), xác nhận chuyển khoản báo giá đã chấp thuận
  await loginViaUi(page, ADMIN.email, ADMIN.password);
  await page.goto('/vi/admin/billing/orgs');
  await page.getByTestId('admin-org-row').filter({ hasText: ORG }).getByTestId('admin-org-quotes').click();
  const dlg = page.getByTestId('admin-quotes');
  await expect(dlg).toBeVisible();
  await dlg.getByTestId('q-seats').fill('200');
  await expect(dlg.getByTestId('q-preview')).toContainText('20%');
  await dlg.getByTestId('q-send').uncheck();
  await dlg.getByTestId('q-create').click();
  await expect(dlg.locator('[data-testid="admin-quote-row"][data-status="draft"]')).toHaveCount(1);
  const accepted = dlg.locator('[data-testid="admin-quote-row"][data-status="accepted"]');
  await expect(accepted).toContainText('MST 0312345678');
  await accepted.getByTestId('q-ref').fill('FT26111800123');
  await accepted.getByTestId('q-confirm').click();
  await expect(dlg.locator('[data-testid="admin-quote-row"][data-status="paid"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await logoutViaUi(page);

  // ---- Tổ chức: đã thanh toán, ghế tăng
  await loginViaUi(page, 'org_admin@allingo.dev', DEMO_PASSWORD);
  await openBilling(page);
  await expect(page.getByTestId('quote-paid')).toBeVisible();
  await expect(page.getByTestId('org-detail')).toContainText('90');
});
