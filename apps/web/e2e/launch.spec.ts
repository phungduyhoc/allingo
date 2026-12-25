import { expect, test, type Locator, type Page } from '@playwright/test';
import { freshGuestStorage, REAL, startAsGuest, startTestSet } from './helpers';
import { registerNewUser } from './billing-helpers';
import { createPlanViaApi, TZ } from './plan-helpers';
import { setFlag } from './s12-helpers';

/**
 * v1.2 – R1 (ADR-0055) – bản 1.0 "năm ra mắt": mọi tài khoản dùng miễn phí toàn bộ tính năng tới một mốc chung, KHÔNG bán gói.
 *  - /pricing → "Miễn phí toàn bộ tính năng đến <ngày>" (ngày từ API, định dạng theo ngôn ngữ) + FAQ; /checkout cùng thông báo;
 *    header/footer không còn "Bảng giá", "Beta kín"; /beta → 308 về trang chủ;
 *  - tài khoản đăng ký: banner dashboard (ẩn được, nhớ sau tải lại), Tài khoản → Thanh toán "Năm ra mắt – miễn phí đến …", lộ trình
 *    không khoá tuần, Writing chấm được – không CTA nâng cấp;
 *  - khách: hết lượt → "Bạn đã dùng hết lượt hôm nay – quay lại vào ngày mai" (toast + tại chỗ), tính năng Pro → mời đăng ký miễn phí;
 *  - JLPT/HSK gắn nhãn "Nội dung đang hoàn thiện"; văn bản pháp lý bản chính thức (không nhãn bản nháp).
 * Mock: cờ `ff.billing.launch_access` bật mặc định (như API 1.0), mốc 2027-11-30T23:59:59+07:00.
 */

test.use({ timezoneId: TZ });

test.beforeEach(async ({ page }) => {
  await freshGuestStorage(page);
});

const MOCK_ENDS = '2027-11-30T23:59:59+07:00';
const dateLabel = (iso: string, locale = 'vi-VN') => new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(iso));

async function endsAtOf(el: Locator): Promise<string> {
  await expect(el).toHaveAttribute('data-ends-at', /^\d{4}-\d{2}-\d{2}T/);
  const iso = (await el.getAttribute('data-ends-at'))!;
  if (!REAL) expect(Date.parse(iso)).toBe(Date.parse(MOCK_ENDS));
  return iso;
}

/** Không lời mời nâng cấp/mua trong nội dung trang */
async function expectNoUpgrade(page: Page): Promise<void> {
  await expect(page.getByTestId('upgrade-cta')).toHaveCount(0);
  await expect(page.getByTestId('week-upgrade')).toHaveCount(0);
  await expect(page.getByTestId('subscription-banner')).toHaveCount(0);
  await expect(page.locator('main').getByText(/Nâng cấp|Xem gói Pro|Mua ngay/)).toHaveCount(0);
}

