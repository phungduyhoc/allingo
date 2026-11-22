import { expect, type Page, test } from '@playwright/test';
import { freshGuestStorage, REAL, startAsGuest } from './helpers';
import { loginViaUi } from './billing-helpers';
import { setFlag } from './s12-helpers';
import { expectNoHorizontalOverflow, expectNoSeriousViolations } from './ielts-helpers';
import { launchYearOff } from './launch-helpers';

/**
 * C5/C6 – Speaking có AI chấm, Shadowing, chép chính tả. Ghi âm bằng micro giả của Chromium (playwright.config:
 * `--use-fake-device-for-media-stream`). Mock: chấm bằng luật (src/mock/speech.ts + writing.ts). API thật: SpeechProvider +
 * AI mock của API (SPEECH_PROVIDER=mock, AI_PROVIDER=mock), tài khoản `learner_pro@allingo.dev` (seed demo).
 */

const PRO = { email: 'learner_pro@allingo.dev', password: 'Allingo@2026' };

// v1.2 – R1: "Free → CTA nâng cấp" là luồng ngoài năm ra mắt (năm ra mắt: khách được mời đăng ký – launch.spec)
launchYearOff();

/** Ghi âm `ms` mili giây trong RecorderPanel `testId` rồi dừng (bỏ qua thời gian chuẩn bị nếu có) */
async function record(page: Page, testId: string, ms: number): Promise<void> {
  await page.getByTestId(`${testId}-start`).click();
  // Đợt 1 (S180): lần ghi âm đầu của tài khoản chưa đồng ý xử lý giọng nói → hộp thoại đồng ý
  const consent = page.getByTestId('voice-consent-accept');
  await consent
    .waitFor({ state: 'visible', timeout: 1_500 })
    .then(() => consent.click())
    .catch(() => undefined);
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

test('Đợt 1 – Speaking ngẫu hứng: quay đề Part 2 + chủ đề → khung gợi ý → đề khác → ghi âm → chấm như Speaking', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/vi/login');
  await loginViaUi(page, PRO.email, PRO.password);
  await setFlag(page, 'ff.catalog.program.ielts', true);

  await page.goto('/vi/ielts/speaking');
  await page.getByTestId('speaking-impromptu').click();
  await expect(page).toHaveURL(/\/vi\/ielts\/speaking\/impromptu$/);
  await expect(page.getByTestId('impromptu-page')).toBeVisible();

  // Part 2 + Công nghệ → cue card + khung PPF, cụm từ, từ nối
  await page.getByTestId('impromptu-part-part2').click();
  await page.getByTestId('impromptu-topic-technology').click();
  await page.getByTestId('impromptu-draw').click();
  const prompt = page.getByTestId('impromptu-prompt');
  await expect(prompt).toHaveAttribute('data-part', 'part2');
  await expect(prompt).toHaveAttribute('data-topic', 'technology');
  await expect(page.getByTestId('impromptu-cue-card')).toBeVisible();
  await expect(page.getByTestId('impromptu-framework')).toContainText('PPF');
  if (!REAL) {
    await expectNoSeriousViolations(page, 'impromptu');
    await expectNoHorizontalOverflow(page, 'impromptu');
  }

  // Part 1 – một câu hỏi, không có cue card; nút Đề khác giữ Part đã chọn
  await page.getByTestId('impromptu-part-part1').click();
  await page.getByTestId('impromptu-topic-any').click();
  await page.getByTestId('impromptu-draw').click();
  await expect(prompt).toHaveAttribute('data-part', 'part1');
  await expect(page.getByTestId('impromptu-cue-card')).toHaveCount(0);
  await expect(page.getByTestId('impromptu-text')).toHaveText(/\?$/);
  await page.getByTestId('impromptu-draw').click();
  await expect(prompt).toHaveAttribute('data-part', 'part1');

  await record(page, 'impromptu-recorder', 5_500);
  await page.getByTestId('impromptu-recorder-submit').click();
  await expect(page).toHaveURL(/\/vi\/submissions\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('submission-page')).toHaveAttribute('data-status', 'graded', { timeout: 60_000 });
  await expect(page.getByTestId('submission-overall')).toHaveText(/^\d\.\d$/);
  await expect(page.getByTestId('submission-speech')).toBeVisible();

  // Lịch sử bài ngẫu hứng
  await page.goto('/vi/ielts/speaking/impromptu');
  await expect(page.getByTestId('impromptu-history').getByRole('link')).toHaveCount(1);
});

