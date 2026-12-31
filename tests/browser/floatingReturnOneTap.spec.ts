import { test, expect } from '@playwright/test';

const COURSE_ID = 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770';

interface FollowState {
  currentTime: number;
  activeSentenceId: string | null;
  isUserScrolling: boolean;
  sentenceCount: number;
}

async function getState(page: import('@playwright/test').Page): Promise<FollowState> {
  return page.evaluate(() => (window as any).__TEST_API__.getState());
}

/** 元素是否在視口內，且中心點接近視口中央（自動跟隨的目标）。 */
async function activeSentenceGeometry(page: import('@playwright/test').Page, id: string | null) {
  return page.evaluate((sentenceId) => {
    const el = sentenceId ? document.getElementById(sentenceId) : null;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return {
      top: rect.top,
      bottom: rect.bottom,
      viewportHeight: innerHeight,
      offsetFromCenter: Math.abs((rect.top + rect.bottom) / 2 - innerHeight / 2),
    };
  }, id);
}

test.describe('P0-2 回到播放處一次點擊（連續測試）', () => {
  test('捲離 → 單擊回播放處並恢復跟隨，可重複；TOC 錨點跳轉行為不變', async ({ page }, testInfo) => {
    const isMobile = testInfo.project.name !== 'desktop';
    await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });
    await page.route(/https:\/\/gx10-[^/]+\.ts\.net\//, (route) => route.abort());
    await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(`?course=${COURSE_ID}#session-22`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.session-article-title')).toContainText('2026.12.12印度朝聖法師開示');
    await expect.poll(async () => (await getState(page)).sentenceCount, { timeout: 30000 }).toBeGreaterThan(20);

    // 建立播放位置：tick 到中段時間，讓 activeSentenceId 有值（自動跟隨會捲到該句）。
    await page.evaluate(() => (window as any).__TEST_API__.tick(600));
    await expect.poll(async () => (await getState(page)).activeSentenceId).not.toBeNull();
    expect((await getState(page)).isUserScrolling).toBe(false);
    await page.waitForTimeout(1200); // 讓自動跟隨的程式捲動抑制窗口結束

    for (let cycle = 0; cycle < 2; cycle += 1) {
      // 狀態二：使用者手動捲離（window scrollBy 即真實捲動手勢）
      await page.evaluate((delta) => window.scrollBy(0, delta), cycle === 0 ? 1400 : -1400);
      await page.waitForTimeout(500);
      await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(true);
      await expect(page.locator('[data-testid="floating-reader-actions"]')).toBeVisible();
      await expect(page.locator('[data-testid="floating-actions-menu"]')).toHaveCount(0);

      // 手動捲離狀態必須持久（舊行為 4 秒後自動到期，入口就消失了）
      await page.waitForTimeout(5200);
      expect((await getState(page)).isUserScrolling).toBe(true);
      await expect(page.locator('[data-testid="floating-reader-actions"]')).toBeVisible();

      // 狀態三：一次點擊 → 捲回當前播放句＋恢復跟隨
      await page.locator('[data-testid="floating-return-playing"]').click();
      await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(false);
      await expect(page.locator('[data-testid="floating-reader-actions"]')).toHaveCount(0);
      const geometry = await activeSentenceGeometry(page, (await getState(page)).activeSentenceId);
      expect(geometry).not.toBeNull();
      expect(geometry!.bottom).toBeGreaterThan(0);
      expect(geometry!.top).toBeLessThan(geometry!.viewportHeight);
      expect(geometry!.offsetFromCenter).toBeLessThanOrEqual(geometry!.viewportHeight * 0.35);
      // 程式捲動抑制窗口（900ms）結束後，下一次手動捲動才不會被誤判為程式捲動
      await page.waitForTimeout(1200);
    }

    // TOC 錨點跳轉：展開選單 → 跳到提綱位置 → 點一個錨點 → 時間跳轉且恢復跟隨
    await page.evaluate(() => window.scrollBy(0, 1400));
    await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(true);
    await expect(page.locator('[data-testid="floating-actions-expand"]')).toBeVisible();
    await page.locator('[data-testid="floating-actions-expand"]').click();
    await page.locator('[data-testid="floating-open-toc"]').click();
    await expect(page.locator('details#toc-accordion-root')).toHaveAttribute('open', '');
    const anchor = page.locator('a.toc-link[data-toc-position-id]').first();
    await expect(anchor).toBeVisible();
    const before = await getState(page);
    await anchor.click();
    await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(false);
    await expect.poll(async () => (await getState(page)).currentTime).not.toBe(before.currentTime);
    const after = await getState(page);
    const geometry = await activeSentenceGeometry(page, after.activeSentenceId);
    expect(geometry).not.toBeNull();
    expect(geometry!.bottom).toBeGreaterThan(0);
    expect(geometry!.top).toBeLessThan(geometry!.viewportHeight);

    expect(errors).toEqual([]);
  });
});
