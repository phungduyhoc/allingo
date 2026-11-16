import { expect, type Page, test } from '@playwright/test';
import { freshGuestStorage, REAL, startAsGuest } from './helpers';
import { loginViaUi } from './billing-helpers';
import { setFlag } from './s12-helpers';
import { expectNoHorizontalOverflow, expectNoSeriousViolations } from './ielts-helpers';

/**
 * C5/C6 – Speaking có AI chấm, Shadowing, chép chính tả. Ghi âm bằng micro giả của Chromium (playwright.config:
 * `--use-fake-device-for-media-stream`). Mock: chấm bằng luật (src/mock/speech.ts + writing.ts). API thật: SpeechProvider +
 * AI mock của API (SPEECH_PROVIDER=mock, AI_PROVIDER=mock), tài khoản `learner_pro@allingo.dev` (seed demo).
 */

const PRO = { email: 'learner_pro@allingo.dev', password: 'Allingo@2026' };

/** Ghi âm `ms` mili giây trong RecorderPanel `testId` rồi dừng (bỏ qua thời gian chuẩn bị nếu có) */
async function record(page: Page, testId: string, ms: number): Promise<void> {
  await page.getByTestId(`${testId}-start`).click();
  const skip = page.getByTestId(`${testId}-skip-prep`);
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await expect(page.getByTestId(`${testId}-timer`)).toBeVisible();
  await page.waitForTimeout(ms);
  await page.getByTestId(`${testId}-stop`).click();
  await expect(page.getByTestId(`${testId}-playback`)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await freshGuestStorage(page);
});

test('IELTS Part 2: cue card → chuẩn bị → ghi âm → nộp → band 4 tiêu chí + phát âm từng từ', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/vi/login');
  await loginViaUi(page, PRO.email, PRO.password);
  await setFlag(page, 'ff.catalog.program.ielts', true);

  await page.goto('/vi/ielts/speaking');
  await expect(page.getByTestId('speaking-list')).toBeVisible();
  const group = page.getByTestId('speaking-group-ielts_part2');
  await expect(group).toBeVisible();
  await group.getByTestId('speaking-start').first().click();

  await expect(page.getByTestId('speaking-task-page')).toHaveAttribute('data-task-type', 'ielts_part2');
  await expect(page.getByTestId('speaking-cue-card')).toBeVisible();
  // Thời gian chuẩn bị đếm ngược trước khi ghi âm (Part 2)
  await page.getByTestId('speaking-recorder-start').click();
  await expect(page.getByTestId('speaking-recorder-prep')).toBeVisible();
  await page.getByTestId('speaking-recorder-skip-prep').click();
  await expect(page.getByTestId('speaking-recorder-timer')).toBeVisible();
  await page.waitForTimeout(5_500);
  await page.getByTestId('speaking-recorder-stop').click();
  await expect(page.getByTestId('speaking-recorder-playback')).toBeVisible();

  await page.getByTestId('speaking-recorder-submit').click();
  await expect(page).toHaveURL(/\/vi\/submissions\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('submission-page')).toHaveAttribute('data-status', 'graded', { timeout: 60_000 });
  await expect(page.getByTestId('submission-overall')).toHaveText(/^\d\.\d$/);
  await expect(page.getByTestId('submission-criteria').locator('[data-testid^="criterion-"]')).toHaveCount(4);
  await expect(page.getByTestId('submission-speech')).toBeVisible();
  await expect(page.getByTestId('submission-pronunciation-overall')).toHaveText(/^\d+$/);
  expect(await page.getByTestId('submission-pronunciation-words').getByTestId('pron-word').count()).toBeGreaterThan(3);
  if (!REAL) {
    await expectNoSeriousViolations(page, 'speaking result');
    await expectNoHorizontalOverflow(page, 'speaking result');
  }

  // Lịch sử trên trang danh sách
  await page.goto('/vi/ielts/speaking');
  await expect(page.getByTestId('speaking-history-item')).toHaveCount(1);
});

test('TOEIC Q1–2: Free → CTA nâng cấp, không tạo bài', async ({ page }) => {
  test.skip(REAL, 'Khách Free trên API thật – kiểm ở integration test API');
  await startAsGuest(page);
  await page.goto('/vi/toeic/speaking');
  const group = page.getByTestId('speaking-group-toeic_s_q1_2');
  await expect(group).toBeVisible();
  await group.getByTestId('speaking-start').first().click();
  await expect(page.getByTestId('speaking-reading-text')).toBeVisible();
  await record(page, 'speaking-recorder', 3_500);
  await page.getByTestId('speaking-recorder-submit').click();
  await expect(page.getByTestId('writing-upgrade')).toBeVisible();
  await expect(page.getByTestId('upgrade-cta')).toHaveAttribute('href', /\/pricing$/);
  await expect(page).toHaveURL(/\/vi\/toeic\/speaking\/[0-9a-f-]{36}$/);
});