test('/pricing: "Miễn phí toàn bộ tính năng đến <ngày>" + FAQ, không gói/nút mua; header/footer không "Bảng giá"/"Beta kín"; trang chủ', async ({ page }) => {
  await page.goto('/vi/pricing');
  await expect(page.getByTestId('launch-pricing')).toBeVisible();
  const title = page.getByTestId('launch-ends-at');
  const iso = await endsAtOf(title);
  await expect(title).toHaveText(`Miễn phí toàn bộ tính năng đến ${dateLabel(iso)}`);
  if (!REAL) await expect(title).toHaveText('Miễn phí toàn bộ tính năng đến 30 tháng 11, 2027');
  for (const k of ['after', 'charge', 'data']) await expect(page.getByTestId(`launch-faq-${k}`)).toBeVisible();
  await expect(page.getByTestId('launch-faq-after')).toContainText('ít nhất 30 ngày');
  await expect(page.getByTestId('launch-faq-charge')).toContainText('không có khoản thu tự động');
  await expect(page.getByTestId('launch-faq-data')).toContainText('được giữ nguyên');
  // Không bảng giá, không nút mua, không thẻ dùng thử PRO7DAY
  await expect(page.getByTestId('pricing-page')).toHaveCount(0);
  await expect(page.locator('[data-testid^="buy-"]')).toHaveCount(0);
  await expect(page.getByTestId('trial-redeem')).toHaveCount(0);
  await expect(page.getByTestId('launch-pricing-cta')).toHaveAttribute('href', '/vi/signup');

  // Header/footer: không "Bảng giá" (năm ra mắt), không "Beta kín" (bỏ hẳn)
  await expect(page.getByTestId('nav-pricing')).toHaveCount(0);
  const footer = page.locator('footer');
  await expect(footer.locator('a[href="/vi/legal/terms"]')).toBeVisible();
  await expect(footer.locator('a[href="/vi/pricing"]')).toHaveCount(0);
  await expect(footer.locator('a[href="/vi/beta"]')).toHaveCount(0);
  await expect(footer.getByText('Beta kín')).toHaveCount(0);

  // Tiếng Anh: ngày theo ngôn ngữ
  await page.goto('/en/pricing');
  await expect(page.getByTestId('launch-ends-at')).toHaveText(`All features free until ${dateLabel(iso, 'en-GB')}`);

  // Trang chủ: khối so sánh gói → "Miễn phí đến <ngày>"
  await page.goto('/vi');
  await expect(page.getByTestId('block-launch')).toContainText(`Miễn phí toàn bộ tính năng đến ${dateLabel(iso)}`);
  await expect(page.getByTestId('block-pricing')).toHaveCount(0);
  await expect(page.locator('footer').getByText('Beta kín')).toHaveCount(0);
});

test('/beta đã bỏ: 308 vĩnh viễn về trang chủ cùng ngôn ngữ (giữ query)', async ({ page, request, isMobile }) => {
  test.skip(isMobile, 'Một lần (desktop)');
  for (const [from, to] of [
    ['/vi/beta', '/vi'],
    ['/en/beta', '/en'],
    ['/beta', '/'],
  ] as const) {
    const res = await request.get(from, { maxRedirects: 0 });
    expect(res.status(), from).toBe(308);
    expect(new URL(res.headers()['location'] ?? '', 'http://localhost').pathname, from).toBe(to);
  }
  await page.goto('/vi/beta?code=ALG-ABCD-2345');
  await expect(page).toHaveURL(/\/vi\?code=ALG-ABCD-2345$/);
  await expect(page.getByTestId('beta-page')).toHaveCount(0);
});

