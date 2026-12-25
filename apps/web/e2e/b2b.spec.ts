import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, apiCall, loginViaUi, logoutViaUi, registerNewUser } from './billing-helpers';
import { freshGuestStorage, REAL } from './helpers';

/**
 * Đợt 3 – B2B (mock): quản trị tổ chức mời học viên vào lớp + giao bài → học viên chấp nhận lời mời, làm đề được giao (tự hoàn
 * thành) → báo cáo lớp + CSV; giáo viên chỉ thấy lớp mình; admin Allingo cấp seat. RLS/seat/quyền thật kiểm ở integration test
 * d3-b2b-orgs và d3-b2b-assignments (API chạy bằng vai trò allingo_app).
 */
const DEMO_PASSWORD = 'Allingo@2026';
const ORG = 'Trung tâm Ngoại ngữ ABC (demo)';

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

/** Token lời mời chỉ có trong "email" – mock lưu ở trạng thái localStorage */
async function inviteToken(page: Page, email: string): Promise<string> {
  const token = await page.evaluate((e) => {
    const s = JSON.parse(window.localStorage.getItem('allingo.mock.v1') ?? '{}') as { b2b?: { invites?: Record<string, { email: string; token: string; status: string }> } };
    return Object.values(s.b2b?.invites ?? {}).find((i) => i.email === e && i.status === 'pending')?.token ?? null;
  }, email.toLowerCase());
  expect(token).toBeTruthy();
  return token!;
}

async function openDemoOrg(page: Page): Promise<void> {
  await page.goto('/vi/org');
  await expect(page.getByTestId('org-home')).toBeVisible();
  const card = page.getByTestId('org-list').locator('li', { hasText: ORG });
  await card.getByRole('link').click();
  await expect(page.getByTestId('org-detail')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await freshGuestStorage(page);
});

