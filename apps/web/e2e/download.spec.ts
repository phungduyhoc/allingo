import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { freshGuestStorage, REAL, startAsGuest } from './helpers';

/**
 * v1.2 – R4: trang "Tải ứng dụng" (/vi/download) – khối hợp với thiết bị đứng đầu (Desktop Chrome → máy tính, Pixel 7 → Android);
 * APK từ `/downloads/manifest.json` (phiên bản, dung lượng MB, ngày, SHA-256 + sao chép, hướng dẫn cài APK) – 404/hỏng → ẩn thẻ;
 * nút Google Play/App Store khi GET /flags có `app_min_version.*_store_url`; nút "Cài ứng dụng" dùng `beforeinstallprompt`; đang
 * chạy như app (display-mode standalone) → lời chào; liên kết từ header/footer/Cài đặt/banner cài đặt, sitemap; axe + không tràn
 * ngang + không MISSING_MESSAGE. Biến thể manifest/URL cửa hàng chỉ có ở "máy chủ" giả (init script `__ALLINGO_MOCK_DOWNLOADS__`,
 * `__ALLINGO_MOCK_APP_MIN_VERSION__`) – API thật: chỉ chạy các test không phụ thuộc biến thể.
 */

const IOS_STORE = 'https://apps.apple.com/vn/app/allingo/id6700000000';
const PLAY_STORE = 'https://play.google.com/store/apps/details?id=vn.allingo.app';
/** Bản mẫu của src/mock/downloads.ts (SHA-256 hiển thị chữ thường) */
const MOCK_SHA = '3f5a9c1e7b2d4f6081a3c5e7092b4d6f8a1c3e5079b2d4f6a8c1e3507b9d2f4a';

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

/** Biến thể `/downloads/manifest.json` của "máy chủ" giả: 'absent' (404) | 'invalid' (không phải JSON) | thân manifest */
async function mockDownloads(target: Page | BrowserContext, variant: 'absent' | 'invalid' | Record<string, unknown>): Promise<void> {
  await target.addInitScript((v) => {
    (window as unknown as { __ALLINGO_MOCK_DOWNLOADS__?: unknown }).__ALLINGO_MOCK_DOWNLOADS__ = v;
  }, variant);
}

/** URL cửa hàng trong `rules.config` của `ff.app.min_version` ("máy chủ" giả) → GET /flags `app_min_version` */
async function mockStoreUrls(target: Page | BrowserContext, urls: { ios_store_url?: string; android_store_url?: string }): Promise<void> {
  await target.addInitScript((u) => {
    (window as unknown as { __ALLINGO_MOCK_APP_MIN_VERSION__?: unknown }).__ALLINGO_MOCK_APP_MIN_VERSION__ = u;
  }, urls);
}

/** Phát beforeinstallprompt giả (như pwa.spec) – `outcome` là lựa chọn của người dùng trong hộp thoại */
async function fireInstallPrompt(page: Page, outcome: 'accepted' | 'dismissed'): Promise<void> {
  await page.evaluate((o) => {
    const ev = new Event('beforeinstallprompt', { cancelable: true }) as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
    ev.prompt = async () => {
      (window as unknown as { __promptCalled: boolean }).__promptCalled = true;
    };
    ev.userChoice = Promise.resolve({ outcome: o });
    window.dispatchEvent(ev);
  }, outcome);
}

test.beforeEach(async ({ page }) => {
  await freshGuestStorage(page);
});

