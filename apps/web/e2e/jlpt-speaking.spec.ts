import { expect, type Page, test } from '@playwright/test';
import { freshGuestStorage, REAL } from './helpers';
import { loginViaUi } from './billing-helpers';
import { setFlag } from './s12-helpers';
import { expectNoHorizontalOverflow, expectNoSeriousViolations } from './ielts-helpers';

/**
 * D8 – Giai đoạn 4 (mock): luyện nói JLPT (phần thi chỉ luyện tập – JLPT thật không thi nói) với furigana bật/tắt, đoạn nghe của
 * bài kể lại chỉ là audio, kết quả thang 0–5 có nhận xét theo chiều + bài mẫu chú âm; shadowing tiếng Nhật (furigana) và tiếng
 * Trung (pinyin + "có thể sai thanh"). Luồng thật (STT/PA ja-JP, grade_speaking_jlpt) kiểm ở integration test d8-cjk-speaking.
 */

const PRO = { email: 'learner_pro@allingo.dev', password: 'Allingo@2026' };
/** Bộ shadowing tiếng Trung "Hội thoại hằng ngày" của mock (CJK_SHADOWING_SETS[2]) – D8 G5b: HSK có thẻ Shadowing (HSKK mở kỹ năng nói) */
const HSK_SET_ID = '00000000-0000-4000-8000-0000000d8202';

/** Ghi âm `ms` mili giây trong RecorderPanel `testId` rồi dừng (bỏ qua thời gian chuẩn bị nếu có) – như speaking.spec */
async function record(page: Page, testId: string, ms: number): Promise<void> {
  await page.getByTestId(`${testId}-start`).click();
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
  test.skip(REAL, 'Luyện nói JLPT trên API thật kiểm ở integration test d8-cjk-speaking');
  await freshGuestStorage(page);
});

test('Luyện tập JLPT có thẻ Speaking/Shadowing (luyện tập, sau cờ CJK); HSK có thẻ nói HSKK + Shadowing', async ({ page }) => {
  await loginViaUi(page, PRO.email, PRO.password);
  await setFlag(page, 'ff.catalog.program.jlpt', true);
  await setFlag(page, 'ff.catalog.program.hsk', true);
  await page.goto('/vi/jlpt/practice');
  const speaking = page.getByTestId('practice-speaking-link');
  await expect(speaking).toHaveAttribute('href', /\/vi\/jlpt\/speaking$/);
  await expect(speaking).toContainText('JLPT không thi nói');
  await expect(page.getByTestId('practice-shadowing-link')).toHaveAttribute('href', /\/vi\/jlpt\/shadowing$/);
  await expect(page.getByTestId('practice-dictation-link')).toBeVisible();

  // Cờ ra mắt tối tắt → ẩn lối vào luyện nói tiếng Nhật
  await setFlag(page, 'ff.grading.speaking_cjk', false);
  await page.reload();
  await expect(page.getByTestId('practice-dictation-link')).toBeVisible();
  await expect(page.getByTestId('practice-speaking-link')).toHaveCount(0);
  await expect(page.getByTestId('practice-shadowing-link')).toHaveCount(0);
  await setFlag(page, 'ff.grading.speaking_cjk', true);

  // D8 G5b: HSK – kỹ năng nói là HSKK (ngân hàng luyện) + shadowing tiếng Trung, cùng cờ ra mắt tối (chi tiết ở hskk.spec)
  await page.goto('/vi/hsk/practice');
  await expect(page.getByTestId('practice-dictation-link')).toBeVisible();
  await expect(page.getByTestId('practice-speaking-link')).toHaveAttribute('href', /\/vi\/hsk\/speaking$/);
  await expect(page.getByTestId('practice-shadowing-link')).toHaveAttribute('href', /\/vi\/hsk\/shadowing$/);
});

