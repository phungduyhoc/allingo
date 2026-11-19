import { expect, test, type Page } from '@playwright/test';
import { freshGuestStorage, REAL } from './helpers';
import { apiCall, registerNewUser } from './billing-helpers';
import { setFlag } from './s12-helpers';
import { expectNoHorizontalOverflow, expectNoSeriousViolations } from './ielts-helpers';

/**
 * Đợt 4 – JLPT N3 / HSK 3 (mock): mở đề mini theo cấp, chú âm furigana trong đoạn đọc + nút ẩn/hiện, renderer sắp xếp câu và gõ
 * chữ Hán (HSK 3 书写), nộp → thẻ điểm theo cấp (tổng /180 hoặc /300, từng phần + điểm sàn, đạt/chưa đạt ước tính). Quy đổi thật
 * kiểm ở integration test d4-jlpt-hsk (API) và packages/scoring.
 */

async function goToQuestion(page: Page, n: number, isMobile: boolean) {
  if (isMobile) {
    await page.getByRole('button', { name: 'Mở danh sách câu' }).click();
    await page.getByRole('dialog').getByTestId(`grid-${n}`).click();
  } else {
    await page.locator('aside').getByTestId(`grid-${n}`).click();
  }
}

async function startMini(page: Page, program: 'jlpt' | 'hsk', code: string): Promise<string> {
  await setFlag(page, `ff.catalog.program.${program}`, true);
  await page.goto(`/vi/${program}/test-sets`);
  await page.getByTestId(`test-set-${code}`).getByRole('button', { name: /Bắt đầu/ }).click();
  await page.getByTestId('mode-practice').click();
  await page.getByTestId('start-attempt').click();
  await expect(page).toHaveURL(/\/vi\/attempts\/[0-9a-f-]+$/);
  await expect(page.getByTestId('attempt-runner')).toBeVisible();
  return page.url().split('/').pop()!;
}

test.beforeEach(async ({ page }) => {
  test.skip(REAL, 'Đề JLPT/HSK thật chạy ở integration test d4-jlpt-hsk');
  await freshGuestStorage(page);
});

test('JLPT N3 mini: furigana trong đoạn đọc, nút ẩn chú âm, kết quả theo ba phần × 60', async ({ page }, info) => {
  test.setTimeout(120_000);
  const isMobile = info.project.name === 'mobile';
  await registerNewUser(page, 'jlpt');
  const attemptId = await startMini(page, 'jlpt', 'jlpt-n3-mini-01');
  // Câu 10: đoạn "料理を始めて変わったこと" có chú âm 実家（じっか）
  await goToQuestion(page, 10, isMobile);
  const ruby = page.getByTestId('ruby').filter({ hasText: '実家' });
  await expect(ruby.first()).toBeAttached();
  await expect(ruby.first().locator('rt')).toHaveText('じっか');
  const toggle = page.getByTestId('ruby-toggle');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-ruby', 'off');
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-ruby', 'on');
  await expectNoSeriousViolations(page, 'JLPT – màn làm bài');

  expect((await apiCall(page, 'POST', `/attempts/${attemptId}/submit`, {})).status).toBe(200);
  await page.goto(`/vi/attempts/${attemptId}/result`);
  const card = page.getByTestId('points-card');
  await expect(card).toHaveAttribute('data-program', 'jlpt');
  await expect(card).toContainText('JLPT N3');
  await expect(page.getByTestId('points-total')).toHaveText('0');
  await expect(page.getByTestId('points-failed')).toBeVisible();
  for (const key of ['language_knowledge', 'reading', 'listening']) await expect(page.getByTestId(`points-section-${key}`)).toHaveAttribute('data-meets-min', 'false');
  await expectNoSeriousViolations(page, 'JLPT – kết quả');
  await expectNoHorizontalOverflow(page, 'JLPT – kết quả');

  // D8 – Xem lại: transcript 聴解 có furigana ({会社|かいしゃ}…), lang=ja, nút ẩn/hiện ngay trên transcript; không lộ ngoặc {…|…}
  await page.goto(`/vi/attempts/${attemptId}/review`);
  const transcript = page.getByTestId('review-audio-group').first().getByTestId('transcript');
  await expect(transcript).toBeVisible();
  await expect(transcript.locator('ol')).toHaveAttribute('lang', 'ja');
  await expect(transcript.getByTestId('ruby').filter({ hasText: '会社' }).first().locator('rt')).toHaveText('かいしゃ');
  await expect(transcript).not.toContainText('{');
  await expect(transcript.getByTestId('transcript-speaker').first()).toHaveText('ナレーター');
  await transcript.getByTestId('transcript-ruby-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-ruby', 'off');
  await transcript.getByTestId('transcript-ruby-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-ruby', 'on');
  await expectNoSeriousViolations(page, 'JLPT – xem lại transcript');
});

