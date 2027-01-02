import { test, expect } from '@playwright/test';
import path from 'node:path';

function overlaps(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

test('朝聖正行 session-22：手機與桌機 Stage 2 版面、控制項與持久化', async ({ page }, testInfo) => {
  await page.setViewportSize(testInfo.project.name === 'mobile' ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  await page.route(/https:\/\/gx10-[^/]+\.ts\.net\//, (route) => route.abort());
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-22', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.session-article-title')).toContainText('2026.12.12印度朝聖法師開示');
  await expect(page.locator('[data-testid="copyright-notice"]')).toHaveText('版權屬原作者，此處僅自學參考用，禁止轉載。');

  const search = page.locator('[data-testid="reader-search-box"]');
  await expect(search).toBeVisible();
  const viewport = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.width);
  const searchRect = await search.boundingBox();
  const backRect = await page.locator('[data-testid="glass-back-reader"]').boundingBox();
  expect(searchRect).toBeTruthy();
  if (testInfo.project.name === 'mobile') {
    expect(backRect).toBeTruthy();
    expect(overlaps(searchRect!, backRect!)).toBe(false);
  }
  const toast = page.locator('.global-toast-banner');
  if (await toast.isVisible().catch(() => false)) {
    await page.waitForTimeout(350); // let the enter transition settle before hit-testing the safe area
    const toastRect = await toast.boundingBox();
    const headerRect = await page.locator('.mobile-reader-header').boundingBox();
    expect(toastRect).toBeTruthy();
    expect(headerRect).toBeTruthy();
    expect(toastRect!.y).toBeGreaterThanOrEqual(headerRect!.y + headerRect!.height);
  }

  const tocButton = page.locator('#toc-drawer-trigger');
  await expect(tocButton).toBeVisible();
  expect(await tocButton.evaluate((element) => getComputedStyle(element).whiteSpace)).toBe('nowrap');
  expect(await page.locator('body').innerText()).not.toContain('📄');

  await page.evaluate(() => window.scrollTo(0, 420));
  const floatingActions = page.locator('[data-testid="floating-reader-actions"]');
  await expect(floatingActions).toBeVisible();
  // 單一入口（預設收合）：只有「回到播放處」主鈕＋展開 chevron，選單不出現（節點保留但 hidden，aria-controls 目標存在）。
  await expect(page.locator('[data-testid="floating-actions-menu"]')).toBeHidden();
  await expect(page.locator('#floating-actions-menu')).toHaveCount(1);
  await expect(page.locator('[data-testid="floating-actions-entry"]')).toBeVisible();
  const entryRects = await page.locator('[data-testid="floating-actions-entry"] > button').evaluateAll((elements) => elements.map((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }));
  expect(entryRects).toHaveLength(2);
  expect(overlaps(entryRects[0], entryRects[1])).toBe(false);
  const playerRect = await page.locator('.fixed-player').boundingBox();
  expect(playerRect).toBeTruthy();
  expect(entryRects.every((rect) => rect.y + rect.height <= playerRect!.y)).toBe(true);
  expect(entryRects.every((rect) => rect.x >= 0 && rect.x + rect.width <= viewport.width)).toBe(true);
  await expect(page.locator('[data-testid="floating-return-playing"]')).toBeVisible();
  const expandToggle = page.locator('[data-testid="floating-actions-expand"]');
  await expect(expandToggle).toHaveAttribute('aria-expanded', 'false');

  // 展開：選單（狀態 chip＋跳到提綱位置）出現，全部控制項互不重疊且在播放器上方。
  await expandToggle.click();
  await expect(page.locator('[data-testid="floating-actions-menu"]')).toBeVisible();
  await expect(page.locator('[data-testid="floating-open-toc"]')).toBeVisible();
  await expect(page.locator('[data-testid="floating-actions-collapse"]')).toHaveAttribute('aria-expanded', 'true');
  const expandedRects = await floatingActions.locator('button, .scroll-lock-indicator').evaluateAll((elements) => elements.map((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }));
  expect(expandedRects).toHaveLength(4);
  for (let i = 0; i < expandedRects.length; i += 1) {
    for (let j = i + 1; j < expandedRects.length; j += 1) expect(overlaps(expandedRects[i], expandedRects[j])).toBe(false);
  }
  expect(expandedRects.every((rect) => rect.y + rect.height <= playerRect!.y)).toBe(true);
  expect(expandedRects.every((rect) => rect.x >= 0 && rect.x + rect.width <= viewport.width)).toBe(true);
  const expandedViewport = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
  expect(expandedViewport.scrollWidth).toBeLessThanOrEqual(expandedViewport.width);

  // Escape 收合：焦點必須退回展開鈕（不能掉回 body），選單節點保留但隱藏。
  await page.locator('[data-testid="floating-open-toc"]').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid="floating-actions-menu"]')).toBeHidden();
  await expect(page.locator('[data-testid="floating-actions-expand"]')).toBeFocused();
  await expandToggle.click();
  await expect(page.locator('[data-testid="floating-actions-menu"]')).toBeVisible();

  // 再點一次收合，回到單一入口。
  await page.locator('[data-testid="floating-actions-collapse"]').click();
  await expect(page.locator('[data-testid="floating-actions-menu"]')).toBeHidden();
  await expect(page.locator('[data-testid="floating-actions-expand"]')).toHaveAttribute('aria-expanded', 'false');

  await page.evaluate(() => localStorage.setItem('transcriptions-reader:v1', JSON.stringify({
    version: 1,
    preferences: { fontSizeRatio: 1.2, theme: 'sepia', playbackRate: 1.5, autoFollow: true },
    positions: { 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770::22': 37.5 },
  })));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('.session-article-title')).toContainText('2026.12.12印度朝聖法師開示');
  await expect.poll(() => page.evaluate(() => (window as any).__TEST_API__?.getState())).toMatchObject({
    currentTime: 37.5,
    playbackRate: 1.5,
  });

  const evidenceDir = process.env.UX_STAGE2_EVIDENCE_DIR;
  const screenshotPath = evidenceDir
    ? path.join(evidenceDir, `lee-session22-${testInfo.project.name}.png`)
    : testInfo.outputPath(`lee-session22-${testInfo.project.name}.png`);
  await page.locator('.session-article-title').scrollIntoViewIfNeeded();
  await page.screenshot({ path: screenshotPath, fullPage: false });
  await testInfo.attach('stage2-session22', { path: screenshotPath, contentType: 'image/png' });
  expect(errors).toEqual([]);
});
