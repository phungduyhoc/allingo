import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { registerNewUser } from './billing-helpers';
import { freshGuestStorage } from './helpers';

/**
 * Đợt 5 – giao diện tiếng Nhật / Hàn / Thái (bản dịch nháp, chờ người duyệt bản ngữ): trang chủ, đăng nhập, dashboard, Cài đặt,
 * lộ trình hiển thị đúng chữ của ngôn ngữ, `html[lang]`, `noindex` ở trang marketing, không MISSING_MESSAGE, axe + không tràn ngang.
 */
const SCRIPT: Record<string, RegExp> = { ja: /[぀-ヿ一-龯]/, ko: /[가-힯]/, th: /[฀-๿]/ };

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

function watchMissing(page: Page): string[] {
  const missing: string[] = [];
  page.on('console', (m) => {
    const t = m.text();
    if (/MISSING_MESSAGE|INVALID_MESSAGE|FORMATTING_ERROR/.test(t)) missing.push(t.slice(0, 200));
  });
  return missing;
}

test.beforeEach(async ({ page }) => {
  await freshGuestStorage(page);
});

for (const loc of ['ja', 'ko', 'th'] as const) {
  test(`${loc}: trang chủ + đăng nhập hiển thị đúng ngôn ngữ, noindex, không thiếu thông điệp`, async ({ page }) => {
    const missing = watchMissing(page);
    await page.goto(`/${loc}`);
    await expect(page.locator('html')).toHaveAttribute('lang', loc);
    await expect(page.locator('main')).toContainText(SCRIPT[loc]!);
    // bản dịch nháp: không cho lập chỉ mục, không hreflang tới ja/ko/th
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    expect(await page.locator(`link[rel="alternate"][hreflang="${loc}"]`).count()).toBe(0);
    await expectAccessible(page, `${loc} trang chủ`);
    await page.goto(`/${loc}/login`);
    await expect(page.locator('main')).toContainText(SCRIPT[loc]!);
    await expectAccessible(page, `${loc} đăng nhập`);
    expect(missing, 'MISSING_MESSAGE').toEqual([]);
  });

  test(`${loc}: dashboard, lộ trình hôm nay, Cài đặt bằng ${loc}`, async ({ page }) => {
    test.setTimeout(90_000);
    const missing = watchMissing(page);
    await registerNewUser(page, `loc-${loc}`);
    await page.goto(`/${loc}/toeic/dashboard`);
    await expect(page.locator('html')).toHaveAttribute('lang', loc);
    await expect(page.locator('main')).toContainText(SCRIPT[loc]!);
    await expectAccessible(page, `${loc} dashboard`);
    await page.goto(`/${loc}/settings`);
    await expect(page.locator('main')).toContainText(SCRIPT[loc]!);
    // ô chọn ngôn ngữ giao diện: đủ 5 ngôn ngữ, không còn nhãn "sắp có"
    const select = page.locator('#ui_locale');
    for (const l of ['vi', 'en', 'ja', 'ko', 'th']) await expect(select.locator(`option[value="${l}"]`)).toBeEnabled();
    await expectAccessible(page, `${loc} cài đặt`);
    await page.goto(`/${loc}/settings/integrations`);
    await expect(page.getByTestId('gcal-card')).toContainText(SCRIPT[loc]!);
    expect(missing, 'MISSING_MESSAGE').toEqual([]);
  });
}

test('đổi ngôn ngữ ở trang chủ: vi → 日本語 giữ đường dẫn', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'Nút đổi ngôn ngữ ẩn ở màn hẹp (sm:block)');
  await page.goto('/vi/pricing');
  const sw = page.getByRole('combobox', { name: /Ngôn ngữ/ }).first();
  await sw.selectOption('ja');
  await expect(page).toHaveURL(/\/ja\/pricing$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
});