test('tài khoản đăng ký: banner năm ra mắt (ẩn được, nhớ sau tải lại), Thanh toán/checkout "miễn phí đến", lộ trình + Writing không CTA nâng cấp', async ({ page, isMobile }) => {
  test.setTimeout(180_000);
  await registerNewUser(page, 'launch');

  // Dashboard: banner + hạn mức Pro, không lời mời nâng cấp
  const banner = page.getByTestId('launch-banner');
  await expect(banner).toBeVisible();
  const iso = await endsAtOf(banner);
  await expect(banner).toContainText(`Năm ra mắt: bạn được dùng miễn phí toàn bộ tính năng đến ${dateLabel(iso)}.`);
  if (!REAL) await expect(page.getByTestId('quota-left-ai_explain')).toHaveAttribute('data-limit', '300');
  await expectNoUpgrade(page);
  await banner.getByTestId('launch-banner-dismiss').click();
  await expect(page.getByTestId('launch-banner')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('dashboard-stats-link')).toBeVisible();
  await expect(page.getByTestId('launch-banner')).toHaveCount(0);

  // Tài khoản → Thanh toán
  await page.goto('/vi/account/billing');
  await expect(page.getByTestId('launch-plan')).toContainText(`Năm ra mắt – miễn phí đến ${dateLabel(iso)}`);
  await expect(page.getByTestId('billing-upgrade')).toHaveCount(0);
  await expect(page.getByTestId('current-plan')).toHaveCount(0);
  await expectNoUpgrade(page);

  // Checkout (link cũ/bookmark) → cùng thông báo, không form thanh toán
  await page.goto('/vi/checkout?price_id=00000000-0000-4000-8000-000000000001');
  await expect(page.getByTestId('launch-checkout')).toBeVisible();
  await expect(page.getByTestId('launch-ends-at')).toHaveText(`Trong năm ra mắt, mọi tính năng đều miễn phí đến ${dateLabel(iso)} – chưa có gói nào để mua.`);
  await expect(page.getByTestId('checkout-page')).toHaveCount(0);

  // Lộ trình: Pro trong năm ra mắt → không khoá tuần, không CTA nâng cấp
  await createPlanViaApi(page);
  await page.goto('/vi/toeic/plan');
  await expect(page.getByTestId('plan-page')).toHaveAttribute('data-pro', 'true');
  await expect(page.getByTestId('week-tab-2')).toHaveAttribute('data-locked', 'false');
  await expectNoUpgrade(page);

  // Writing TOEIC Q1–5: qua cổng quyền Pro (không 403 upgrade); tài khoản mới chưa có credit (mock – chưa xác minh) → 402 với câu
  // "credit cấp lại đầu tháng", không mời mua gói credit
  if (!REAL && !isMobile) {
    await page.goto('/vi/toeic/writing');
    await page.getByTestId('writing-group-toeic_w_q1_5').getByTestId('writing-start').first().click();
    await page.getByTestId('writing-textarea').fill('A woman is watering a plant near the window.');
    await page.getByTestId('writing-submit').click();
    const credits = page.getByTestId('credits-exceeded');
    await expect(credits).toContainText('Trong năm ra mắt, credit AI được cấp lại vào đầu mỗi tháng.');
    await expect(credits.getByTestId('upgrade-cta')).toHaveCount(0);
    await expect(page.getByTestId('writing-upgrade')).toHaveCount(0);
    await expectNoUpgrade(page);
  }
});

test('khách: Writing Pro → mời đăng ký miễn phí; hết lượt giải thích → "quay lại vào ngày mai" (toast + tại chỗ), không nút Nâng cấp', async ({ page, isMobile }) => {
  test.skip(REAL, 'Mock: khách dùng hết 10 lượt qua giao diện (API thật – xem ai-explain.spec với năm ra mắt tắt)');
  test.skip(isMobile, 'Một lần (desktop)');
  test.setTimeout(180_000);
  await startAsGuest(page);
  await expectNoUpgrade(page);

  // Writing cần tài khoản: thẻ mời đăng ký (không "gói Pro"/"Nâng cấp")
  await page.goto('/vi/toeic/writing');
  await page.getByTestId('writing-group-toeic_w_q1_5').getByTestId('writing-start').first().click();
  await page.getByTestId('writing-textarea').fill('A woman is watering a plant near the window.');
  await page.getByTestId('writing-submit').click();
  const locked = page.getByTestId('writing-upgrade');
  await expect(locked).toHaveAttribute('data-launch', 'true');
  await expect(locked).toContainText('Đăng ký để dùng tính năng này');
  await expect(locked.getByTestId('launch-signup-cta')).toHaveAttribute('href', '/vi/signup');
  await expect(locked.getByTestId('upgrade-cta')).toHaveCount(0);
  await expect(locked.getByText(/Nâng cấp|gói Pro/)).toHaveCount(0);

  // Hết 10 lượt giải thích (Free của khách) → lượt 11: 429
  await startTestSet(page, { mock: 'toeic-lr-mini-01', real: 'toeic-reading-full-01' }, 'practice');
  await page.getByTestId('submit-button').click();
  await page.getByTestId('confirm-submit').click();
  await expect(page).toHaveURL(/\/result$/);
  await page.getByTestId('review-link').click();
  for (let n = 1; n <= 10; n++) {
    const card = page.getByTestId(`review-item-${n}`);
    await card.getByTestId('explain-button').click();
    await expect(card.getByTestId('explanation')).toHaveAttribute('data-status', 'done', { timeout: 15_000 });
  }
  const eleventh = page.getByTestId('review-item-11');
  await eleventh.getByTestId('explain-button').click();
  const notice = eleventh.getByTestId('explain-quota');
  await expect(notice).toHaveAttribute('data-launch', 'true');
  await expect(notice.getByTestId('launch-quota-exhausted')).toHaveText('Bạn đã dùng hết lượt hôm nay – quay lại vào ngày mai');
  await expect(notice.getByTestId('upgrade-cta')).toHaveCount(0);
  await expect(notice.getByText(/Nâng cấp/)).toHaveCount(0);
  const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'Hết lượt giải thích AI hôm nay' });
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Bạn đã dùng hết lượt hôm nay – quay lại vào ngày mai');
  await expect(toast.getByRole('button', { name: 'Nâng cấp Pro' })).toHaveCount(0);
  await expect(toast.getByText(/Nâng cấp/)).toHaveCount(0);
});

