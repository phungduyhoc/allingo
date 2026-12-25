import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { freshGuestStorage, startAsGuest, startTestSet } from './helpers';

/**
 * v1.2 – R4: ảnh chụp cho manifest (`screenshots` – hộp cài đặt "richer install UI" của Chrome/Edge, PWABuilder/Microsoft Store):
 * wide 1280×720 (desktop) và narrow 720×1280 (điện thoại 360×640 @2x) từ bản web mock (khách, đề mini Part 5). Không phải test
 * nghiệm thu – chỉ chạy khi đặt PWA_SHOTS=1; ảnh ghi vào public/screenshots/ và được commit:
 *   PWA_SHOTS=1 pnpm exec playwright test e2e/store-screenshots.spec.ts --project=chromium
 */
const OUT = resolve(process.cwd(), 'public/screenshots');
const PART5 = { mock: 'toeic-p5-mini-01', real: 'toeic-mini-part5-01' };

test.skip(!process.env.PWA_SHOTS, 'chỉ chạy khi đặt PWA_SHOTS=1');

/** Ẩn chỉ báo dev của Next.js và các lớp phủ không thuộc giao diện thật */
async function clean(page: Page): Promise<void> {
  // Thanh đồng ý cookie: chọn "chỉ cookie cần thiết" (mặc định riêng tư nhất) để ảnh không bị che
  const essential = page.getByRole('button', { name: 'Chỉ cookie cần thiết' });
  if (await essential.isVisible().catch(() => false)) await essential.click();
  await page.addStyleTag({ content: 'nextjs-portal,[data-nextjs-toast],[data-testid="install-banner"],[data-sonner-toaster]{display:none!important}' });
  await page.waitForTimeout(1200);
}

async function capture(browser: Browser, form: 'wide' | 'narrow'): Promise<void> {
  const context = await browser.newContext(
    form === 'wide'
      ? { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, locale: 'vi-VN' }
      : { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'vi-VN' },
  );
  const page = await context.newPage();
  await freshGuestStorage(page);
  await startAsGuest(page);
  await expect(page.getByTestId('dashboard-tutor')).toBeVisible({ timeout: 30_000 });
  await clean(page);
  await page.screenshot({ path: `${OUT}/${form}-dashboard.png` });
  await startTestSet(page, PART5, 'practice');
  await clean(page);
  await page.screenshot({ path: `${OUT}/${form}-exam.png` });
  await context.close();
}

test('chụp ảnh manifest (wide + narrow)', async ({ browser }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  await capture(browser, 'wide');
  await capture(browser, 'narrow');
});
