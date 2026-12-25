import { expect, type Page, test } from '@playwright/test';
import { freshGuestStorage, REAL, startAsGuest } from './helpers';
import { loginViaUi } from './billing-helpers';
import { setFlag } from './s12-helpers';
import { expectNoHorizontalOverflow, expectNoSeriousViolations } from './ielts-helpers';

/**
 * C7 – đề TOEIC Speaking/Writing đầy đủ (mock: chấm giả lập theo luật, ~1,5 s "đang chấm"; cờ `mock.sw_fast` rút ngắn đồng hồ
 * Speaking: đọc 1 s, chuẩn bị 1 s, nói 3 s). API thật: integration test `c7-toeic-sw.test.ts` (đồng hồ thật 20/60 phút).
 * Ghi âm bằng micro giả của Chromium (playwright.config).
 */

const PRO = { email: 'learner_pro@allingo.dev', password: 'Allingo@2026' };
const Q8 = Array.from({ length: 8 }, (_, i) => `Point ${i + 1}: living close to work saves time every day, so I can rest, study and spend evenings with my family instead of sitting in traffic for hours.`).join(' ');

async function openTest(page: Page, code: string) {
  await page.goto('/vi/toeic/test-sets');
  await page.getByTestId(`test-set-${code}`).getByRole('button', { name: /Bắt đầu/ }).click();
}

async function nextPart(page: Page) {
  await page.getByTestId('sw-next').click();
  await page.getByTestId('sw-confirm-next').click();
}

test.beforeEach(async ({ page }) => {
  test.skip(REAL, 'Đồng hồ thật 20/60 phút – luồng API thật kiểm ở integration test');
  await freshGuestStorage(page);
});

test('Writing 8 câu: chỉ Exam Mode, Q1–5 chung một bước, chỉ đi tiếp, nộp → đang chấm → 0–200 + mức năng lực', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/vi/login');
  await loginViaUi(page, PRO.email, PRO.password);
  await openTest(page, 'toeic-writing-full-01');
  // Đề S&W chỉ có Exam Mode
  await expect(page.getByTestId('mode-exam')).toBeVisible();
  await expect(page.getByTestId('mode-practice')).toHaveCount(0);
  await page.getByTestId('start-attempt').click();
  await expect(page).toHaveURL(/\/vi\/attempts\/[0-9a-f-]+$/);

  const exam = page.getByTestId('sw-exam');
  await expect(exam).toHaveAttribute('data-skill', 'writing');
  await expect(page.getByTestId('sw-step')).toHaveAttribute('data-step', 'w1_2_3_4_5');
  await expect(page.getByTestId('sw-progress')).toHaveText(/1\/4/);
  await expect(page.getByTestId('sw-q-1').getByTestId('sw-image')).toBeVisible();
  await expect(page.getByTestId('sw-q-1').getByTestId('sw-keywords')).toContainText('newspaper');
  const sentences = ['A man reads a newspaper while he sits on a bench.', 'A woman works on her laptop next to a cup of coffee.', 'People wait at the bus stop because the bus is late.', 'The chef stirs soup in a big pot.', 'A man repairs his bicycle so that he can ride it.'];
  for (const [i, s] of sentences.entries()) await page.getByTestId(`sw-essay-${i + 1}`).fill(s);
  await expect(page.getByTestId('sw-words-1')).toHaveAttribute('data-words', '11');
  await expect(page.getByTestId('sw-phase-timer')).toHaveText(/^0[78]:\d\d$/);
  await nextPart(page);

  await expect(page.getByTestId('sw-step')).toHaveAttribute('data-step', 'w6');
  await expect(page.getByTestId('sw-request')).toContainText('Riverside Arts Festival');
  await page.getByTestId('sw-essay-6').fill('Dear Marcus, I am free on July 18 and July 19, and I can help with ticket sales in the mornings. I can also guide visitors in the afternoon on July 20. Could you tell me whether volunteers receive a meal and a festival T-shirt? Best regards, Linh');
  await nextPart(page);
  // Q7 bỏ trống
  await expect(page.getByTestId('sw-step')).toHaveAttribute('data-step', 'w7');
  await nextPart(page);
  await expect(page.getByTestId('sw-step')).toHaveAttribute('data-step', 'w8');
  await expect(page.getByTestId('sw-next')).toHaveText(/Nộp bài/);
  await page.getByTestId('sw-essay-8').fill(Q8);
  await nextPart(page);

  await expect(page).toHaveURL(/\/vi\/attempts\/[0-9a-f-]+\/result$/);
  const result = page.getByTestId('sw-result');
  await expect(result).toHaveAttribute('data-skill', 'writing');
  await expect(result).toHaveAttribute('data-status', 'graded', { timeout: 20_000 });
  await expect(page.getByTestId('sw-scaled')).toHaveText(/^\d{1,3}$/);
  await expect(page.getByTestId('sw-level')).toContainText('/9');
  await expect(page.getByTestId('sw-item')).toHaveCount(8);
  await expect(page.locator('[data-testid="sw-item"][data-number="7"]')).toHaveAttribute('data-status', 'unanswered');
  await expect(page.locator('[data-testid="sw-item"][data-number="1"]')).toHaveAttribute('data-status', 'graded');
  await expectNoSeriousViolations(page, 'sw result');
  await expectNoHorizontalOverflow(page, 'sw result');

  // Danh sách đề: lần làm gần nhất hiện điểm 0–200
  await page.goto('/vi/toeic/test-sets');
  await expect(page.getByTestId('test-set-toeic-writing-full-01')).toContainText(/\d+/);
});

