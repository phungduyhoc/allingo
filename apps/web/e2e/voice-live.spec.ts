import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { registerNewUser } from './billing-helpers';
import { freshGuestStorage, REAL } from './helpers';
import { launchYearOff } from './launch-helpers';

/**
 * Đợt 5 – Speaking → Hội thoại với AI (phòng giả lập, không âm thanh): đồng ý xử lý giọng nói lần đầu → phiên trực tiếp (trạng
 * thái AI nói/nghe, đếm ngược, tắt micro) → kết thúc → số phút đã tính (≥ 5 giây → 1 phút) → phút còn lại + lịch sử phiên.
 * Token/quota/webhook/Exam Mode thật kiểm ở integration test d5-voice-realtime; agent LiveKit + Gemini cần môi trường thật.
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

// v1.2 – R1: spec kiểm hạn mức Free (5 phút/tháng) của tài khoản đăng ký – năm ra mắt tắt (năm ra mắt: hạn mức Pro 60 phút)
launchYearOff();

test.beforeEach(async ({ page }) => {
  await freshGuestStorage(page);
});

test('hội thoại AI: đồng ý giọng nói → phiên trực tiếp → kết thúc tính phút → lịch sử', async ({ page }) => {
  test.skip(REAL, 'Cần LiveKit + Gemini Live thật – luồng API kiểm ở integration test d5-voice-realtime');
  test.setTimeout(90_000);
  await registerNewUser(page, 'voice');
  await page.goto('/vi/toeic/speaking');
  await page.getByTestId('speaking-live').click();
  await expect(page).toHaveURL(/\/vi\/toeic\/speaking\/live$/);
  const root = page.getByTestId('voice-live-page');
  await expect(root).toHaveAttribute('data-state', 'setup');
  await expect(root).toContainText('Còn 5 phút hội thoại');
  // TOEIC: trò chuyện tự do + Q11; không có kịch bản IELTS
  await expect(page.getByTestId('voice-scenario-free_talk')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('voice-scenario-toeic_q11')).toBeVisible();
  await expect(page.getByTestId('voice-scenario-ielts_part1')).toHaveCount(0);
  await page.getByLabel('Chủ đề gợi ý (tuỳ chọn)').fill('du lịch Đà Nẵng');
  await expectAccessible(page, 'hội thoại AI – chọn kịch bản');

  await page.getByTestId('voice-start').click();
  await expect(page.getByTestId('voice-consent-dialog')).toBeVisible();
  await page.getByTestId('voice-consent-accept').click();
  await expect(page.getByTestId('voice-live-card')).toBeVisible();
  await expect(root).toHaveAttribute('data-state', 'live');
  await expect(page.getByTestId('voice-status')).toHaveText(/AI đang (nói|nghe bạn)/);
  await expect(page.getByTestId('voice-mock')).toBeVisible();
  await expect(page.getByTestId('voice-countdown')).toHaveText(/^[45]:\d{2}$/);
  await page.getByTestId('voice-mic').click();
  await expect(page.getByTestId('voice-mic')).toHaveAttribute('aria-pressed', 'true');
  await expectAccessible(page, 'hội thoại AI – đang nói');
  await page.waitForTimeout(6_000);
  await page.getByTestId('voice-end').click();

  await expect(page.getByTestId('voice-summary')).toContainText('đã dùng 1 phút');
  await expect(root).toContainText('Còn 4 phút hội thoại');
  await expect(page.getByTestId('voice-history')).toContainText('Trò chuyện tự do');
  await expect(page.getByTestId('voice-history')).toContainText('1 phút');

  // phiên mới: đã đồng ý → không hỏi lại
  await page.getByTestId('voice-scenario-toeic_q11').click();
  await page.getByTestId('voice-start').click();
  await expect(page.getByTestId('voice-live-card')).toBeVisible();
  await expect(page.getByTestId('voice-consent-dialog')).toHaveCount(0);
  await page.getByTestId('voice-end').click();
  await expect(page.getByTestId('voice-summary')).toContainText('đã dùng 0 phút');
});

test('từ chối đồng ý giọng nói → không bắt đầu phiên, báo lỗi', async ({ page }) => {
  test.skip(REAL, 'Phòng giả lập');
  await registerNewUser(page, 'voice-no');
  await page.goto('/vi/toeic/speaking/live');
  await page.getByTestId('voice-start').click();
  await page.getByTestId('voice-consent-decline').click();
  await expect(page.getByTestId('voice-error')).toHaveAttribute('data-error', 'consent_required');
  await expect(page.getByTestId('voice-live-card')).toHaveCount(0);
});
