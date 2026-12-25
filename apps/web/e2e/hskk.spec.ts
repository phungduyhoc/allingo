import { expect, type Page, test } from '@playwright/test';
import { freshGuestStorage, REAL } from './helpers';
import { loginViaUi } from './billing-helpers';
import { setFlag } from './s12-helpers';
import { expectNoHorizontalOverflow, expectNoSeriousViolations } from './ielts-helpers';

/**
 * D8 – Giai đoạn 5b (mock): HSKK trên web – danh sách đề HSK có đề HSKK Sơ cấp/Trung cấp (chỉ Exam Mode), làm đề 27 bước
 * nghe (audio phát MỘT lần) → chuẩn bị → nói (cờ `mock.sw_fast`: nghe 2 s, chuẩn bị 1 s, nói 2 s; micro giả của Chromium), kết quả
 * 0–100 + Đạt/Chưa đạt + điểm từng phần, thống kê HSK; ngân hàng luyện (nghe lại được, câu nghe + pinyin chỉ sau khi nộp, cảnh báo
 * nhắc lại chưa đủ, thanh điệu). Luồng thật (grade_speaking_hskk, URL audio theo cửa sổ nghe) kiểm ở integration test d8-hskk.
 */

const PRO = { email: 'learner_pro@allingo.dev', password: 'Allingo@2026' };
/** Câu nghe (bí mật trước khi nộp) – đề Sơ cấp 01 câu 2 và câu luyện nhắc lại Sơ cấp đầu tiên (content/hskk) */
const BEGINNER_Q2_HEARD = '我家有四口人';
const PRACTICE_REPEAT_HEARD = '我姐姐在医院工作。';
const PRACTICE_REPEAT_PINYIN = 'Wǒ jiějie zài yīyuàn gōngzuò.';

/**
 * Ghi âm khoảng `ms` mili giây trong RecorderPanel `testId` rồi dừng (câu nhắc lại không có thời gian chuẩn bị). Không chờ cố định
 * hộp đồng ý giọng nói (tài khoản demo đã đồng ý) – thời lượng ghi âm sát `ms` để kiểm ngưỡng "nhắc lại chưa đủ" của mock.
 */
async function record(page: Page, testId: string, ms: number): Promise<void> {
  await page.getByTestId(`${testId}-start`).click();
  const consent = page.getByTestId('voice-consent-accept');
  const timer = page.getByTestId(`${testId}-timer`);
  await expect(consent.or(timer)).toBeVisible();
  if (await consent.isVisible().catch(() => false)) await consent.click();
  await expect(timer).toBeVisible();
  await page.waitForTimeout(ms);
  await page.getByTestId(`${testId}-stop`).click();
  await expect(page.getByTestId(`${testId}-playback`)).toBeVisible();
}

async function openHsk(page: Page): Promise<void> {
  await loginViaUi(page, PRO.email, PRO.password);
  await setFlag(page, 'ff.catalog.program.hsk', true);
}

test.beforeEach(async ({ page }) => {
  test.skip(REAL, 'HSKK trên API thật kiểm ở integration test d8-hskk (đồng hồ thật 17–21 phút)');
  await freshGuestStorage(page);
});