test('trang render: khối hợp thiết bị đứng đầu, APK có phiên bản/dung lượng/ngày/SHA-256 (sao chép), chưa có URL cửa hàng → không nút cửa hàng; SEO; axe', async ({ page, context, isMobile }) => {
  test.skip(REAL, 'Manifest APK mẫu chỉ có ở "máy chủ" giả');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const missing = watchMissing(page);
  await page.goto('/vi/download');
  await expect(page.getByRole('heading', { level: 1, name: 'Tải ứng dụng Allingo' })).toBeVisible();
  await expect(page).toHaveTitle(/Tải ứng dụng Allingo/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/vi\/download$/);
  await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute('href', /\/en\/download$/);

  // Desktop Chrome (UA Windows) → máy tính đứng đầu; Pixel 7 → Android đứng đầu – có nhãn "Phù hợp với thiết bị của bạn"
  const first = isMobile ? 'download-android' : 'download-desktop';
  const sections = page.locator('[data-testid="download-center"] > section');
  await expect(sections).toHaveCount(3);
  await expect(sections.first()).toHaveAttribute('data-testid', first);
  await expect(sections.first()).toHaveAttribute('data-recommended', 'true');
  await expect(sections.first().getByTestId('download-recommended')).toHaveText('Phù hợp với thiết bị của bạn');
  await expect(page.getByTestId('download-recommended')).toHaveCount(1);
  await expect(page.getByTestId('download-detected')).toContainText(isMobile ? 'Android' : 'Windows');
  await expect(page.getByRole('heading', { level: 2, name: 'Cài trên máy tính (Windows/macOS)' })).toBeVisible();
  // Windows: hướng dẫn Edge + Chrome (không Safari), Chrome đang dùng lên đầu
  if (!isMobile) {
    await expect(page.getByTestId('download-desktop-guides').locator(':scope > li').first()).toHaveAttribute('data-testid', 'download-guide-chrome');
    await expect(page.getByTestId('download-guide-safari')).toHaveCount(0);
  }

  // APK từ manifest mẫu
  const apk = page.getByTestId('download-apk');
  await expect(apk).toBeVisible();
  await expect(apk.getByTestId('download-apk-version')).toHaveText('1.0.0');
  await expect(apk.getByTestId('download-apk-size')).toHaveText(/^30[,.]4\s?MB$/);
  await expect(apk.getByTestId('download-apk-date')).toContainText('2026');
  await expect(apk.getByTestId('download-apk-sha')).toHaveText(MOCK_SHA);
  await expect(apk.getByTestId('download-apk-notes')).toContainText('Bản phát hành đầu tiên');
  const link = apk.getByTestId('download-apk-link');
  await expect(link).toHaveAttribute('href', '/downloads/allingo-1.0.0.apk');
  await expect(link).toHaveAttribute('download', 'allingo-1.0.0.apk');
  await expect(apk).toContainText('Cài ứng dụng không rõ nguồn gốc');
  await apk.getByRole('button', { name: 'Sao chép mã SHA-256' }).click();
  await expect(page.getByText('Đã sao chép mã SHA-256')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(MOCK_SHA);

  // Chưa cấu hình URL cửa hàng (seed) → không nút Google Play/App Store; iPhone: hướng dẫn Safari "Thêm vào MH chính"
  await expect(page.getByTestId('download-play')).toHaveCount(0);
  await expect(page.getByTestId('download-appstore')).toHaveCount(0);
  await expect(page.getByTestId('download-ios-pwa')).toContainText('Thêm vào MH chính');
  await expect(page.getByTestId('download-android-pwa')).toBeVisible();
  // Năm ra mắt: không có gì để mua trên trang
  await expect(page.getByTestId('download-page')).not.toContainText(/Nâng cấp|Mua gói|₫/);

  await expectAccessible(page, 'download');
  expect(missing, 'MISSING_MESSAGE').toEqual([]);
});

test('manifest APK 404 / không phải JSON / sai dạng → ẩn thẻ APK, vẫn có cài từ trình duyệt', async ({ context }) => {
  test.skip(REAL, 'Biến thể manifest chỉ có ở "máy chủ" giả');
  const variants: Array<['absent' | 'invalid' | Record<string, unknown>, string]> = [
    ['absent', '404'],
    ['invalid', 'HTML'],
    [{ android: { version: '1.0.0', file: '../x.apk', size: 1, sha256: 'xyz', published_at: 'hôm qua' } }, 'sai dạng'],
  ];
  for (const [variant, label] of variants) {
    const page = await context.newPage();
    await mockDownloads(page, variant);
    await page.goto('/vi/download');
    await expect(page.getByTestId('download-android-native-none'), label).toBeVisible();
    await expect(page.getByTestId('download-apk-loading'), label).toHaveCount(0);
    await expect(page.getByTestId('download-apk'), label).toHaveCount(0);
    await expect(page.getByTestId('download-android-pwa'), label).toContainText('Cài từ trình duyệt');
    await page.close();
  }
});

test('GET /flags có URL cửa hàng → nút Google Play + App Store (thẻ mới); có Google Play mà chưa có APK → không báo "chưa sẵn sàng"', async ({ page, context }) => {
  test.skip(REAL, 'URL cửa hàng thử chỉ đặt được ở "máy chủ" giả');
  await mockStoreUrls(context, { ios_store_url: IOS_STORE, android_store_url: PLAY_STORE });
  await page.goto('/vi/download');
  const play = page.getByTestId('download-play');
  await expect(play).toHaveAttribute('href', PLAY_STORE);
  await expect(play).toHaveAttribute('target', '_blank');
  await expect(play).toHaveAttribute('rel', /noopener/);
  await expect(play).toContainText('Tải trên Google Play');
  const appStore = page.getByTestId('download-appstore');
  await expect(appStore).toHaveAttribute('href', IOS_STORE);
  await expect(appStore).toContainText('Tải trên App Store');
  // Cả Google Play và APK trực tiếp
  await expect(page.getByTestId('download-apk')).toBeVisible();
  await expectAccessible(page, 'download + cửa hàng');

  const noApk = await context.newPage();
  await mockDownloads(noApk, 'absent');
  await noApk.goto('/vi/download');
  await expect(noApk.getByTestId('download-play')).toBeVisible();
  await expect(noApk.getByTestId('download-apk-loading')).toHaveCount(0);
  await expect(noApk.getByTestId('download-apk')).toHaveCount(0);
  await expect(noApk.getByTestId('download-android-native-none')).toHaveCount(0);
});

test('nút "Cài ứng dụng" dùng beforeinstallprompt → đã cài; đang chạy như app → lời chào thân thiện', async ({ page, context, isMobile }) => {
  await page.goto('/vi/download');
  await expect(page.getByTestId('download-center')).toBeVisible();
  // Nút cài ở khối của thiết bị đang dùng (máy tính hoặc Android) – trang marketing hydrate chậm (bản dev): phát lại tới khi nhận
  const testId = isMobile ? 'download-install-android' : 'download-install-desktop';
  const install = page.getByTestId(testId);
  await expect(async () => {
    await fireInstallPrompt(page, 'accepted');
    await expect(install).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByTestId(isMobile ? 'download-install-desktop' : 'download-install-android')).toHaveCount(0);
  if (!isMobile) await expect(page.getByRole('heading', { level: 3, name: 'Hoặc cài thủ công' })).toBeVisible();
  await install.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __promptCalled?: boolean }).__promptCalled === true)).toBe(true);
  await expect(page.getByTestId(`${testId}-done`)).toContainText('Đã cài Allingo');
  await expect(install).toHaveCount(0);

  // Đang chạy như PWA đã cài (display-mode: standalone)
  const app = await context.newPage();
  await app.addInitScript(() => {
    const orig = window.matchMedia.bind(window);
    window.matchMedia = (q: string) => {
      const mql = orig(q);
      if (q.includes('display-mode: standalone')) Object.defineProperty(mql, 'matches', { value: true });
      return mql;
    };
  });
  await app.goto('/vi/download');
  const hello = app.getByTestId('download-standalone');
  await expect(hello).toBeVisible();
  await expect(hello).toContainText('Bạn đang dùng ứng dụng Allingo');
  await expect(hello.getByRole('link', { name: 'Tiếp tục học' })).toHaveAttribute('href', '/vi/start');
  await expect(app.getByTestId(`${testId}-done`)).toContainText('Allingo đã được cài trên thiết bị này');
  await expect(app.getByTestId(isMobile ? 'download-install-desktop-done' : 'download-install-android-done')).toHaveCount(0);
});