test('JLPT đọc to: furigana bật/tắt, lang=ja → ghi âm → kết quả 0–5, nhận xét theo chiều, bài mẫu có chú âm', async ({ page }) => {
  test.setTimeout(120_000);
  const missing: string[] = [];
  page.on('console', (m) => {
    if (m.text().includes('MISSING_MESSAGE')) missing.push(m.text());
  });
  await loginViaUi(page, PRO.email, PRO.password);
  await setFlag(page, 'ff.catalog.program.jlpt', true);
  await page.goto('/vi/jlpt/speaking');
  await expect(page.getByTestId('speaking-list')).toBeVisible();
  await expect(page.getByTestId('speaking-practice-note')).toBeVisible();
  for (const type of ['jlpt_read_aloud', 'jlpt_self_intro', 'jlpt_situational', 'jlpt_retell']) await expect(page.getByTestId(`speaking-group-${type}`)).toBeVisible();
  await expectNoSeriousViolations(page, 'JLPT – danh sách luyện nói');
  await expectNoHorizontalOverflow(page, 'JLPT – danh sách luyện nói');

  await page.getByTestId('speaking-group-jlpt_read_aloud').getByTestId('speaking-start').first().click();
  await expect(page.getByTestId('speaking-task-page')).toHaveAttribute('data-task-type', 'jlpt_read_aloud');
  const reading = page.getByTestId('speaking-reading-text');
  await expect(reading).toHaveAttribute('lang', 'ja');
  // Đoạn đọc 01: 「{私|わたし}は{毎朝|まいあさ}…」 – furigana trên chữ Hán, không lộ ngoặc {…|…}
  await expect(reading.getByTestId('ruby').filter({ hasText: '毎朝' }).locator('rt')).toHaveText('まいあさ');
  await expect(reading).not.toContainText('{');
  const toggle = page.getByTestId('speaking-ruby-toggle');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-ruby', 'off');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-ruby', 'on');
  await expectNoSeriousViolations(page, 'JLPT – đọc to');
  await expectNoHorizontalOverflow(page, 'JLPT – đọc to');

  await record(page, 'speaking-recorder', 3_500);
  await page.getByTestId('speaking-recorder-submit').click();
  await expect(page).toHaveURL(/\/vi\/submissions\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('submission-page')).toHaveAttribute('data-status', 'graded', { timeout: 60_000 });
  await expect(page.getByTestId('submission-overall')).toHaveText('4/5');
  await expect(page.getByTestId('submission-criteria')).toHaveCount(0);
  await expect(page.getByTestId('submission-dimensions').getByTestId('dimension-pronunciation')).toBeVisible();
  // Phát âm tiếng Nhật: chữ liền nhau, lang=ja, không band IELTS
  await expect(page.getByTestId('submission-pronunciation')).toHaveAttribute('data-lang', 'ja');
  await expect(page.getByTestId('submission-pronunciation-words')).toHaveAttribute('lang', 'ja');
  await expect(page.getByTestId('annotated-essay')).toHaveAttribute('lang', 'ja');
  const model = page.getByTestId('model-answer-ruby');
  await expect(model).toHaveAttribute('lang', 'ja');
  await expect(model.getByTestId('ruby').filter({ hasText: '日本語' }).locator('rt')).toHaveText('にほんご');
  await expect(page.getByTestId('author-model-answer').getByTestId('ruby').first()).toBeAttached();
  await expectNoSeriousViolations(page, 'JLPT – kết quả luyện nói');
  await expectNoHorizontalOverflow(page, 'JLPT – kết quả luyện nói');
  expect(missing, 'MISSING_MESSAGE').toEqual([]);
});