test('Shadowing: nghe câu mẫu → nói lặp → điểm phát âm từng từ → câu tiếp, tiến độ bộ câu', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/vi/login');
  await loginViaUi(page, PRO.email, PRO.password);

  await page.goto('/vi/toeic/shadowing');
  await expect(page.getByTestId('shadowing-list')).toBeVisible();
  await page.getByTestId('shadowing-set').first().getByTestId('shadowing-open').click();
  await expect(page.getByTestId('shadowing-set-page')).toBeVisible();
  const sentence = page.getByTestId('shadowing-sentence');
  await expect(sentence).toHaveAttribute('data-index', '0');
  await expect(page.getByTestId('shadowing-text')).not.toBeEmpty();

  await record(page, 'shadowing-recorder', 1_500);
  await page.getByTestId('shadowing-recorder-submit').click();
  await expect(page.getByTestId('shadowing-result')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('shadowing-score-overall')).toHaveText(/^\d+$/);
  expect(await page.getByTestId('shadowing-score-words').getByTestId('pron-word').count()).toBeGreaterThan(2);

  await page.getByTestId('shadowing-next').click();
  await expect(sentence).toHaveAttribute('data-index', '1');
  await expect(page.getByTestId('shadowing-result')).toHaveCount(0);

  // Quay lại danh sách: bộ câu có tiến độ > 0
  await page.goto('/vi/toeic/shadowing');
  await expect(page.getByTestId('shadowing-set').first()).toHaveAttribute('data-progress', /^0\.\d+$/);
});

test('Chép chính tả: nghe câu Listening → gõ lại → so khớp từng từ → làm lại → câu tiếp', async ({ page }) => {
  test.skip(REAL, 'API thật cần audio Listening có mốc thời gian (seed:media) – kiểm ở integration test API');
  await startAsGuest(page);
  await page.goto('/vi/toeic/practice');
  await page.getByTestId('practice-dictation-link').click();
  await expect(page).toHaveURL(/\/vi\/toeic\/dictation$/);
  await expect(page.getByTestId('dictation-card')).toBeVisible();
  await expect(page.getByTestId('dictation-check')).toBeDisabled();

  // Câu mock: "The delivery van is parked outside the warehouse." – gõ sai/thiếu vài từ
  await page.getByTestId('dictation-input').fill('The delivery vans is parked outside');
  await page.getByTestId('dictation-check').click();
  const result = page.getByTestId('dictation-result');
  await expect(result).toHaveAttribute('data-correct', 'false');
  await expect(result.locator('[data-testid="dictation-word"][data-status="correct"]')).toHaveCount(5);
  await expect(result.locator('[data-testid="dictation-word"][data-status="missing"]')).toHaveCount(2);
  await expect(result.locator('[data-testid="dictation-word"]:not([data-status="correct"]):not([data-status="missing"])')).toHaveCount(1);

  await page.getByTestId('dictation-retry').click();
  await page.getByTestId('dictation-input').fill('The delivery van is parked outside the warehouse');
  await page.getByTestId('dictation-check').click();
  await expect(result).toHaveAttribute('data-correct', 'true');
  await page.getByTestId('dictation-next').click();
  await expect(page.getByTestId('dictation-result')).toHaveCount(0);
  await expect(page.getByTestId('dictation-input')).toHaveValue('');
});

test('a11y + không tràn ngang + đủ thông điệp i18n: trang Speaking, Shadowing (có kết quả), chép chính tả (có kết quả)', async ({ page }) => {
  test.setTimeout(120_000);
  test.skip(REAL, 'Giao diện giống mock – quét một lần ở chế độ mock');
  const missing: string[] = [];
  page.on('console', (m) => {
    if (m.text().includes('MISSING_MESSAGE')) missing.push(m.text());
  });
  await page.goto('/vi/login');
  await loginViaUi(page, PRO.email, PRO.password);
  await setFlag(page, 'ff.catalog.program.ielts', true);

  await page.goto('/vi/ielts/speaking');
  await expect(page.getByTestId('speaking-list')).toBeVisible();
  await expectNoSeriousViolations(page, 'speaking list');
  await expectNoHorizontalOverflow(page, 'speaking list');
  await page.getByTestId('speaking-group-ielts_part2').getByTestId('speaking-start').first().click();
  await expect(page.getByTestId('speaking-cue-card')).toBeVisible();
  await expectNoSeriousViolations(page, 'speaking task');
  await expectNoHorizontalOverflow(page, 'speaking task');

  await page.goto('/vi/toeic/shadowing');
  await page.getByTestId('shadowing-set').first().getByTestId('shadowing-open').click();
  await record(page, 'shadowing-recorder', 1_200);
  await page.getByTestId('shadowing-recorder-submit').click();
  await expect(page.getByTestId('shadowing-result')).toBeVisible({ timeout: 30_000 });
  await expectNoSeriousViolations(page, 'shadowing result');
  await expectNoHorizontalOverflow(page, 'shadowing result');

  await page.goto('/vi/toeic/dictation');
  await page.getByTestId('dictation-input').fill('The delivery vans is parked');
  await page.getByTestId('dictation-check').click();
  await expect(page.getByTestId('dictation-result')).toBeVisible();
  await expectNoSeriousViolations(page, 'dictation result');
  await expectNoHorizontalOverflow(page, 'dictation result');
  expect(missing, 'MISSING_MESSAGE').toEqual([]);
});

test('Trang Luyện tập có lối vào Speaking, Shadowing, chép chính tả', async ({ page }) => {
  await startAsGuest(page);
  await page.goto('/vi/toeic/practice');
  await expect(page.getByTestId('practice-speaking-link')).toHaveAttribute('href', /\/vi\/toeic\/speaking$/);
  await expect(page.getByTestId('practice-shadowing-link')).toHaveAttribute('href', /\/vi\/toeic\/shadowing$/);
  await expect(page.getByTestId('practice-dictation-link')).toHaveAttribute('href', /\/vi\/toeic\/dictation$/);
});
