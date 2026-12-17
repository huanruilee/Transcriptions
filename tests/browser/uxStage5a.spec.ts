import { test, expect } from '@playwright/test';

test('Stage 5a: course-scoped search loads only that shard and result deep-links with ?t=', async ({ page }, info) => {
  if (info.project.name === 'desktop') await page.setViewportSize({ width: 1280, height: 800 });
  const shardRequests: string[] = [];
  page.context().on('request', (req) => {
    const match = req.url().match(/search-index\/([^/?]+)\.json\.gz\.bin/);
    if (match && match[1] !== 'manifest') shardRequests.push(match[1]);
  });
  await page.goto('?course=san-zhu-yao-dao#session-01');
  await expect(page.locator('.session-article-title')).toBeVisible();
  await page.getByTestId('cross-search-open').click();
  const panel = page.getByRole('dialog', { name: '跨講搜尋' });
  await expect(panel).toBeVisible();
  await panel.getByTestId('cross-search-course').selectOption('san-zhu-yao-dao');
  await panel.getByTestId('cross-search-input').fill('菩提心');
  await panel.getByTestId('cross-search-submit').click();
  const first = panel.locator('.cross-search-result').first();
  await expect(first).toBeVisible();
  await expect(panel.getByRole('status')).toContainText('共');
  expect(shardRequests).toEqual(['san-zhu-yao-dao']);
  const href = await first.getAttribute('href');
  expect(href).toMatch(/course=san-zhu-yao-dao&t=\d+&segId=/);
  expect(href).toContain('#session-');
  await page.screenshot({ path: info.outputPath('cross-search-results.png') });
  await first.click();
  await page.waitForURL(/t=\d+/);
  await expect(page.locator('.session-article-title')).toBeVisible();
});

test('Stage 5a: empty result is honest and chooser entry works', async ({ page }, info) => {
  if (info.project.name === 'desktop') await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('');
  await page.getByTestId('cross-search-open-chooser').click();
  const panel = page.getByRole('dialog', { name: '跨講搜尋' });
  await expect(panel).toBeVisible();
  await panel.getByTestId('cross-search-course').selectOption('si-fa-yin');
  await panel.getByTestId('cross-search-input').fill('絕不存在的搜尋詞彙xyz');
  await panel.getByTestId('cross-search-submit').click();
  await expect(panel.getByRole('status')).toContainText('沒有找到');
  await page.screenshot({ path: info.outputPath('cross-search-empty.png') });
});

test('Stage 5a: shard load failure shows an honest error', async ({ page, context }) => {
  await context.route('**/search-index/si-fa-yin.json.gz.bin', (route) => route.fulfill({ status: 500, body: '{}' }));
  await page.goto('');
  await page.getByTestId('cross-search-open-chooser').click();
  const panel = page.getByRole('dialog', { name: '跨講搜尋' });
  await panel.getByTestId('cross-search-course').selectOption('si-fa-yin');
  await panel.getByTestId('cross-search-input').fill('涅槃');
  await panel.getByTestId('cross-search-submit').click();
  await expect(panel.getByRole('alert')).toContainText('載入失敗');
});
