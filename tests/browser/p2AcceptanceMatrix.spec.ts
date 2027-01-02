import { test, expect, type Page, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {installReaderCourseFixture,installReaderSessionFixture,frozenBadgeCount,frozenSentenceCount,expectReaderTierState,expectFrozenReviewBadges,READER_COURSE_ID,READER_COURSE_QUERY} from './fixtures/readerCourseFixture';

// P2 收斂卡：320/375/390/430px × 五個保留項的驗收矩陣。
// 保留項＝播放進度、倍速、偏好（主題／字級）、深連結（?t=/segId）、校勘（reviewNeeded badge）。
// 只在 mobile project 執行（≤430px 是手機兩列佈局的範圍；桌機维持单列，不在本卡矩阵）。
// 每格都產出「截圖＋計數」：計數寫進 p2-acceptance-matrix.json，截圖路徑同步收進該檔。
const COURSE_ID = READER_COURSE_ID;
const COURSE_PATH = READER_COURSE_QUERY;
const SESSION_HASH = '#session-22';
const SESSION_ID = '22';
const WIDTHS = [320, 375, 390, 430];

const RETAINED = ['播放進度', '倍速', '偏好', '深連結', '校勘'] as const;

type Cell = {
  width: number;
  item: string;
  status: 'pass' | 'fail';
  counts: Record<string, number | string | boolean>;
  screenshots: string[];
};

// 證據落檔策略：每格立即寫成 cells/<width>-<item>.json，彙總檔由磁盤上的格子重組。
// 原因：Playwright 在任一 cell 失敗時會換 worker，module-local 的 matrix 歸零、
// afterAll 又覆蓋同一份 JSON → 失敗那格永遠不會被記錄，前面的格子也被洗掉。
// 寫成一格一檔後，worker 重啟只影響自己那一格，彙總永遠讀得到全部。
function cellsDir() {
  const dir = process.env.P2_MATRIX_EVIDENCE;
  return dir ? path.join(dir, 'cells') : null;
}

function persistCell(cell: Cell) {
  const dir = cellsDir();
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${cell.width}-${cell.item}.json`), JSON.stringify(cell, null, 2));
}

// 校勘期望值來自凍結快照（readerCourseSnapshot.json），不再讀 repo 的 session JSON：
// badge 條件與 App.vue 的 v-if 一致（reviewNeeded / uncertainty / 【存疑】 / 【待定】）。
// 凍結 fixture 已在服務回應時清掉旗標並驗過徽章數，所以期望值不隨 repo 重算漂移。
function expectedReviewCounts() {
  return { total: frozenSentenceCount(SESSION_ID), reviewNeeded: frozenBadgeCount(SESSION_ID) };
}

async function prepare(page: Page) {
  // 遠端音檔與google字體在矩陣裡是噪聲：阻斷後量測保持純幾何／狀態斷言。
  await page.route(/https:\/\/gx10-[^/]+\.ts\.net\//, (route) => route.abort());
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
  // 段級 tier 與句級旗標／時間戳凍結在候選態（只攔目標課程，其他課程原樣透傳）。
  await installReaderCourseFixture(page, { state: 'candidate' });
  await installReaderSessionFixture(page, { sessionId: SESSION_ID });
}

async function openSession(page: Page, width: number, search = '') {
  await page.setViewportSize({ width, height: 780 });
  await page.goto(`${COURSE_PATH}${search}${SESSION_HASH}`);
  await expect(page.locator('.sentence').first()).toBeVisible();
  await page.evaluate(() => (window as any).__TEST_API__.waitForInitialLoad());
  await expect(page.locator('[data-testid="compact-media-controls"]')).toBeVisible();
}

async function shot(page: Page, info: TestInfo, width: number, item: string) {
  const name = `p2-matrix-${width}-${item}.png`;
  const dir = process.env.P2_MATRIX_EVIDENCE || info.outputPath('');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

function record(width: number, item: string, counts: Record<string, number | string | boolean>, screenshots: string[]) {
  persistCell({ width, item, status: 'pass', counts, screenshots });
}

test.describe('P2 acceptance matrix (mobile 320-430px)', () => {
  test.afterEach(async ({ page }, info) => {
    if (info.project.name !== 'mobile' || info.status === 'passed') return;
    const width = WIDTHS.find((w) => info.titlePath.includes(`${w}px`));
    const item = RETAINED.find((name) => info.title.includes(`保留項：${name}`));
    if (!width || !item) return;
    const screenshots: string[] = [];
    try { screenshots.push(await shot(page, info, width, `${item}-failed`)); } catch { /* page may already be closed */ }
    persistCell({ width, item, status: 'fail', counts: { error: info.error?.message?.slice(0, 300) || 'unknown' }, screenshots });
  });

  test.afterAll(() => {
    const dir = process.env.P2_MATRIX_EVIDENCE;
    const cells = cellsDir();
    if (!dir || !cells || !fs.existsSync(cells)) return;
    const allCells: Cell[] = fs.readdirSync(cells).filter((name) => name.endsWith('.json')).map((name) => JSON.parse(fs.readFileSync(path.join(cells, name), 'utf8')));
    allCells.sort((a, b) => a.width - b.width || RETAINED.indexOf(a.item as typeof RETAINED[number]) - RETAINED.indexOf(b.item as typeof RETAINED[number]));
    fs.writeFileSync(path.join(dir, 'p2-acceptance-matrix.json'), JSON.stringify({ course: COURSE_ID, session: 'session-22', widths: WIDTHS, retained: RETAINED, cells: allCells }, null, 2));
  });

  for (const width of WIDTHS) {
    test.describe(`${width}px`, () => {
      test.beforeEach(async ({ page }) => {
        await prepare(page);
      });

      test('保留項：播放進度（兩列精簡控制條）', async ({ page }, info) => {
        test.skip(info.project.name !== 'mobile', 'matrix covers mobile widths only');
        await openSession(page, width);
        const slider = page.locator('#compact-seek-slider');
        await expect(slider).toBeVisible();
        // 用真實 input 事件走既有迴路，不直接改 store。
        await slider.evaluate((el: HTMLInputElement) => {
          el.value = '45';
          el.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await expect(page.locator('.compact-time-readout')).toContainText('0:45');
        const state = await page.evaluate(() => (window as any).__TEST_API__.getState());
        const geometry = await page.evaluate(() => {
          const rect = (sel: string) => {
            const el = document.querySelector(sel) as HTMLElement | null;
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, right: r.right };
          };
          return {
            innerWidth: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            footer: rect('.fixed-player'),
            slider: rect('#compact-seek-slider'),
            readout: rect('.compact-time-readout'),
          };
        });
        const screenshots = [await shot(page, info, width, '播放進度')];
        expect(geometry.footer).not.toBeNull();
        expect(geometry.slider).not.toBeNull();
        expect(geometry.readout).not.toBeNull();
        expect(geometry.scrollWidth).toBeLessThanOrEqual(width);
        expect(geometry.footer!.right).toBeLessThanOrEqual(width + 1);
        expect(geometry.slider!.w).toBeGreaterThan(0);
        expect(geometry.slider!.bottom).toBeLessThanOrEqual(geometry.footer!.bottom + 1);
        expect(state.currentTime).toBe(45);
        record(width, '播放進度', {
          currentTime: state.currentTime,
          readout: '0:45',
          sliderWidth: Math.round(geometry.slider!.w),
          scrollWidth: geometry.scrollWidth,
          innerWidth: geometry.innerWidth,
        }, screenshots);
      });

      test('保留項：倍速（compact 第二列循環）', async ({ page }, info) => {
        test.skip(info.project.name !== 'mobile', 'matrix covers mobile widths only');
        await openSession(page, width);
        const rateBtn = page.locator('#playback-rate-btn');
        await expect(rateBtn).toBeVisible();
        await expect(rateBtn).toHaveText('1.0x');
        await rateBtn.click();
        await expect(rateBtn).toHaveText('1.2x');
        const state = await page.evaluate(() => (window as any).__TEST_API__.getState());
        const box = await rateBtn.boundingBox();
        const screenshots = [await shot(page, info, width, '倍速')];
        expect(state.playbackRate).toBeCloseTo(1.2, 2);
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThan(0);
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
        record(width, '倍速', { rateAfterOneClick: state.playbackRate, buttonWidth: Math.round(box!.width) }, screenshots);
      });

      test('保留項：偏好（主題／字級，reload 後保留）', async ({ page }, info) => {
        test.skip(info.project.name !== 'mobile', 'matrix covers mobile widths only');
        await openSession(page, width);
        const trigger = page.getByRole('button', { name: '顯示設定', exact: true });
        await trigger.click();
        const sheet = page.getByRole('dialog', { name: '顯示設定' });
        await expect(sheet).toBeVisible();
        const before = await page
          .locator('.app-root')
          .evaluate((el) => Number(getComputedStyle(el).getPropertyValue('--font-scale')));
        await sheet.getByRole('button', { name: '放大字級', exact: true }).click();
        await sheet.getByLabel('主題', { exact: true }).selectOption('zen-dark');
        await expect(page.locator('body')).toHaveAttribute('data-theme', 'zen-dark');
        const after = await page
          .locator('.app-root')
          .evaluate((el) => Number(getComputedStyle(el).getPropertyValue('--font-scale')));
        expect(after).toBeGreaterThan(before);
        const screenshotsBeforeReload = [await shot(page, info, width, '偏好')];
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        // 偏好走既有 localStorage key（transcriptions-reader:v1），reload 後必須還在。
        await page.reload();
        await expect(page.locator('.sentence').first()).toBeVisible();
        await expect(page.locator('body')).toHaveAttribute('data-theme', 'zen-dark');
        const persisted = await page
          .locator('.app-root')
          .evaluate((el) => Number(getComputedStyle(el).getPropertyValue('--font-scale')));
        expect(persisted).toBeCloseTo(after, 5);
        const screenshots = [...screenshotsBeforeReload, await shot(page, info, width, '偏好-reload')];
        record(width, '偏好', {
          fontScaleBefore: before,
          fontScaleAfter: after,
          fontScaleAfterReload: persisted,
          theme: 'zen-dark',
        }, screenshots);
      });

      test('保留項：深連結（?t= 與 segId 命中同一句）', async ({ page }, info) => {
        test.skip(info.project.name !== 'mobile', 'matrix covers mobile widths only');
        // seg-0003 在 session_22 涵蓋 t=120（68.2–127.14s），两个参数必須收斂到同一句。
        await openSession(page, width, '&t=120&segId=seg-0003');
        const state = await page.evaluate(() => (window as any).__TEST_API__.getState());
        const target = page.locator('#seg-0003');
        await expect(target).toBeVisible();
        const activeClass = await target.getAttribute('class');
        const inView = await target.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.top >= -1 && r.bottom <= window.innerHeight + 1;
        });
        const screenshots = [await shot(page, info, width, '深連結')];
        expect(state.activeSentenceId).toBe('seg-0003');
        expect(activeClass).toContain('active');
        expect(inView).toBe(true);
        expect(state.currentTime).toBe(120);
        record(width, '深連結', {
          activeSentenceId: state.activeSentenceId,
          currentTime: state.currentTime,
          inViewport: inView,
        }, screenshots);
      });

      test('保留項：校勘（reviewNeeded badge 與計數）', async ({ page }, info) => {
        test.skip(info.project.name !== 'mobile', 'matrix covers mobile widths only');
        await openSession(page, width);
        await expectReaderTierState(page, 'candidate');
        const expected = expectedReviewCounts();
        const badges = page.locator('.sentence-review-badge');
        const flagged = page.locator('.sentence.has-review-needed');
        await expect(badges.first()).toBeVisible();
        const badgeCount = await badges.count();
        const flaggedCount = await flagged.count();
        const rendered = await page.locator('.sentence').count();
        const firstTitle = await badges.first().getAttribute('title');
        const screenshots = [await shot(page, info, width, '校勘')];
        // badge 與底線标记同源，兩者計數必須相等且等於 session JSON 的期望值。
        expect(badgeCount).toBe(expected.reviewNeeded);
        expect(flaggedCount).toBe(expected.reviewNeeded);
        expect(rendered).toBe(expected.total);
        expect(firstTitle).toBeTruthy();
        record(width, '校勘', {
          badgeCount,
          flaggedCount,
          expectedReviewNeeded: expected.reviewNeeded,
          renderedSentences: rendered,
          expectedSentences: expected.total,
        }, screenshots);
      });
    });
  }

  // 雙態斷言（S2）：已發布態 — 段級 badge 翻成「已發布」、過渡旁註與切換鈕消失，
  // 但句級待核徽章與句數仍等於凍結值（句級待核與段級 tier 無關）。
  test('已發布態：段級 badge 翻已發布、無過渡旁註，句級待核徽章維持凍結值', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'matrix covers mobile widths only');
    await prepare(page);
    // 後註冊的 route 優先：把段級狀態覆寫成已發布，session 仍用凍結 fixture。
    await installReaderCourseFixture(page, { state: 'published' });
    await page.setViewportSize({ width: 390, height: 780 });
    await page.goto(`${COURSE_PATH}${SESSION_HASH}`);
    await expect(page.locator('.sentence').first()).toBeVisible();
    await expectReaderTierState(page, 'published');
    await expect(page.locator('.transition-note-toggle')).toHaveCount(0);
    await expect(page.locator('[data-note]')).toHaveCount(0);
    const expected = expectedReviewCounts();
    await expectFrozenReviewBadges(page, SESSION_ID);
    await expect(page.locator('.sentence')).toHaveCount(expected.total);
  });
});