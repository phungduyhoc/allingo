import { expect, test } from '@playwright/test';
import { loginViaUi, PASSWORD, registerNewUser } from './billing-helpers';
import { freshGuestStorage, REAL } from './helpers';

/**
 * v1.2 – R4 – xoá tài khoản tự phục vụ (App Store 5.1.1(v), Google Play "Account deletion"):
 *  - trang công khai /{locale}/legal/account-deletion (URL khai báo ở cửa hàng): cách xoá trong app/web/liên hệ, dữ liệu bị xoá/giữ
 *    ẩn danh, 72 giờ; chưa đăng nhập → mời đăng nhập; liên kết từ chân trang + trang Quyền riêng tư;
 *  - Cài đặt → "Xoá tài khoản" → hộp xác nhận (phải tích ô hiểu rõ) → DELETE /me (202 + due_at) → đăng xuất, về trang công khai báo
 *    hạn xoá; mọi phiên bị thu hồi (vào lại khu học → về trang chủ; đăng nhập lại thất bại ở API thật).
 */

test.beforeEach(async ({ page }) => {
  await freshGuestStorage(page);
});

test('trang công khai: nội dung đủ cho cửa hàng, chưa đăng nhập → nút đăng nhập; có liên kết từ footer và trang Quyền riêng tư', async ({ page }) => {
  await page.goto('/vi/legal/account-deletion');
  const article = page.getByTestId('account-deletion-page');
  await expect(article.getByRole('heading', { level: 1, name: 'Xoá tài khoản và dữ liệu' })).toBeVisible();
  await expect(article).toContainText('Tài khoản → Xoá tài khoản');
  await expect(article).toContainText('72 giờ');
  await expect(article.getByRole('heading', { name: 'Dữ liệu bị xoá' })).toBeVisible();
  await expect(article.getByRole('heading', { name: 'Dữ liệu được giữ lại ở dạng ẩn danh' })).toBeVisible();
  await expect(page.getByTestId('deletion-sign-in')).toBeVisible();
  await expect(page.getByTestId('deletion-sign-in').getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute('href', /\/vi\/login\?next=%2Flegal%2Faccount-deletion/);

  // Bản tiếng Anh + liên kết từ chân trang và trang Quyền riêng tư
  await page.goto('/en/legal/account-deletion');
  await expect(page.getByRole('heading', { level: 1, name: 'Delete your account and data' })).toBeVisible();
  await page.goto('/vi/legal/privacy');
  await expect(page.getByTestId('legal-account-deletion-link')).toHaveAttribute('href', '/vi/legal/account-deletion');
  await expect(page.getByTestId('legal-page')).toContainText('Microsoft Azure AI Speech');
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Xoá tài khoản' })).toHaveAttribute('href', '/vi/legal/account-deletion');
});

test('Cài đặt → Xoá tài khoản: xác nhận → DELETE /me 202 → đăng xuất, trang công khai báo hạn xoá; phiên cũ không dùng được', async ({ page }) => {
  test.setTimeout(120_000);
  const email = await registerNewUser(page, 'r4-delete');
  await page.goto('/vi/settings');
  const card = page.getByTestId('delete-account-card');
  await expect(card).toContainText('72 giờ');
  await card.getByTestId('delete-account-open').click();

  const dialog = page.getByTestId('delete-account-dialog');
  await expect(dialog.getByRole('heading', { name: 'Xoá tài khoản Allingo?' })).toBeVisible();
  const confirm = dialog.getByTestId('delete-account-confirm');
  await expect(confirm).toBeDisabled();
  await dialog.getByTestId('delete-account-ack').check();
  const del = page.waitForResponse((r) => r.request().method() === 'DELETE' && /\/me$/.test(new URL(r.url()).pathname), { timeout: 15_000 }).catch(() => null);
  await confirm.click();
  if (REAL) expect((await del)?.status()).toBe(202);

  await expect(page).toHaveURL(/\/vi\/legal\/account-deletion\?requested=/, { timeout: 20_000 });
  const scheduled = page.getByTestId('deletion-scheduled');
  await expect(scheduled).toBeVisible();
  await expect(scheduled).toContainText('Đã nhận yêu cầu xoá tài khoản');
  await expect(scheduled).toContainText(String(new Date().getFullYear()));

  // Phiên đã bị thu hồi → khu học đưa về trang chủ
  await page.goto('/vi/settings');
  await expect(page).toHaveURL(/\/vi\/?$/, { timeout: 20_000 });
  if (REAL) {
    // API thật: tài khoản pending_deletion không đăng nhập lại được
    await page.goto('/vi/login');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Mật khẩu').fill(PASSWORD);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).not.toHaveURL(/dashboard/, { timeout: 5_000 });
  } else {
    // Mock: yêu cầu thứ hai của cùng tài khoản → 409 kèm due_at (web coi như đã lên lịch)
    await loginViaUi(page, email);
    const second = await page.evaluate(async () => {
      const m = (window as unknown as { __ALLINGO_MOCK__?: { request: (method: string, path: string) => Promise<{ status: number; data: unknown }> } }).__ALLINGO_MOCK__;
      return m ? m.request('DELETE', '/me') : null;
    });
    if (second) {
      expect(second.status).toBe(409);
      expect((second.data as { error: { details: { due_at: string } } }).error.details.due_at).toBeTruthy();
    }
  }
});
