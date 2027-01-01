import { test, expect } from '@playwright/test';
import { slowWait, FIRST_BATCH_TIMEOUT_MS } from './fixtures/timingBudget';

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
  await expect(first).toBeVisible(slowWait(FIRST_BATCH_TIMEOUT_MS));
  await expect(panel.getByRole('status')).toContainText('共', slowWait(FIRST_BATCH_TIMEOUT_MS));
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
  await expect(panel.getByRole('status')).toContainText('沒有找到', slowWait(FIRST_BATCH_TIMEOUT_MS));
  await page.screenshot({ path: info.outputPath('cross-search-empty.png') });
});

test('Stage 5a: shard load failure shows an honest error after retries are exhausted', async ({ page, context }) => {
  // P0-4 後繼：Worker 每片最多重試 2 次（指數退避），重試耗盡才回 error alert。
  let attempts = 0;
  await context.route('**/search-index/si-fa-yin.json.gz.bin', (route) => { attempts += 1; return route.fulfill({ status: 500, body: '{}' }); });
  await page.goto('');
  await page.getByTestId('cross-search-open-chooser').click();
  const panel = page.getByRole('dialog', { name: '跨講搜尋' });
  await panel.getByTestId('cross-search-course').selectOption('si-fa-yin');
  await panel.getByTestId('cross-search-input').fill('涅槃');
  await panel.getByTestId('cross-search-submit').click();
  await expect(panel.getByRole('alert')).toContainText('載入失敗');
  expect(attempts).toBe(3); // 首次 + 2 次重試
});

test('Stage 5a: shard fetch 瞬斷（net::ERR_NETWORK_CHANGED）由 Worker 重試接回，面板不出錯', async ({ page, context }) => {
  // 線上實測：最後一片被 ERR_NETWORK_CHANGED 中斷 → 面板 alert「搜尋索引載入失敗」、覆蓋停在 6/7。
  // 現在第一次請求被 abort（模擬瞬斷），Worker 重試後成功，整輪搜尋應正常收斂且無 alert。
  let attempts = 0;
  await context.route('**/search-index/si-fa-yin.json.gz.bin', (route) => {
    attempts += 1;
    return attempts === 1 ? route.abort('failed') : route.continue();
  });
  await page.goto('');
  await page.getByTestId('cross-search-open-chooser').click();
  const panel = page.getByRole('dialog', { name: '跨講搜尋' });
  await panel.getByTestId('cross-search-course').selectOption('si-fa-yin');
  await panel.getByTestId('cross-search-input').fill('涅槃');
  await panel.getByTestId('cross-search-submit').click();
  await expect(panel.locator('.cross-search-result').first()).toBeVisible(slowWait(FIRST_BATCH_TIMEOUT_MS));
  await expect(panel.getByRole('status')).toContainText('已搜完 1/1 分片', slowWait(FIRST_BATCH_TIMEOUT_MS));
  await expect(panel.getByRole('alert')).toHaveCount(0);
  expect(attempts).toBe(2); // 中斷一次 → 重試一次成功
});