test('JLPT nghe rồi kể lại / tình huống: audio đoạn nghe (không lộ chữ), tình huống + người nghe có furigana', async ({ page }) => {
  await loginViaUi(page, PRO.email, PRO.password);
  await setFlag(page, 'ff.catalog.program.jlpt', true);
  await page.goto('/vi/jlpt/speaking');
  await page.getByTestId('speaking-group-jlpt_retell').getByTestId('speaking-start').first().click();
  await expect(page.getByTestId('speaking-listen-audio')).toBeAttached();
  // Đoạn nghe 01 bắt đầu 「先週の日曜日、山田さんは…」 – chữ không có trên trang trước khi nộp
  await expect(page.getByTestId('speaking-prompt')).not.toContainText('山田');

  await page.goto('/vi/jlpt/speaking');
  await page.getByTestId('speaking-group-jlpt_situational').getByTestId('speaking-start').first().click();
  const situation = page.getByTestId('speaking-situation');
  await expect(situation).toBeVisible();
  await expect(situation.getByTestId('ruby').first()).toBeAttached();
  await expect(page.getByTestId('speaking-listener')).toContainText('部長');
  await expectNoSeriousViolations(page, 'JLPT – tình huống');
});

test('Shadowing tiếng Nhật: câu có furigana; chấm theo chữ (lang=ja)', async ({ page }) => {
  test.setTimeout(90_000);
  await loginViaUi(page, PRO.email, PRO.password);
  await setFlag(page, 'ff.catalog.program.jlpt', true);
  await page.goto('/vi/jlpt/shadowing');
  await expect(page.getByTestId('shadowing-set')).toHaveCount(2);
  await page.getByTestId('shadowing-set').first().getByTestId('shadowing-open').click();
  const text = page.getByTestId('shadowing-text');
  await expect(text).toHaveAttribute('lang', 'ja');
  // Câu 1: 「おはようございます。{今日|きょう}はいい{天気|てんき}ですね。」
  await expect(text.getByTestId('ruby').filter({ hasText: '天気' }).locator('rt')).toHaveText('てんき');
  await expect(page.getByTestId('shadowing-ruby-toggle')).toBeVisible();
  await record(page, 'shadowing-recorder', 1_500);
  await page.getByTestId('shadowing-recorder-submit').click();
  await expect(page.getByTestId('shadowing-result')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('shadowing-score')).toHaveAttribute('data-lang', 'ja');
  await expect(page.getByTestId('shadowing-score-words').getByTestId('pron-word').first()).toHaveText(/^\S$/u);
  await expectNoSeriousViolations(page, 'JLPT – shadowing');
  await expectNoHorizontalOverflow(page, 'JLPT – shadowing');
});

test('Shadowing HSK qua URL: pinyin của câu, chấm có thanh điệu và "có thể sai thanh"', async ({ page }) => {
  test.setTimeout(90_000);
  await loginViaUi(page, PRO.email, PRO.password);
  await setFlag(page, 'ff.catalog.program.hsk', true);
  await page.goto(`/vi/hsk/shadowing/${HSK_SET_ID}`);
  await expect(page.getByTestId('shadowing-set-page')).toBeVisible();
  await expect(page.getByTestId('shadowing-text')).toHaveAttribute('lang', 'zh');
  await expect(page.getByTestId('shadowing-text')).toHaveText('你今天早上几点起床的？');
  await expect(page.getByTestId('shadowing-pinyin')).toHaveText('Nǐ jīntiān zǎoshang jǐ diǎn qǐchuáng de?');
  await expect(page.getByTestId('shadowing-ruby-toggle')).toHaveCount(0);
  await record(page, 'shadowing-recorder', 1_500);
  await page.getByTestId('shadowing-recorder-submit').click();
  await expect(page.getByTestId('shadowing-result')).toBeVisible({ timeout: 30_000 });
  const tones = page.getByTestId('shadowing-score-tones');
  await expect(tones).toHaveAttribute('lang', 'zh');
  await expect(tones.getByTestId('pron-char').first().getByTestId('pron-pinyin')).toHaveText('nǐ');
  await expect(tones.locator('[data-testid="pron-char"][data-suspect="true"]')).toHaveCount(1);
  await expect(page.getByTestId('shadowing-score-tone-summary')).toContainText('có thể sai thanh');
  await expectNoSeriousViolations(page, 'HSK – shadowing có thanh điệu');
  await expectNoHorizontalOverflow(page, 'HSK – shadowing có thanh điệu');
});
