import { expect, test, type Page } from '@playwright/test';
import { freshGuestStorage } from './helpers';

/**
 * v1.2 – R1 (ADR-0055) – bản 1.0 mở cả 4 chương trình: /ielts, /jlpt, /hsk là trang giới thiệu thật thay "sắp ra mắt + đăng ký chờ":
 * hero + "Luyện thử <chương trình> miễn phí" (tạo khách → khu học của chương trình), thẻ định dạng đề (chỉ cấp đã có đề gắn "Có đề
 * trên Allingo"), khối "AI phản hồi thế nào", FAQ có câu "miễn phí đến khi nào?" (năm ra mắt) + FAQPage JSON-LD, tuyên bố không liên
 * kết luôn hiện; JLPT/HSK gắn nhãn "Nội dung đang hoàn thiện".
 * Mock: CMS không có trang chương trình → nội dung tĩnh i18n; server không đọc được cờ của "máy chủ" giả → trang giới thiệu (mặc định
 * bản 1.0). API thật: cần cờ `ff.catalog.program.*` bật (FLAG_FALLBACKS 1.0) – tắt thì trang quay về "sắp ra mắt".
 */

test.beforeEach(async ({ page }) => {
  await freshGuestStorage(page);
});

async function jsonLd(page: Page): Promise<Array<Record<string, unknown>>> {
  const raw = await page.locator('script[type="application/ld+json"]').allTextContents();
  return raw.flatMap((t) => {
    const v = JSON.parse(t) as Record<string, unknown> | Array<Record<string, unknown>>;
    return Array.isArray(v) ? v : [v];
  });
}

const CASES = [
  { p: 'ielts', name: 'IELTS', heading: 'Luyện IELTS đủ 4 kỹ năng', orgs: ['British Council', 'IDP', 'Cambridge University Press & Assessment'], preview: false, available: [] as string[] },
  { p: 'jlpt', name: 'JLPT', heading: 'Luyện JLPT đúng định dạng', orgs: ['Japan Foundation', 'JEES'], preview: true, available: ['N3'] },
  { p: 'hsk', name: 'HSK', heading: 'Luyện HSK và HSKK với AI', orgs: ['Chinese Testing International (CTI)', 'CLEC'], preview: true, available: ['3', 'hskk_beginner', 'hskk_intermediate'] },
] as const;

for (const c of CASES) {
  test(`/vi/${c.p}: trang giới thiệu (không đăng ký chờ) – CTA, thẻ định dạng, FAQ + JSON-LD, tuyên bố không liên kết`, async ({ page }) => {
    const res = await page.goto(`/vi/${c.p}`);
    expect(res?.status()).toBe(200);
    await expect(page.getByTestId(`program-landing-${c.p}`)).toBeVisible();
    await expect(page.getByTestId(`coming-soon-${c.p}`)).toHaveCount(0);
    await expect(page.getByTestId('waitlist-form')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(c.heading);

    // CTA: tạo khách vào khu học của chương trình; đăng ký → next = khu học của chương trình
    await expect(page.getByTestId('program-try-free')).toHaveText(`Luyện thử ${c.name} miễn phí`);
    const register = `/vi/register?next=${encodeURIComponent(`/${c.p}/dashboard`)}`;
    await expect(page.getByTestId('hero-primary')).toHaveAttribute('href', register);
    await expect(page.getByTestId('cta-button')).toHaveAttribute('href', register);

    // Thẻ định dạng: chỉ cấp đã có đề gắn nhãn
    const card = page.getByTestId(`format-card-${c.p}`);
    await expect(card).toBeVisible();
    await expect(card.getByTestId('format-available')).toHaveCount(c.available.length);
    for (const level of c.available) await expect(card.locator(`[data-testid="format-available"][data-level="${level}"]`)).toHaveText('Có đề trên Allingo');

    // JLPT/HSK: "Nội dung đang hoàn thiện"; IELTS không
    if (c.preview) await expect(page.getByTestId('program-preview-badge')).toHaveText('Nội dung đang hoàn thiện');
    else await expect(page.getByTestId('program-preview-badge')).toHaveCount(0);

    // Luyện gì + AI phản hồi thế nào; năm ra mắt → khối "Miễn phí toàn bộ tính năng…" thay bảng gói
    await expect(page.getByTestId('block-features')).toHaveCount(2);
    await expect(page.getByTestId('block-launch')).toBeVisible();
    await expect(page.getByTestId('block-pricing')).toHaveCount(0);

    // FAQ "miễn phí đến khi nào?" (không ghi cứng ngày) + FAQPage JSON-LD
    const question = `Luyện ${c.name} trên Allingo miễn phí đến khi nào?`;
    await expect(page.getByTestId('block-faq')).toContainText(question);
    const faq = (await jsonLd(page)).find((x) => x['@type'] === 'FAQPage');
    expect(JSON.stringify(faq)).toContain(question);

    // Tuyên bố không liên kết của kỳ thi (luôn hiện)
    const disclaimer = page.getByTestId('program-disclaimer');
    await expect(disclaimer).toHaveAttribute('data-program', c.p);
    await expect(disclaimer).toContainText('không liên kết');
    await expect(disclaimer).toContainText('tự biên soạn');
    for (const org of c.orgs) await expect(disclaimer).toContainText(org);
    await expect(page.getByTestId('ets-disclaimer')).toHaveCount(0);

    // SEO
    await expect(page).toHaveTitle(/Allingo/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`/vi/${c.p}$`));
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute('href', new RegExp(`/en/${c.p}$`));
  });
}

test('/vi/jlpt: "Luyện thử JLPT miễn phí" tạo phiên khách → khu học JLPT', async ({ page }) => {
  await page.goto('/vi/jlpt');
  await page.getByTestId('program-try-free').click();
  await expect(page).toHaveURL(/\/vi\/jlpt\/dashboard$/);
});

test('/en/hsk: nội dung tiếng Anh, thẻ HSK/HSKK, tuyên bố không liên kết', async ({ page }) => {
  await page.goto('/en/hsk');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Practise HSK and HSKK with AI');
  await expect(page.getByTestId('format-card-hsk')).toContainText('HSK and HSKK levels');
  await expect(page.getByTestId('program-preview-badge')).toHaveText('Content in progress');
  await expect(page.getByTestId('program-disclaimer')).toContainText('not affiliated');
});