test('HSK: danh sách đề có HSKK Sơ cấp/Trung cấp; đề HSKK chỉ mở Exam Mode, đề HSK 3 vẫn có Luyện tập', async ({ page }) => {
  await openHsk(page);
  await page.goto('/vi/hsk/test-sets');
  const beginner = page.getByTestId('test-set-hskk-beginner-01');
  await expect(beginner.getByTestId('test-set-level')).toHaveText('HSKK Sơ cấp');
  await expect(beginner).toContainText('27 câu');
  await expect(page.getByTestId('test-set-hskk-intermediate-01').getByTestId('test-set-level')).toHaveText('HSKK Trung cấp');
  await expect(page.getByTestId('test-set-hsk3-full-01')).toBeVisible();
  await expectNoSeriousViolations(page, 'HSK – danh sách đề có HSKK');
  await expectNoHorizontalOverflow(page, 'HSK – danh sách đề có HSKK');

  await beginner.getByRole('button', { name: /Bắt đầu/ }).click();
  await expect(page.getByTestId('mode-exam')).toBeVisible();
  await expect(page.getByTestId('mode-practice')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Viết HSK 3 tự chấm – không theo bước → vẫn chọn được Luyện tập
  await page.getByTestId('test-set-hsk3-full-01').getByRole('button', { name: /Bắt đầu/ }).click();
  await expect(page.getByTestId('mode-practice')).toBeVisible();
});

test('Đề HSKK Sơ cấp 27 bước: nghe một lần → nói, pinyin câu hỏi; nộp tự động → 0–100, Đạt, điểm từng phần; thống kê HSK /100', async ({ page }) => {
  test.setTimeout(300_000);
  await openHsk(page);
  await setFlag(page, 'mock.sw_fast', true);
  await page.goto('/vi/hsk/test-sets');
  await page.getByTestId('test-set-hskk-beginner-01').getByRole('button', { name: /Bắt đầu/ }).click();
  await page.getByTestId('start-attempt').click();
  await expect(page).toHaveURL(/\/vi\/attempts\/[0-9a-f-]+$/);

  const exam = page.getByTestId('sw-exam');
  await expect(exam).toHaveAttribute('data-kind', 'hskk');
  await expect(page.getByTestId('sw-progress')).toContainText('/27');
  const step = page.getByTestId('sw-step');
  // Bước 2 do client mở (step_start) → URL audio lấy lại qua /media → phát một lần (bị chặn tự phát → nút Phát)
  await expect(step).toHaveAttribute('data-step', 's2', { timeout: 30_000 });
  await expect(step).toHaveAttribute('data-section', 'hskk_repeat');
  await expect(page.getByTestId('sw-part')).toContainText('Nghe nhắc lại');
  await expect(page.getByTestId('sw-stem')).toHaveAttribute('lang', 'zh-CN');
  const listen = page.getByTestId('hskk-listen');
  await expect(listen).toHaveAttribute('data-state', /playing|played|blocked/, { timeout: 5_000 });
  if ((await listen.getAttribute('data-state')) === 'blocked') await page.getByTestId('hskk-play').click();
  await expect(listen).toHaveAttribute('data-state', /playing|played/);
  // Không bao giờ hiện chữ câu nghe khi đang thi
  await expect(step).not.toContainText(BEGINNER_Q2_HEARD);
  await expect(step).toHaveAttribute('data-phase', 'record', { timeout: 5_000 });
  await expect(listen).toHaveAttribute('data-state', 'played');

  await expect(step).toHaveAttribute('data-step', 's16', { timeout: 120_000 });
  await expect(step).toHaveAttribute('data-section', 'hskk_listen_answer');
  // 回答问题: câu hỏi + pinyin bật/tắt, không có pha nghe
  await expect(step).toHaveAttribute('data-step', 's26', { timeout: 120_000 });
  await expect(page.getByTestId('sw-questions')).toContainText('请介绍一下你的家人。');
  await expect(page.getByTestId('sw-question-pinyin')).toHaveText('Qǐng jièshào yīxià nǐ de jiārén.');
  await expect(page.getByTestId('hskk-listen')).toHaveCount(0);
  await page.getByTestId('sw-pinyin-toggle').click();
  await expect(page.getByTestId('sw-question-pinyin')).toHaveCount(0);
  await page.getByTestId('sw-pinyin-toggle').click();
  await expect(page.getByTestId('sw-question-pinyin')).toBeVisible();

  await expect(page).toHaveURL(/\/vi\/attempts\/[0-9a-f-]+\/result$/, { timeout: 60_000 });
  const result = page.getByTestId('sw-result');
  await expect(result).toHaveAttribute('data-kind', 'hskk');
  await expect(result).toHaveAttribute('data-status', 'graded', { timeout: 20_000 });
  await expect(page.getByTestId('sw-scaled')).toHaveText(/^\d{1,3}$/);
  await expect(page.getByTestId('sw-scale-max')).toHaveText('/ 100');
  await expect(page.getByTestId('sw-pass')).toHaveAttribute('data-passed', 'true');
  await expect(page.getByTestId('sw-pass-badge')).toHaveText('Đạt');
  await expect(page.getByTestId('sw-level-code')).toContainText('HSKK Sơ cấp');
  await expect(page.getByTestId('sw-part')).toHaveCount(3);
  await expect(page.locator('[data-testid="sw-part"][data-section="hskk_answer_question"]').getByTestId('sw-part-points')).toHaveText(/\/40$/);
  await expect(page.getByTestId('sw-item')).toHaveCount(27);
  // Bước đầu có thể đã qua trong lúc trang dịch lần đầu (dev server) – mọi bước sau phải được chấm
  expect(await page.locator('[data-testid="sw-item"][data-status="graded"]').count()).toBeGreaterThanOrEqual(26);
  await expect(page.getByTestId('sw-back-to-tests')).toHaveAttribute('href', /\/vi\/hsk\/test-sets$/);
  await expectNoSeriousViolations(page, 'HSKK – kết quả');
  await expectNoHorizontalOverflow(page, 'HSKK – kết quả');

  await page.goto('/vi/hsk/test-sets');
  await expect(page.getByTestId('test-set-hskk-beginner-01')).toContainText(/Cao nhất \d{1,3}\/100/);

  await page.goto('/vi/hsk/stats');
  await expect(page.getByTestId('sw-scores')).toHaveAttribute('data-kind', 'hskk');
  const value = page.getByTestId('sw-score-speaking-value');
  await expect(value).toHaveAttribute('data-max', '100');
  await expect(value).toContainText('/ 100');
  await expect(page.getByTestId('sw-score-writing')).toHaveCount(0);
  await expectNoSeriousViolations(page, 'HSK – thống kê HSKK');
});

test('a11y + không tràn ngang: màn làm đề HSKK Trung cấp (đồng hồ thật – bước nghe nhắc lại)', async ({ page }) => {
  await openHsk(page);
  await page.goto('/vi/hsk/test-sets');
  await page.getByTestId('test-set-hskk-intermediate-01').getByRole('button', { name: /Bắt đầu/ }).click();
  await page.getByTestId('start-attempt').click();
  await expect(page.getByTestId('sw-exam')).toHaveAttribute('data-kind', 'hskk');
  await expect(page.getByTestId('sw-progress')).toContainText('/14');
  await expect(page.getByTestId('sw-step')).toHaveAttribute('data-section', 'hskk_repeat');
  await expect(page.getByTestId('hskk-listen')).toBeVisible();
  await expectNoSeriousViolations(page, 'HSKK – màn làm đề');
  await expectNoHorizontalOverflow(page, 'HSKK – màn làm đề');
});

test('Luyện HSKK: thẻ Speaking + Shadowing ở Luyện tập HSK; nhắc lại nghe lại được → chấm: câu đã nghe + pinyin, cảnh báo, thanh điệu', async ({ page }) => {
  test.setTimeout(120_000);
  const missing: string[] = [];
  page.on('console', (m) => {
    if (m.text().includes('MISSING_MESSAGE')) missing.push(m.text());
  });
  await openHsk(page);
  await page.goto('/vi/hsk/practice');
  await expect(page.getByTestId('practice-speaking-link')).toHaveAttribute('href', /\/vi\/hsk\/speaking$/);
  await expect(page.getByTestId('practice-speaking-link')).toContainText('HSKK');
  await page.getByTestId('practice-shadowing-link').click();
  await expect(page).toHaveURL(/\/vi\/hsk\/shadowing$/);
  await expect(page.getByTestId('shadowing-set').first()).toBeVisible();

  await page.goto('/vi/hsk/speaking');
  await expect(page.getByTestId('speaking-hskk-note')).toBeVisible();
  for (const type of ['hskk_b_repeat', 'hskk_b_listen_answer', 'hskk_b_answer', 'hskk_i_repeat', 'hskk_i_picture', 'hskk_i_answer']) await expect(page.getByTestId(`speaking-group-${type}`)).toBeVisible();
  await expect(page.getByTestId('speaking-group-hskk_b_repeat')).toContainText('HSKK Sơ cấp – Nghe nhắc lại');
  await expectNoSeriousViolations(page, 'HSKK – ngân hàng luyện');
  await expectNoHorizontalOverflow(page, 'HSKK – ngân hàng luyện');

  // 回答问题: câu hỏi có pinyin (bật/tắt); 看图说话: tranh
  await page.getByTestId('speaking-group-hskk_b_answer').getByTestId('speaking-start').first().click();
  await expect(page.getByTestId('speaking-question-pinyin').first()).toBeVisible();
  await page.getByTestId('speaking-pinyin-toggle').click();
  await expect(page.getByTestId('speaking-question-pinyin')).toHaveCount(0);
  await page.getByTestId('speaking-pinyin-toggle').click();
  await expect(page.getByTestId('speaking-question-pinyin').first()).toBeVisible();
  await page.goto('/vi/hsk/speaking');
  await page.getByTestId('speaking-group-hskk_i_picture').getByTestId('speaking-start').first().click();
  await expect(page.getByTestId('speaking-prompt').getByRole('img')).toBeVisible();
  await expectNoSeriousViolations(page, 'HSKK – nhìn tranh nói');

  await page.goto('/vi/hsk/speaking');
  await page.getByTestId('speaking-group-hskk_b_repeat').getByTestId('speaking-start').first().click();
  await expect(page.getByTestId('speaking-task-page')).toHaveAttribute('data-task-type', 'hskk_b_repeat');
  await expect(page.getByTestId('speaking-stem')).toHaveAttribute('lang', 'zh-CN');
  // Luyện tập: nghe lại được (phòng thi chỉ một lần); chữ câu nghe không có trước khi nộp
  const listen = page.getByTestId('speaking-listen');
  await page.getByTestId('speaking-listen-play').click();
  await expect(listen).toHaveAttribute('data-plays', '1');
  await page.getByTestId('speaking-listen-play').click();
  await expect(listen).toHaveAttribute('data-plays', '2');
  await expect(page.getByTestId('speaking-prompt')).not.toContainText(PRACTICE_REPEAT_HEARD);
  await expectNoSeriousViolations(page, 'HSKK – luyện nghe nhắc lại');
  await expectNoHorizontalOverflow(page, 'HSKK – luyện nghe nhắc lại');

  // Ghi âm ngắn (< 3 s – mock coi như chưa nhắc lại được nửa câu) → trần 2/4 + cảnh báo repeat_incomplete
  await record(page, 'speaking-recorder', 1_800);
  await page.getByTestId('speaking-recorder-submit').click();
  await expect(page).toHaveURL(/\/vi\/submissions\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('submission-page')).toHaveAttribute('data-status', 'graded', { timeout: 60_000 });
  await expect(page.getByTestId('submission-overall')).toHaveText('2/4');
  await expect(page.getByTestId('submission-warnings')).toContainText('chưa được một nửa');
  await expect(page.getByTestId('submission-dimensions').getByTestId('dimension-pronunciation_tones')).toContainText('Phát âm & thanh điệu');
  // Câu đã nghe + pinyin chỉ mở sau khi nộp
  await expect(page.getByTestId('submission-heard-text')).toHaveText(PRACTICE_REPEAT_HEARD);
  await expect(page.getByTestId('submission-heard-text')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.getByTestId('submission-heard-pinyin')).toHaveText(PRACTICE_REPEAT_PINYIN);
  await expect(page.getByTestId('model-answer-pinyin')).toHaveText(PRACTICE_REPEAT_PINYIN);
  await expect(page.getByTestId('author-model-pinyin')).toHaveText(PRACTICE_REPEAT_PINYIN);
  await page.getByTestId('submission-heard-pinyin-toggle').click();
  await expect(page.getByTestId('submission-heard-pinyin')).toHaveCount(0);
  await expect(page.getByTestId('model-answer-pinyin')).toHaveCount(0);
  await page.getByTestId('submission-heard-pinyin-toggle').click();
  // Thanh điệu (G4) với kết quả HSKK: lưới pinyin + "có thể sai thanh"
  const tones = page.getByTestId('submission-pronunciation-tones');
  await expect(tones).toHaveAttribute('lang', 'zh');
  await expect(tones.getByTestId('pron-char').first().getByTestId('pron-pinyin')).toHaveText('wǒ');
  await expect(page.getByTestId('submission-pronunciation-tone-summary')).toContainText('có thể sai thanh');
  await expectNoSeriousViolations(page, 'HSKK – kết quả luyện nhắc lại');
  await expectNoHorizontalOverflow(page, 'HSKK – kết quả luyện nhắc lại');
  expect(missing, 'MISSING_MESSAGE').toEqual([]);
});