test('JLPT/HSK: nhãn "Nội dung đang hoàn thiện" (trang chủ, bộ chọn, khu học); TOEIC/IELTS không có', async ({ page }) => {
  await page.goto('/vi');
  const section = page.getByTestId('programs-section');
  for (const p of ['jlpt', 'hsk']) await expect(section.getByTestId(`program-${p}`).getByTestId('program-preview-badge')).toHaveText('Nội dung đang hoàn thiện');
  for (const p of ['toeic', 'ielts']) await expect(section.getByTestId(`program-${p}`).getByTestId('program-preview-badge')).toHaveCount(0);

  await startAsGuest(page);
  await setFlag(page, 'ff.catalog.program.jlpt', true);
  await setFlag(page, 'ff.catalog.program.hsk', true);
  await page.goto('/vi/toeic/dashboard');
  const bar = page.getByTestId('program-bar');
  await expect(bar).toBeVisible();
  await expect(bar.getByTestId('program-preview-badge')).toHaveCount(0);
  await expect(bar.locator('option[value="jlpt"]')).toHaveText('JLPT (nội dung đang hoàn thiện)');
  await expect(bar.locator('option[value="toeic"]')).toHaveText('TOEIC');
  for (const p of ['jlpt', 'hsk']) {
    await page.goto(`/vi/${p}/dashboard`);
    await expect(page.getByTestId('program-coming-soon')).toHaveCount(0);
    await expect(page.getByTestId('program-bar').getByTestId('program-preview-badge')).toHaveText('Nội dung đang hoàn thiện');
  }
});

test('pháp lý bản chính thức: không nhãn bản nháp; điều khoản năm ra mắt; hoàn tiền: không giao dịch; giọng nói không "(sắp ra mắt)"', async ({ page }) => {
  await page.goto('/vi/legal/terms');
  await expect(page.getByTestId('legal-page')).toBeVisible();
  await expect(page.getByTestId('legal-draft-badge')).toHaveCount(0);
  await expect(page.getByText(/Bản dự thảo|Bản nháp chờ luật sư/)).toHaveCount(0);
  const terms = page.getByTestId('legal-page');
  await expect(terms).toContainText('đến ngày kết thúc công bố trên trang Bảng giá');
  await expect(terms).toContainText('ít nhất 30 ngày');
  await expect(terms).toContainText('không tự động trừ tiền');
  await expect(terms).toContainText('dữ liệu học tập của bạn được giữ nguyên');

  await page.goto('/vi/legal/refund');
  await expect(page.getByTestId('legal-draft-badge')).toHaveCount(0);
  await expect(page.getByTestId('legal-page')).toContainText('Trong năm ra mắt, Allingo không bán gói');
  await expect(page.getByTestId('legal-page')).toContainText('credit khuyến mãi/năm ra mắt');
  await expect(page.getByTestId('legal-page')).not.toContainText('beta');

  await page.goto('/vi/legal/voice-consent');
  await expect(page.getByTestId('legal-page')).not.toContainText('sắp ra mắt');

  await page.goto('/en/legal/terms');
  await expect(page.getByTestId('legal-draft-badge')).toHaveCount(0);
  await expect(page.getByTestId('legal-page')).toContainText('at least 30 days');
});
