import { test, expect } from '@playwright/test';

const COURSE_ID = 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770';

interface FollowState {
  sessionId: string;
  currentTime: number;
  activeSentenceId: string | null;
  isUserScrolling: boolean;
  sentenceCount: number;
  tocChain: string[];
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

const floatingActions = (page: import('@playwright/test').Page) => page.locator('[data-testid="floating-reader-actions"]');

/** 等待視窗捲動完全靜止（連續 250ms scrollY 不變），取代固定 sleep。 */
async function waitScrollSettled(page: import('@playwright/test').Page) {
  await page.evaluate(() => new Promise<void>((resolve) => {
    let lastY = window.scrollY;
    let lastChangeAt = performance.now();
    const deadline = performance.now() + 10000;
    const tick = () => {
      if (window.scrollY !== lastY) { lastY = window.scrollY; lastChangeAt = performance.now(); }
      if (performance.now() - lastChangeAt >= 250 || performance.now() > deadline) { resolve(); return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
}

/** 等待程式捲動抑制窗口結束（scrollend 後短尾收斂），取代固定 2200/600ms 等待。 */
async function waitProgrammaticWindowClosed(page: import('@playwright/test').Page) {
  await expect.poll(
    async () => page.evaluate(() => (window as any).__TEST_API__.isProgrammaticScrollWindow()),
    { timeout: 10000 },
  ).toBe(false);
}

/** 自動跟隨捲到當前播放句：等捲動落地且抑制窗口結束，下一步的手動捲動才不會被吞掉。 */
async function waitFollowSettled(page: import('@playwright/test').Page) {
  await waitScrollSettled(page);
  await waitProgrammaticWindowClosed(page);
}

test.describe('P0-2 回到播放處一次點擊（連續測試）', () => {
  test('捲離 → 單擊回播放處並恢復跟隨，可重複；換講／鍵盤捲動狀態轉換正確', async ({ page }, testInfo) => {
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
    // 等自動跟隨的程式捲動落地＋抑制窗口結束（poll，不固定睡 2200ms）
    await waitFollowSettled(page);

    for (let cycle = 0; cycle < 2; cycle += 1) {
      // 狀態二：使用者手動捲離（window scrollBy 即真實捲動手勢）
      await page.evaluate((delta) => window.scrollBy(0, delta), cycle === 0 ? 1400 : -1400);
      await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(true);
      await expect(floatingActions(page)).toBeVisible();
      await expect(page.locator('[data-testid="floating-actions-menu"]')).toBeHidden();

      // 手動捲離狀態必須持久（舊行為 4 秒後自動到期，入口就消失了）；兩輪都跨過 4 秒門檻驗一次。
      await page.waitForTimeout(5200);
      expect((await getState(page)).isUserScrolling).toBe(true);
      await expect(floatingActions(page)).toBeVisible();

      // 狀態三：一次點擊 → 捲回當前播放句＋恢復跟隨
      await page.locator('[data-testid="floating-return-playing"]').click();
      await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(false);
      await expect(floatingActions(page)).toHaveCount(0);
      const geometry = await activeSentenceGeometry(page, (await getState(page)).activeSentenceId);
      expect(geometry).not.toBeNull();
      expect(geometry!.bottom).toBeGreaterThan(0);
      expect(geometry!.top).toBeLessThan(geometry!.viewportHeight);
      expect(geometry!.offsetFromCenter).toBeLessThanOrEqual(geometry!.viewportHeight * 0.35);
      // 程式捲動抑制窗口（forceInstant 250ms）結束後，下一次手動捲動才不會被誤判為程式捲動
      await waitProgrammaticWindowClosed(page);
    }

    // 鍵盤手勢：抑制窗口內用 PageDown 捲動，必須立刻算手動捲離（窗口被手勢解除，不能吞掉）
    await page.evaluate(() => window.scrollBy(0, 1400));
    await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(true);
    await page.locator('[data-testid="floating-return-playing"]').click();
    await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(false);
    await page.keyboard.press('PageDown');
    await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(true);
    await expect(floatingActions(page)).toBeVisible();
    await page.locator('[data-testid="floating-return-playing"]').click();
    await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(false);

    // 換講：手動捲離中切換到另一講，新講必須回到「跟隨中」，浮動入口消失
    await waitProgrammaticWindowClosed(page);
    await page.evaluate(() => window.scrollBy(0, 1400));
    await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(true);
    await page.evaluate(() => (window as any).__TEST_API__.loadSession('21'));
    await expect.poll(async () => (await getState(page)).sessionId, { timeout: 20000 }).toBe('21');
    await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(false);
    await expect(floatingActions(page)).toHaveCount(0);
    await expect.poll(async () => (await getState(page)).sentenceCount, { timeout: 30000 }).toBeGreaterThan(20);

    // 回到原講並停在中段，準備 TOC 錨點檢查
    await page.evaluate(() => (window as any).__TEST_API__.loadSession('22'));
    await expect.poll(async () => (await getState(page)).sessionId, { timeout: 20000 }).toBe('22');
    await expect.poll(async () => (await getState(page)).sentenceCount, { timeout: 30000 }).toBeGreaterThan(20);
    await page.evaluate(() => (window as any).__TEST_API__.tick(600));
    await waitFollowSettled(page);
    expect((await getState(page)).isUserScrolling).toBe(false);

    if (!isMobile) {
      // TOC 錨點跳轉（桌面側欄手風琴）：跟隨中點錨點 → 時間跳轉並捲到該句，仍為跟隨中
      // 用 DOM 展開手風琴、dispatchEvent 點擊錨點：不讓 Playwright 的自動捲動汙染「手動捲離」狀態。
      // 用 dispatchEvent 觸發 summary 的 Vue handler（避免 Playwright 自動捲動造成假的手動捲離）
      const prep = page.locator('details.reader-prep');
      if (await prep.count() && !(await prep.evaluate((el: HTMLDetailsElement) => el.open))) {
        await prep.locator('summary').first().click();
        await expect.poll(() => prep.evaluate((el: HTMLDetailsElement) => el.open)).toBe(true);
      }
      await page.locator('details#toc-accordion-root > summary').first().dispatchEvent('click');
      const anchors = page.locator('a.toc-link[data-toc-position-id]');
      await expect(anchors.first()).toBeVisible();
      const count = await anchors.count();
      expect(count).toBeGreaterThan(3);
      const before = await getState(page);
      const target = anchors.nth(Math.min(count - 1, 3));
      const targetText = (await target.innerText()).trim();
      await target.dispatchEvent('click');
      await expect.poll(async () => (await getState(page)).currentTime).not.toBe(before.currentTime);
      await expect.poll(async () => (await getState(page)).tocChain.join('|')).toContain(targetText.split('\n')[0].trim());
      // 展開手風琴會造成版面 scroll anchoring（scrollY 位移）→ 可能已是手動捲離；
      // TOC 錨點是明確導覽，點下去必須跳到目標句並回到跟隨中。
      await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(false);
      await waitScrollSettled(page);
      const geometry = await activeSentenceGeometry(page, (await getState(page)).activeSentenceId);
      expect(geometry).not.toBeNull();
      expect(geometry!.bottom).toBeGreaterThan(0);
      expect(geometry!.top).toBeLessThan(geometry!.viewportHeight);
    } else {
      // 手機：手動捲離 → 展開選單 → 跳到提綱位置 → 科判手風琴展開
      await page.evaluate(() => window.scrollBy(0, 1400));
      await expect.poll(async () => (await getState(page)).isUserScrolling).toBe(true);
      await page.locator('[data-testid="floating-actions-expand"]').click();
      await page.locator('[data-testid="floating-open-toc"]').click();
      await expect(page.locator('details#toc-accordion-root')).toHaveAttribute('open', '');
    }

    expect(errors).toEqual([]);
  });
});
