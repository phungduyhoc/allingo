import { expect, test, type Page } from '@playwright/test';
import { keyAnswerOf } from '@allingo/schemas/question/describe';
import { IELTS_LISTENING_01_SET, IELTS_READING_ACADEMIC_01_SET } from '../src/mock/ielts-fixtures';
import { freshGuestStorage, REAL, startAsGuest } from './helpers';
import { loginViaUi } from './billing-helpers';
import { setFlag } from './s12-helpers';
import { answerCard, expectNoHorizontalOverflow, expectNoSeriousViolations } from './ielts-helpers';

/**
 * Đợt 2 – đề IELTS đầy đủ 4 kỹ năng `ielts-full-01` (mock: L/R chấm theo đáp án, W/S chấm giả lập ~1,5 s; cờ `mock.sw_fast` rút
 * ngắn Writing 40 s, Speaking chuẩn bị 1 s / nói 3 s). Listening → "Kết thúc Listening" → Reading → "Kết thúc Reading" → Writing
 * (Task 1 + 2 một bước) → Speaking Part 1–3 (tự ghi âm, micro giả Chromium) → kết quả 4 band. API thật: integration test
 * `d2-ielts-full.test.ts` (đồng hồ thật ~2 giờ 45 phút).
 */

const PRO = { email: 'learner_pro@allingo.dev', password: 'Allingo@2026' };
const CODE = 'ielts-full-01';
const TASK1 = Array.from({ length: 8 }, (_, i) => `Point ${i + 1}: the graph shows that visitor numbers at the three museums changed a great deal over the period, with a sharp fall in 2020.`).join(' ');
const TASK2 = Array.from({ length: 12 }, (_, i) => `Argument ${i + 1}: growing cities need new homes for young families, but parks also protect health, cool the streets and give people a place to meet.`).join(' ');

async function openTest(page: Page) {
  await setFlag(page, 'ff.catalog.program.ielts', true);
  await page.goto('/vi/ielts/test-sets');
  await page.getByTestId(`test-set-${CODE}`).getByRole('button', { name: /Bắt đầu/ }).click();
}

async function finishPhase(page: Page) {
  await page.getByTestId('submit-button').click();
  await page.getByTestId('confirm-submit').click();
}

test.beforeEach(async ({ page }) => {
  test.skip(REAL, 'Đồng hồ thật ~2 giờ 45 phút – luồng API thật kiểm ở integration test');
  await freshGuestStorage(page);
  await page.addInitScript(() => {
    (window as unknown as { __ALLINGO_AUDIO_RATE__: number }).__ALLINGO_AUDIO_RATE__ = 16;
  });
});

test('IELTS 4 kỹ năng: Listening → Reading → Writing (Task 1 + 2) → Speaking Part 1–3 → band 4 kỹ năng + band tổng', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/vi/login');
  await loginViaUi(page, PRO.email, PRO.password);
  await setFlag(page, 'mock.sw_fast', true);
  await openTest(page);
  // Đề có Writing/Speaking chấm AI – chỉ Exam Mode
  await expect(page.getByTestId('mode-practice')).toHaveCount(0);
  await page.getByTestId('start-attempt').click();
  await expect(page).toHaveURL(/\/vi\/attempts\/[0-9a-f-]+$/);

  // Listening: một kỹ năng mỗi màn; trả lời câu đầu rồi kết thúc sớm
  const phase = page.getByTestId('ielts-full-phase');
  await expect(phase).toHaveAttribute('data-skill', 'listening');
  await page.getByTestId('start-listening').click();
  const listening = IELTS_LISTENING_01_SET.questions[0]!;
  await answerCard(page.getByTestId('question-card'), listening.content, keyAnswerOf(listening.content)!);
  await expect(page.getByTestId('submit-button')).toContainText('Kết thúc Listening');
  await finishPhase(page);

  // Reading: màn riêng (không còn câu Listening)
  await expect(phase).toHaveAttribute('data-skill', 'reading', { timeout: 15_000 });
  const reading = IELTS_READING_ACADEMIC_01_SET.questions[0]!;
  await answerCard(page.getByTestId('question-card').first(), reading.content, keyAnswerOf(reading.content)!);
  await finishPhase(page);

  // Writing: một bước cho Task 1 (biểu đồ) + Task 2
  const exam = page.getByTestId('sw-exam');
  await expect(exam).toHaveAttribute('data-kind', 'ielts_ws', { timeout: 15_000 });
  await expect(exam).toHaveAttribute('data-skill', 'writing');
  await expect(page.getByTestId('sw-step')).toHaveAttribute('data-step', 'w');
  await expect(page.getByTestId('sw-q-1').getByTestId('sw-image')).toBeVisible();
  await expect(page.getByTestId('sw-writing-hint')).toBeVisible();
  await page.getByTestId('sw-essay-1').fill(TASK1);
  await page.getByTestId('sw-essay-2').fill(TASK2);
  await expect(page.getByTestId('sw-words-2')).toContainText('tối thiểu 250 từ');
  await expectNoSeriousViolations(page, 'ielts writing step');
  await expectNoHorizontalOverflow(page, 'ielts writing step');
  await page.getByTestId('sw-next').click();
  await page.getByTestId('sw-confirm-next').click();

  // Speaking: Part 1 → Part 2 (thẻ gợi ý, 1 s chuẩn bị) → Part 3; tự ghi âm theo giờ
  await expect(exam).toHaveAttribute('data-skill', 'speaking');
  const step = page.getByTestId('sw-step');
  await expect(step).toHaveAttribute('data-step', 's1');
  await expect(page.getByTestId('sw-questions')).toContainText('work, or are you a student');
  await expect(step).toHaveAttribute('data-step', 's2', { timeout: 20_000 });
  await expect(page.getByTestId('sw-cue-card')).toContainText('where it is');
  await expect(step).toHaveAttribute('data-step', 's3', { timeout: 20_000 });

  // Nộp tự động → kết quả: L/R có ngay, W/S "đang chấm" rồi band
  await expect(page).toHaveURL(/\/vi\/attempts\/[0-9a-f-]+\/result$/, { timeout: 30_000 });
  const result = page.getByTestId('ielts-full-result');
  await expect(result).toHaveAttribute('data-status', 'graded', { timeout: 20_000 });
  await expect(page.getByTestId('ielts-full-overall')).toHaveText(/^\d\.\d$/);
  for (const sk of ['listening', 'reading', 'writing', 'speaking']) await expect(page.getByTestId(`ielts-full-band-${sk}`)).toContainText(/\d\.\d/);
  await expect(page.locator('[data-testid="ielts-full-item"][data-status="graded"]')).toHaveCount(5);
  await expect(page.getByTestId('ielts-full-criteria')).toBeVisible();
  await expectNoSeriousViolations(page, 'ielts full result');
  await expectNoHorizontalOverflow(page, 'ielts full result');

  // Xem lại Listening & Reading
  await page.getByTestId('ielts-full-review').click();
  await expect(page).toHaveURL(/\/review$/);
  await expect(page.getByTestId('review-item-1').first()).toBeVisible();
});

test('Free: đề IELTS 4 kỹ năng cần quyền chấm AI – không mở được lượt làm', async ({ page }) => {
  await startAsGuest(page);
  await openTest(page);
  await page.getByTestId('start-attempt').click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/vi\/ielts\/test-sets$/);
});
