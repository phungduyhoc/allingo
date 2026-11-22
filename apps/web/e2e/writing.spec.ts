import { expect, test } from '@playwright/test';
import { freshGuestStorage, REAL, startAsGuest } from './helpers';
import { loginViaUi } from './billing-helpers';
import { setFlag } from './s12-helpers';
import { launchYearOff } from './launch-helpers';

/**
 * C4 – Writing có AI chấm: danh sách đề theo chương trình → trình soạn (đếm từ, đồng hồ, nháp) → nộp (202) → chờ chấm
 * (Socket.IO `submission.graded` / polling) → band 4 tiêu chí, lỗi tô sáng → Upgrade your phrasing (not_yet → fixed, lộ gợi ý)
 * → làm lại; Free → CTA nâng cấp. Mock: chấm bằng luật (src/mock/writing.ts). API thật: AI mock của API (AI_PROVIDER=mock),
 * tài khoản `learner_pro@allingo.dev` (seed demo C4 cấp thêm Pro IELTS).
 */

const PRO = { email: 'learner_pro@allingo.dev', password: 'Allingo@2026' };
/** Bài Task 2 tự viết (~270 từ) có lỗi "people is" để luật chấm (mock/API mock) đánh dấu */
const ESSAY = Array.from({ length: 9 }, (_, i) =>
  i === 0
    ? 'Many people is convinced that universities should require students to complete unpaid community work before they graduate, because it builds character.'
    : `Paragraph ${i + 1} explains another reason with a clear example from student life, showing how volunteering changes attitudes and builds practical skills for work.`,
).join(' ');

// v1.2 – R1: "Free → CTA nâng cấp" là luồng ngoài năm ra mắt (năm ra mắt: khách được mời đăng ký – launch.spec)
launchYearOff();

test.beforeEach(async ({ page }) => {
  await freshGuestStorage(page);
});

test('IELTS Task 2: viết → nộp → band theo tiêu chí → tự sửa lỗi → làm lại', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/vi/login');
  await loginViaUi(page, PRO.email, PRO.password);
  await setFlag(page, 'ff.catalog.program.ielts', true);

  await page.goto('/vi/ielts/writing');
  await expect(page.getByTestId('writing-list')).toBeVisible();
  const group = page.getByTestId('writing-group-ielts_task2');
  await expect(group).toBeVisible();
  await group.getByTestId('writing-start').first().click();

  await expect(page.getByTestId('writing-editor')).toHaveAttribute('data-task-type', 'ielts_task2');
  await expect(page.getByTestId('writing-submit')).toBeDisabled();
  // Đợt 1 – dàn ý của tôi (tuỳ chọn): mở ô, điền luận điểm + ý 1
  await page.getByTestId('writing-outline-toggle').click();
  await page.getByTestId('outline-thesis').fill('Community work should be encouraged, not required');
  await page.getByTestId('outline-point-0').fill('builds character and skills');
  await page.getByTestId('writing-textarea').fill(ESSAY);
  const words = Number(await page.getByTestId('writing-word-count').getAttribute('data-words'));
  expect(words).toBeGreaterThanOrEqual(200);
  await expect(page.getByTestId('writing-timer')).toBeVisible();
  // Nháp tự lưu: tải lại vẫn còn bài
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.getByTestId('writing-textarea')).toHaveValue(ESSAY);
  await expect(page.getByTestId('outline-thesis')).toHaveValue('Community work should be encouraged, not required');

  await page.getByTestId('writing-submit').click();
  await expect(page).toHaveURL(/\/vi\/submissions\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('submission-page')).toHaveAttribute('data-status', 'graded', { timeout: 60_000 });
  await expect(page.getByTestId('submission-overall')).toHaveText(/^\d\.\d$/);
  await expect(page.getByTestId('submission-criteria').locator('[data-testid^="criterion-"]')).toHaveCount(4);
  await expect(page.getByTestId('model-answer')).toBeVisible();
  // D7: hướng dẫn làm bài của tác giả cho đề đã nộp
  await expect(page.getByTestId('author-guide')).toBeVisible();
  await expect(page.getByTestId('author-guide-text')).not.toBeEmpty();
  await expect(page.getByTestId('submission-outline')).toContainText('Community work should be encouraged, not required');
  await expect(page.getByTestId('submission-outline')).toContainText('builds character and skills');

  // Upgrade your phrasing: giữ nguyên lỗi → chưa sửa, gợi ý còn ẩn; sửa đúng → fixed + lộ gợi ý
  const err = page.getByTestId('essay-error').filter({ hasText: 'people is' }).first();
  await err.click();
  const panel = page.getByTestId('phrasing-panel');
  await expect(panel).toBeVisible();
  await panel.getByTestId('phrasing-input').fill('Many people is convinced that universities should require community work.');
  await panel.getByTestId('phrasing-submit').click();
  await expect(panel.getByTestId('phrasing-verdict')).toHaveAttribute('data-verdict', 'not_yet');
  await expect(panel.getByTestId('phrasing-suggestion')).toHaveCount(0);
  await panel.getByTestId('phrasing-input').fill('Many people are convinced that universities should require community work.');
  await panel.getByTestId('phrasing-submit').click();
  await expect(panel.getByTestId('phrasing-verdict')).toHaveAttribute('data-verdict', 'fixed');
  await expect(panel.getByTestId('phrasing-suggestion')).toContainText('people are');

  // Làm lại cùng đề → bài mới liên kết bài gốc, hiển thị chênh lệch band
  await page.getByTestId('submission-redo').click();
  await expect(page.getByTestId('writing-editor')).toBeVisible();
  await expect(page.getByTestId('writing-textarea')).toHaveValue(ESSAY);
  // Làm lại: dàn ý bài gốc điền sẵn
  await expect(page.getByTestId('outline-thesis')).toHaveValue('Community work should be encouraged, not required');
  await page.getByTestId('writing-textarea').fill(`${ESSAY} In conclusion, a flexible and voluntary scheme with real incentives is fairer for everyone.`);
  await page.getByTestId('writing-submit').click();
  await expect(page.getByTestId('submission-page')).toHaveAttribute('data-status', 'graded', { timeout: 60_000 });
  await expect(page.getByTestId('submission-delta')).toBeVisible();

  // Lịch sử trên trang danh sách
  await page.goto('/vi/ielts/writing');
  await expect(page.getByTestId('writing-history-item')).toHaveCount(2);
});

test('TOEIC Q1–5: Free → CTA nâng cấp, không tạo bài', async ({ page }) => {
  test.skip(REAL, 'Khách Free trên API thật cần nội dung TOEIC Writing seed – kiểm ở integration test API');
  await startAsGuest(page);
  await page.goto('/vi/toeic/writing');
  const group = page.getByTestId('writing-group-toeic_w_q1_5');
  await expect(group).toBeVisible();
  await group.getByTestId('writing-start').first().click();
  await expect(page.getByTestId('writing-keywords')).toBeVisible();
  await page.getByTestId('writing-textarea').fill('A woman is watering a plant near the window.');
  await page.getByTestId('writing-submit').click();
  await expect(page.getByTestId('writing-upgrade')).toBeVisible();
  await expect(page.getByTestId('upgrade-cta')).toHaveAttribute('href', /\/pricing$/);
});

test('Trang Luyện tập có lối vào Writing', async ({ page }) => {
  await startAsGuest(page);
  await page.goto('/vi/toeic/practice');
  await expect(page.getByTestId('practice-writing-link')).toHaveAttribute('href', /\/vi\/toeic\/writing$/);
});