test('liên kết tới trang: header (desktop), footer, banner cài đặt (ẩn khi đang ở trang); sitemap; en', async ({ page, context, request, isMobile }) => {
  test.setTimeout(120_000);
  await page.goto('/vi');
  await expect(page.locator('footer a[href="/vi/download"]')).toHaveText('Tải ứng dụng');
  if (isMobile) await expect(page.getByTestId('nav-download')).toBeHidden();
  else await expect(page.getByTestId('nav-download')).toHaveAttribute('href', '/vi/download');
  // Banner cài đặt (lần truy cập thứ 2) → liên kết phụ "Cách cài khác"
  await fireInstallPrompt(page, 'dismissed');
  const second = await context.newPage();
  await second.goto('/vi/blog');
  const banner = second.getByTestId('install-banner');
  await expect(async () => {
    await fireInstallPrompt(second, 'dismissed');
    await expect(banner).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await expect(banner.getByTestId('install-more')).toHaveAttribute('href', '/vi/download');
  // Bàn phím (Tab/Enter): nút chỉ báo dev của Next (góc trái dưới, chỉ ở `next dev`) che liên kết trên màn hẹp → không bấm chuột
  await banner.getByTestId('install-more').focus();
  await second.keyboard.press('Enter');
  await expect(second).toHaveURL(/\/vi\/download$/);
  await expect(second.getByTestId('download-center')).toBeVisible();
  await expect(second.getByTestId('install-more')).toHaveCount(0);

  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain('/vi/download</loc>');
  expect(sitemap).toContain('/en/download</loc>');

  const en = await context.newPage();
  await en.goto('/en/download');
  await expect(en.getByRole('heading', { level: 1, name: 'Download the Allingo app' })).toBeVisible();
  await expect(en.getByTestId('download-center')).toContainText('Install on your computer (Windows/macOS)');
});

test('Cài đặt (khu học) → thẻ "Ứng dụng Allingo" mở trang Tải ứng dụng', async ({ page }) => {
  test.setTimeout(90_000);
  await startAsGuest(page);
  await page.goto('/vi/settings');
  const link = page.getByTestId('settings-download-link');
  await expect(link).toHaveAttribute('href', '/vi/download');
  await link.click();
  await expect(page).toHaveURL(/\/vi\/download$/);
  await expect(page.getByTestId('download-center')).toBeVisible();
});