test('tổ chức: mời học viên + giao bài → học viên chấp nhận, làm bài → báo cáo + CSV', async ({ page }, info) => {
  test.skip(REAL, 'Luồng B2B với dữ liệu thật kiểm ở integration test d3-b2b-* (vai trò allingo_app)');
  test.setTimeout(180_000);
  const learnerEmail = await registerNewUser(page, 'b2b-learner');
  await logoutViaUi(page);

  // ---- Quản trị tổ chức: seat, lớp, mời học viên, giao bài
  await loginViaUi(page, 'org_admin@allingo.dev', DEMO_PASSWORD);
  await openDemoOrg(page);
  await expect(page.getByTestId('org-detail')).toHaveAttribute('data-role', 'org_admin');
  await expect(page.getByTestId('org-seats-used')).toHaveText('0/30');
  await expectAccessible(page, 'chi tiết tổ chức');
  await page.getByTestId('org-tab-members').click();
  await expect(page.getByTestId('member-row')).toHaveCount(2);
  await page.getByTestId('org-tab-classes').click();
  await page.getByTestId('class-list').getByRole('link').first().click();
  await expect(page.getByTestId('class-detail')).toBeVisible();

  await page.getByTestId('learner-emails').fill(learnerEmail);
  await page.getByTestId('learner-invite').click();
  await expect(page.getByText('Đã gửi 1 lời mời.')).toBeVisible();

  await page.getByTestId('class-tab-assignments').click();
  await expect(page.getByTestId('assignment-row')).toHaveCount(2);
  // Bài thêm là Writing lẻ (đề luyện Part 5 đã có trong bài demo – cùng đề thì một lượt làm hoàn thành cả hai)
  await page.getByTestId('as-type').selectOption('writing');
  await expect.poll(() => page.getByTestId('as-ref').locator('option').count()).toBeGreaterThan(1);
  await page.getByTestId('as-ref').selectOption({ index: 1 });
  await page.getByTestId('as-title').fill('Bài thêm cuối tuần');
  await page.getByTestId('as-create').click();
  await expect(page.getByTestId('assignment-row')).toHaveCount(3);
  await expectAccessible(page, 'giao bài');

  const token = await inviteToken(page, learnerEmail);
  await logoutViaUi(page);

  // ---- Học viên: chấp nhận lời mời → bài được giao → làm đề → tự hoàn thành
  await loginViaUi(page, learnerEmail);
  await page.goto(`/vi/org-invites/${token}`);
  await expect(page.getByTestId('invite-accept')).toHaveAttribute('data-status', 'pending');
  await expect(page.getByTestId('invite-org')).toHaveText(ORG);
  await expectAccessible(page, 'lời mời');
  await page.getByTestId('invite-accept-btn').click();
  await expect(page).toHaveURL(/\/vi\/assignments$/);
  await expect(page.getByTestId('my-assignment')).toHaveCount(3);
  if (info.project.name === 'chromium') await expect(page.getByTestId('nav-org')).toHaveAttribute('href', '/vi/assignments');
  await expectAccessible(page, 'bài được giao');

  await page.getByTestId('my-assignment').filter({ hasText: 'Luyện Part 5 – tuần 1' }).getByTestId('assignment-start').click();
  await page.getByTestId('mode-practice').click();
  await page.getByTestId('start-attempt').click();
  await expect(page).toHaveURL(/\/vi\/attempts\/[0-9a-f-]+$/);
  const attemptId = page.url().split('/').pop()!;
  expect((await apiCall(page, 'POST', `/attempts/${attemptId}/submit`, {})).status).toBe(200);

  await page.goto('/vi/assignments');
  await expect(page.getByTestId('my-assignment')).toHaveCount(2);
  await page.getByTestId('my-filter-done').click();
  await expect(page.getByTestId('my-assignment')).toHaveCount(1);
  await expect(page.getByTestId('my-assignment').first()).toHaveAttribute('data-status', 'done');
  await page.goto('/vi/toeic/today');
  await expect(page.getByTestId('today-assignments')).toBeVisible();
  await expect(page.getByTestId('today-assignments').getByTestId('my-assignment')).toHaveCount(2);
  await logoutViaUi(page);

  // ---- Báo cáo lớp: 1 học viên, 1/3 bài, tải CSV
  await loginViaUi(page, 'org_admin@allingo.dev', DEMO_PASSWORD);
  await openDemoOrg(page);
  await expect(page.getByTestId('org-seats-used')).toHaveText('1/30');
  await page.getByTestId('class-list').getByRole('link').first().click();
  await page.getByTestId('class-tab-report').click();
  await expect(page.getByTestId('report-row')).toHaveCount(1);
  await expect(page.getByTestId('report-row').first()).toContainText('1/3');
  const download = page.waitForEvent('download');
  await page.getByTestId('report-csv').click();
  expect((await download).suggestedFilename()).toMatch(/^class-report-.+\.csv$/);
  await expectAccessible(page, 'báo cáo lớp');
});

test('giáo viên chỉ thấy lớp mình; admin Allingo cấp seat cho tổ chức', async ({ page }) => {
  test.skip(REAL, 'Cấp seat thật ghi billing.subscriptions – kiểm ở integration test d3-b2b-orgs');
  test.setTimeout(120_000);
  await loginViaUi(page, 'teacher@allingo.dev', DEMO_PASSWORD);
  await openDemoOrg(page);
  await expect(page.getByTestId('org-detail')).toHaveAttribute('data-role', 'teacher');
  await expect(page.getByTestId('org-tab-members')).toHaveCount(0);
  await expect(page.getByTestId('class-list').getByRole('link')).toHaveCount(1);
  await logoutViaUi(page);

  await loginViaUi(page, ADMIN.email, ADMIN.password);
  await page.goto('/vi/admin/billing/orgs');
  await expect(page.getByTestId('admin-billing')).toHaveAttribute('data-tab', 'orgs');
  const row = page.getByTestId('admin-org-row').filter({ hasText: ORG });
  await expect(row).toHaveCount(1);
  await row.getByTestId('admin-org-seats').click();
  await page.getByTestId('seat-count').fill('50');
  await page.getByTestId('seat-note').fill('HĐ-E2E-01');
  await page.getByTestId('seat-submit').click();
  await expect(page.getByText(`Đã cấp 50 seat cho ${ORG}.`)).toBeVisible();
  await expect(row).toContainText('50');
  await expectAccessible(page, 'admin tổ chức');
});