test('Đợt 1 (S180): lần ghi âm đầu hỏi đồng ý xử lý giọng nói – từ chối thì không ghi; đồng ý một lần, lần sau không hỏi', async ({ page }) => {
  test.setTimeout(90_000);
  await startAsGuest(page);
  await page.goto('/vi/toeic/speaking');
  await page.getByTestId('speaking-group-toeic_s_q1_2').getByTestId('speaking-start').first().click();
  const recorder = page.getByTestId('speaking-recorder');
  await page.getByTestId('speaking-recorder-start').click();
  const dialog = page.getByTestId('voice-consent-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('link')).toHaveAttribute('href', /\/vi\/legal\/voice-consent$/);
  if (!REAL) await expectNoSeriousViolations(page, 'voice consent dialog');
  await page.getByTestId('voice-consent-decline').click();
  await expect(dialog).toHaveCount(0);
  await expect(recorder).toHaveAttribute('data-state', 'idle');

  await page.getByTestId('speaking-recorder-start').click();
  await page.getByTestId('voice-consent-accept').click();
  await expect(page.getByTestId('speaking-recorder-prep')).toBeVisible();

  // Đã đồng ý → tải lại, bắt đầu lại không hỏi nữa
  await page.reload();
  await page.getByTestId('speaking-recorder-start').click();
  await expect(page.getByTestId('speaking-recorder-prep')).toBeVisible();
  await expect(page.getByTestId('voice-consent-dialog')).toHaveCount(0);
});

const VTT = ['WEBVTT', '', '00:00:01.000 --> 00:00:03.500', 'Good morning, everyone.', '', '00:00:04.000 --> 00:00:07.200', 'Today we will talk about saving energy.', '', '00:00:08.000 --> 00:00:10.000', "Let's get started.", ''].join('\n');

test('Đợt 1 – shadowing YouTube: dán link + phụ đề → bộ câu của tôi → phát đúng đoạn nhúng → dịch phụ đề', async ({ page }) => {
  test.skip(REAL, 'Metadata YouTube giả lập – luồng API thật kiểm ở integration test d1-youtube');
  test.setTimeout(90_000);
  // Không tải trình phát YouTube thật trong E2E (chỉ kiểm URL nhúng)
  await page.route('https://www.youtube-nocookie.com/**', (r) => r.abort());
  await page.goto('/vi/login');
  await loginViaUi(page, PRO.email, PRO.password);
  await page.goto('/vi/toeic/shadowing');
  await page.getByTestId('shadowing-add-youtube').click();
  await page.getByTestId('youtube-url').fill('https://vimeo.com/123456');
  await page.getByTestId('youtube-subtitles').fill(VTT);
  await page.getByTestId('youtube-submit').click();
  await expect(page.getByTestId('youtube-error')).toContainText('không phải video YouTube');

  await page.getByTestId('youtube-url').fill('https://youtu.be/dQw4w9WgXcQ');
  await page.getByTestId('youtube-title').fill('Office talk');
  await page.getByTestId('youtube-submit').click();
  await expect(page).toHaveURL(/\/vi\/toeic\/shadowing\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('shadowing-sentence-tab')).toHaveCount(3);
  const player = page.getByTestId('shadowing-youtube');
  await expect(player).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?start=1&end=4/);
  await page.getByTestId('shadowing-sentence-tab').nth(1).click();
  await expect(player).toHaveAttribute('src', /start=4&end=8/);
  await expect(page.getByTestId('shadowing-listen')).toHaveCount(0);

  await page.getByTestId('shadowing-translate').click();
  await expect(page.getByText('[VI] Today we will talk about saving energy.')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('shadowing-translate')).toHaveCount(0);
  await expectNoHorizontalOverflow(page, 'shadowing youtube');

  // Thư viện: bộ câu của tôi đứng đầu, nhãn "Của tôi"
  await page.goto('/vi/toeic/shadowing');
  await expect(page.getByTestId('shadowing-set').first().getByTestId('shadowing-mine')).toBeVisible();
});