test('D8 – chép chính tả JLPT: gõ cách đọc kana cho chữ Hán có furigana → đúng; HSK đếm theo chữ', async ({ page }) => {
  test.setTimeout(120_000);
  await registerNewUser(page, 'jlpt-dict');
  await setFlag(page, 'ff.catalog.program.jlpt', true);
  await page.goto('/vi/jlpt/dictation');
  await expect(page.getByTestId('dictation-card')).toBeVisible();
  // Câu mock 1 = lời thoại l01 「田中さん、明日の会議の準備、お願いできる？」 – 18 chữ (dấu câu không tính)
  await expect(page.getByTestId('dictation-count')).toHaveText('18 chữ');
  const input = page.getByTestId('dictation-input');
  await expect(input).toHaveAttribute('lang', 'ja');
  // Shift+Enter xuống dòng, không kiểm tra
  await input.fill('たなかさん');
  await input.press('Shift+Enter');
  await expect(page.getByTestId('dictation-result')).toHaveCount(0);
  // Gõ toàn bộ bằng kana (không chuyển chữ Hán), dấu câu khác bản gốc → vẫn đúng; Enter để kiểm tra
  await input.fill('たなかさん あしたのかいぎのじゅんび おねがいできる');
  await input.press('Enter');
  const result = page.getByTestId('dictation-result');
  await expect(result).toHaveAttribute('data-correct', 'true');
  await expect(result).toContainText('100%');
  await expect(page.getByTestId('dictation-diff')).toHaveAttribute('data-unit', 'char');
  // 14 đơn vị: 4 nhóm chú âm (田中 明日 会議 準備) + お願 tách 願 + kana
  await expect(result.locator('[data-testid="dictation-word"][data-status="correct"]')).toHaveCount(14);
  const kaigi = result.getByTestId('ruby').filter({ hasText: '会議' });
  await expect(kaigi.locator('rt')).toHaveText('かいぎ');
  await expectNoSeriousViolations(page, 'JLPT – chép chính tả');
  await expectNoHorizontalOverflow(page, 'JLPT – chép chính tả');

  // Câu tiếp 「はい。資料のコピーと、会議室の予約ですね。」: sai hai chữ kana ngoài nhóm chú âm (と→を, ね→よ) → chưa đạt
  await page.getByTestId('dictation-next').click();
  await page.getByTestId('dictation-input').fill('はい。しりょうのコピーを、かいぎしつのよやくですよ');
  await page.getByTestId('dictation-check').click();
  await expect(result).toHaveAttribute('data-correct', 'false');
  await expect(result.locator('[data-testid="dictation-word"][data-status="wrong"]')).toHaveCount(2);

  // HSK: câu tiếng Trung đếm theo chữ, ô nhập lang=zh
  await setFlag(page, 'ff.catalog.program.hsk', true);
  await page.goto('/vi/hsk/dictation');
  await expect(page.getByTestId('dictation-count')).toHaveText('11 chữ');
  await expect(page.getByTestId('dictation-input')).toHaveAttribute('lang', 'zh');
  await page.getByTestId('dictation-input').fill('你好，请问去火车站怎么走？');
  await page.getByTestId('dictation-input').press('Enter');
  await expect(page.getByTestId('dictation-result')).toHaveAttribute('data-correct', 'true');
});

test('HSK 3 mini: sắp xếp câu + gõ chữ Hán tự chấm, kết quả Nghe · Đọc · Viết /300', async ({ page }, info) => {
  test.setTimeout(120_000);
  const isMobile = info.project.name === 'mobile';
  await registerNewUser(page, 'hsk');
  const attemptId = await startMini(page, 'hsk', 'hsk3-mini-01');

  // Câu 13: 完成句子 – bấm từ theo thứ tự đúng "我已经把作业写完了"
  await goToQuestion(page, 13, isMobile);
  await expect(page.getByTestId('ordering')).toBeVisible();
  for (const k of ['w1', 'w2', 'w3', 'w4']) await page.getByTestId(`ordering-pool-${k}`).click();
  await expect(page.getByTestId('ordering-preview')).toContainText('我已经把作业写完了');
  await page.getByTestId('ordering-picked-w4').click();
  await expect(page.getByTestId('ordering-pool-w4')).toBeVisible();
  await page.getByTestId('ordering-pool-w4').click();
  await expectNoSeriousViolations(page, 'HSK – sắp xếp câu');

  // Câu 14: 看拼音写汉字 – chữ đích không hiển thị, chỉ có pinyin
  await goToQuestion(page, 14, isMobile);
  await expect(page.getByTestId('handwriting-reading')).toHaveText('guān');
  await expect(page.getByTestId('question-card')).not.toContainText('关');
  await page.getByTestId('handwriting-input').fill('关');
  await expectNoSeriousViolations(page, 'HSK – viết chữ');
  await expectNoHorizontalOverflow(page, 'HSK – viết chữ');

  // Chờ lưu nháp rồi nộp (Practice: không bắt buộc kiểm tra từng câu)
  await page.waitForTimeout(1500);
  expect((await apiCall(page, 'POST', `/attempts/${attemptId}/submit`, {})).status).toBe(200);
  await page.goto(`/vi/attempts/${attemptId}/result`);
  await expect(page.getByTestId('points-card')).toHaveAttribute('data-program', 'hsk');
  await expect(page.getByTestId('points-card')).toContainText('HSK 3');
  await expect(page.getByTestId('points-section-writing')).toContainText('100');
  await expect(page.getByTestId('points-pass-mark')).toContainText('180');
  await expectNoSeriousViolations(page, 'HSK – kết quả');
});