test('Speaking 11 câu: đọc → chuẩn bị → tự ghi âm → câu kế tiếp, không quay lại; nộp tự động → kết quả', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/vi/login');
  await loginViaUi(page, PRO.email, PRO.password);
  await setFlag(page, 'mock.sw_fast', true);
  await openTest(page, 'toeic-speaking-full-01');
  await expect(page.getByTestId('mode-practice')).toHaveCount(0);
  await page.getByTestId('start-attempt').click();
  await expect(page.getByTestId('sw-exam')).toHaveAttribute('data-skill', 'speaking');

  const step = page.getByTestId('sw-step');
  await expect(step).toHaveAttribute('data-step', 's1');
  await expect(page.getByTestId('sw-reading-text')).toContainText('Coastline Rail');
  await expect(step).toHaveAttribute('data-phase', 'record', { timeout: 10_000 });
  await expect(step).toHaveAttribute('data-step', 's2', { timeout: 20_000 });
  await expect(step).toHaveAttribute('data-step', 's3', { timeout: 20_000 });
  await expect(page.getByTestId('sw-image')).toBeVisible();
  // Đợt 1 (S191): Q5–10 nghe câu hỏi (TTS) trước khi chuẩn bị
  await expect(step).toHaveAttribute('data-step', 's5', { timeout: 40_000 });
  await expect(step).toHaveAttribute('data-phase', 'listen');
  await expect(step).toHaveAttribute('data-step', 's8', { timeout: 60_000 });
  await expect(page.getByTestId('sw-info')).toContainText('Brightwater');
  await expect(step).toHaveAttribute('data-phase', 'read');
  await expect(step).toHaveAttribute('data-step', 's11', { timeout: 40_000 });

  await expect(page).toHaveURL(/\/vi\/attempts\/[0-9a-f-]+\/result$/, { timeout: 30_000 });
  const result = page.getByTestId('sw-result');
  await expect(result).toHaveAttribute('data-status', 'graded', { timeout: 20_000 });
  await expect(page.getByTestId('sw-level')).toContainText('/8');
  await expect(page.locator('[data-testid="sw-item"][data-status="graded"]')).toHaveCount(11);
});

test('Free: đề S&W cần quyền chấm AI – không mở được lượt làm', async ({ page }) => {
  await startAsGuest(page);
  await openTest(page, 'toeic-writing-full-01');
  await page.getByTestId('start-attempt').click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/vi\/toeic\/test-sets$/);
});

test('a11y + không tràn ngang: màn làm đề Writing (bước Q1–5)', async ({ page }) => {
  await page.goto('/vi/login');
  await loginViaUi(page, PRO.email, PRO.password);
  await openTest(page, 'toeic-writing-full-01');
  await page.getByTestId('start-attempt').click();
  await expect(page.getByTestId('sw-step')).toHaveAttribute('data-step', 'w1_2_3_4_5');
  await expectNoSeriousViolations(page, 'sw writing step');
  await expectNoHorizontalOverflow(page, 'sw writing step');
});

test('Đợt 1 (S190): câu lỗi kỹ thuật → chấm lại → điểm cập nhật; không còn câu lỗi thì ẩn nút', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/vi/login');
  await loginViaUi(page, PRO.email, PRO.password);
  await setFlag(page, 'mock.sw_ai_fail', true);
  await openTest(page, 'toeic-writing-full-01');
  await page.getByTestId('start-attempt').click();
  await expect(page.getByTestId('sw-step')).toHaveAttribute('data-step', 'w1_2_3_4_5');
  await page.getByTestId('sw-essay-1').fill('A man reads a newspaper while he sits on a bench.');
  for (const next of ['w6', 'w7', 'w8']) {
    await nextPart(page);
    await expect(page.getByTestId('sw-step')).toHaveAttribute('data-step', next);
  }
  await nextPart(page);

  const result = page.getByTestId('sw-result');
  await expect(result).toHaveAttribute('data-status', 'graded', { timeout: 20_000 });
  const q1 = page.locator('[data-testid="sw-item"][data-number="1"]');
  await expect(q1).toHaveAttribute('data-status', 'failed');
  await expect(page.getByTestId('sw-regrade')).toBeVisible();
  await setFlag(page, 'mock.sw_ai_fail', false);
  await page.getByTestId('sw-regrade-button').click();
  await expect(page.getByText(/Đã xếp hàng chấm lại 1 câu/)).toBeVisible();
  await expect(result).toHaveAttribute('data-status', 'graded', { timeout: 20_000 });
  await expect(q1).toHaveAttribute('data-status', 'graded', { timeout: 20_000 });
  await expect(page.getByTestId('sw-regrade')).toHaveCount(0);
});
