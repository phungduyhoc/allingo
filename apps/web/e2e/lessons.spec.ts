import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { freshGuestStorage, REAL, startAsGuest } from './helpers';

/**
 * Đợt 1 – bài học từng bước (mock): khách mở bài → tiến độ 0/6, chỉ thấy bước đang làm → "Tiếp tục" mở bước sau → bước kiểm tra:
 * chọn sai → đáp án + giải thích (server chấm) → luyện tập "Đã luyện xong" → kiểm tra cuối đúng → thẻ hoàn thành (50% đúng,
 * +30 XP) → tải lại: tiến độ giữ nguyên. Tự xong task lộ trình kiểm ở integration test d1-lessons.
 */
const LESSON_ID = '1e550000-0000-4000-8000-000000000950';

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

test('học từng bước: tuần tự, kiểm tra nhanh chấm ở server, hoàn thành → % đúng + XP; tải lại giữ tiến độ', async ({ page }) => {
  test.skip(REAL, 'Luồng API thật kiểm ở integration test d1-lessons (id bài seed khác nhau)');
  test.setTimeout(90_000);
  await startAsGuest(page);
  await page.goto(`/vi/lessons/${LESSON_ID}`);
  await expect(page.getByTestId('lesson-page')).toBeVisible();
  const progress = page.getByTestId('lesson-progress');
  await expect(progress).toHaveAttribute('data-done', '0');
  await expect(progress).toHaveAttribute('data-total', '6');
  await expect(page.getByTestId('lesson-step-1')).toHaveAttribute('data-state', 'current');
  await expect(page.getByTestId('lesson-step-2')).toHaveCount(0);
  await expectAccessible(page, 'bài học – bước 1');

  // Bước 1–2: bài giảng
  await page.getByTestId('lesson-step-1').getByTestId('lesson-step-continue').click();
  await expect(page.getByTestId('lesson-step-1')).toHaveAttribute('data-state', 'done');
  await page.getByTestId('lesson-step-2').getByTestId('lesson-step-continue').click();

  // Bước 3: kiểm tra nhanh – chọn sai → đáp án + giải thích
  const check1 = page.getByTestId('lesson-step-3');
  await expect(check1).toHaveAttribute('data-step-type', 'check');
  await expect(check1.getByTestId('lesson-check-submit')).toBeDisabled();
  await check1.getByTestId('option-A').click();
  await check1.getByTestId('lesson-check-submit').click();
  const r1 = check1.getByTestId('lesson-check-result');
  await expect(r1).toHaveAttribute('data-correct', 'false');
  await expect(r1).toContainText('tương lai hoàn thành');
  await expect(check1.getByTestId('option-B')).toHaveAttribute('data-state', 'correct');
  await expect(progress).toHaveAttribute('data-done', '3');
  await expectAccessible(page, 'bài học – kết quả kiểm tra');

  // Bước 4: luyện tập (tự báo) → bước 5 bài giảng → bước 6 kiểm tra đúng
  await page.getByTestId('lesson-step-4').getByTestId('lesson-step-continue').click();
  await page.getByTestId('lesson-step-5').getByTestId('lesson-step-continue').click();
  const check2 = page.getByTestId('lesson-step-6');
  await check2.getByTestId('option-B').click();
  await check2.getByTestId('lesson-check-submit').click();
  await expect(check2.getByTestId('lesson-check-result')).toHaveAttribute('data-correct', 'true');

  const done = page.getByTestId('lesson-complete');
  await expect(done).toBeVisible();
  await expect(page.getByTestId('lesson-score')).toHaveText('Kiểm tra nhanh đúng 50%');
  await expect(page.getByTestId('lesson-xp')).toHaveText('+30 XP');
  await expect(progress).toHaveAttribute('data-done', '6');
  await expectAccessible(page, 'bài học – hoàn thành');

  // Tải lại: mọi bước đã xong, bước kiểm tra không lộ lại đáp án
  await page.reload();
  await expect(page.getByTestId('lesson-progress')).toHaveAttribute('data-done', '6');
  await expect(page.getByTestId('lesson-complete')).toBeVisible();
  await expect(page.getByTestId('lesson-step-3')).toContainText('Bạn đã trả lời câu này.');
  await page.getByTestId('lesson-back-today').click();
  await expect(page).toHaveURL(/\/vi\/toeic\/today/);
});
