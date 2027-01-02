import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }, info) => {
  if (info.project.name === 'desktop') await page.setViewportSize({ width: 1280, height: 800 });
});

test('long reader notice clamps to two lines and expands with the keyboard', async ({ page }, info) => {
  await page.goto('?course=san-zhu-yao-dao#session-01');
  const notice = page.locator('.session-reader-notice');
  const content = notice.locator('.reader-notice-text');
  const button = notice.getByRole('button');
  await expect(button).toHaveText('展開');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  const original = await content.textContent();
  const dimensions = () => content.evaluate(el => ({ height: el.clientHeight, full: el.scrollHeight, line: parseFloat(getComputedStyle(el).lineHeight) }));
  const collapsed = await dimensions();
  expect(collapsed.height).toBeLessThanOrEqual(collapsed.line * 2 + 1);
  expect(collapsed.full).toBeGreaterThan(collapsed.height);
  await notice.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('notice-collapsed.png') });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toHaveText('收合');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  expect((await dimensions()).height).toBeGreaterThan(collapsed.height);
  expect(await content.textContent()).toBe(original);
  await page.screenshot({ path: info.outputPath('notice-expanded.png') });
  await page.keyboard.press('Space');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(button).toHaveText('展開');
  expect((await dimensions()).height).toBeLessThanOrEqual((await dimensions()).line * 2 + 1);
});

test('two-line notice on a 390px viewport still offers 展開', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/sessions/session_01.json*', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.qualityReview = { ...data.qualityReview, readerNotice: '本講為人工初校版本，部分專有名詞與時間碼尚待核對，請以音檔為準。' };
    await route.fulfill({ response, json: data });
  });
  await page.goto('?course=san-zhu-yao-dao#session-01');
  const notice = page.locator('.session-reader-notice');
  const content = notice.locator('.reader-notice-text');
  const button = notice.getByRole('button');
  await expect(button).toHaveText('展開');
  const dimensions = await content.evaluate(el => ({ height: el.clientHeight, full: el.scrollHeight, line: parseFloat(getComputedStyle(el).lineHeight) }));
  expect(dimensions.full).toBeGreaterThan(dimensions.line * 1.5);
  expect(dimensions.height).toBeLessThanOrEqual(dimensions.line + 1);
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toHaveText('收合');
  expect((await content.evaluate(el => el.clientHeight))).toBeGreaterThan(dimensions.height);
});

test('short reader notice has no expand control', async ({ page }, info) => {
  // Test-only response fixture; course/session files stay untouched.
  await page.route('**/sessions/session_01.json*', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.qualityReview = { ...data.qualityReview, readerNotice: '請以音檔為準。' };
    await route.fulfill({ response, json: data });
  });
  await page.goto('?course=san-zhu-yao-dao#session-01');
  const notice = page.locator('.session-reader-notice');
  await expect(notice).toContainText('閱讀提醒：請以音檔為準。');
  await expect(notice.getByRole('button')).toHaveCount(0);
  await notice.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('notice-short.png') });
});
