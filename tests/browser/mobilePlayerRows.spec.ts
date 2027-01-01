import { test, expect, type Page } from '@playwright/test';

// P0-1：≤430px 手機播放器兩列配置的瀏覽器回歸測試。
// 只在 mobile project 執行（desktop 佈局不在本卡範圍，且桌機維持單列）。
const COURSE_PATH = '?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770';
const SESSION_HASH = '#session-22';
const TITLE = '2026.12.12印度朝聖法師開示';
const WIDTHS = [320, 375, 390, 430];

type Rect = { x: number; y: number; w: number; h: number; bottom: number; right: number };

async function prepare(page: Page) {
  await page.route(/https:\/\/gx10-[^/]+\.ts\.net\//, (route) => route.abort());
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
}

async function measure(page: Page) {
  return page.evaluate(() => {
    const rectOf = (selector: string): Rect | null => {
      const el = document.querySelector(selector) as HTMLElement | null;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, right: r.right };
    };
    const audio = document.querySelector('#audio-element') as HTMLElement | null;
    const custom = document.querySelector('.custom-media-controls') as HTMLElement | null;
    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      footer: rectOf('.fixed-player'),
      row1: ['#prev-session-btn', '[data-testid="compact-media-controls"]', '#next-session-btn'].map(rectOf),
      row2: ['#playback-rate-btn', '#compact-mute-btn', '[data-testid="player-current-sentence"]', '#toc-drawer-trigger'].map(rectOf),
      sentence: rectOf('[data-testid="player-current-sentence"]'),
      compact: {
        play: rectOf('#compact-play-toggle-btn'),
        slider: rectOf('#compact-seek-slider'),
        readout: rectOf('.compact-time-readout'),
      },
      audioDisplay: audio ? getComputedStyle(audio).display : null,
      customDisplay: custom ? getComputedStyle(custom).display : null,
      sentenceText: (document.querySelector('[data-testid="player-current-sentence"]')?.textContent || '').trim(),
      timeReadout: (document.querySelector('.compact-time-readout')?.textContent || '').trim(),
    };
  });
}

test('手機播放器 320–430px：兩列佈局、無水平溢出、控制項不被裁切', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'P0-1 只針對 ≤430px 手機視口');
  await prepare(page);
  await page.goto(`${COURSE_PATH}&t=120${SESSION_HASH}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.session-article-title')).toContainText(TITLE);
  await expect(page.locator('[data-testid="compact-media-controls"]')).toBeVisible();
  await expect(page.locator('[data-testid="player-current-sentence"]')).not.toHaveText('');

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 780 });
    await page.waitForTimeout(250);
    const m = await measure(page);

    // 無水平溢出（手機模擬下若溢出，innerWidth 會被撐大）
    expect(m.innerWidth, `width=${width}`).toBeLessThanOrEqual(width);
    expect(m.scrollWidth, `width=${width}`).toBeLessThanOrEqual(m.innerWidth);

    // 播放器完整落在視口內
    expect(m.footer, `width=${width}`).toBeTruthy();
    const footer = m.footer!;
    expect(footer.h).toBeGreaterThan(0);
    expect(footer.y).toBeGreaterThanOrEqual(0);
    expect(footer.bottom).toBeLessThanOrEqual(780 + 1);
    expect(footer.right).toBeLessThanOrEqual(width + 0.5);

    // 兩列共六個控制項都要存在、有尺寸、不超出視口、不超出播放器
    for (const [index, rect] of [...m.row1, ...m.row2].entries()) {
      expect(rect, `width=${width} item=${index}`).toBeTruthy();
      const r = rect!;
      expect(r.w, `width=${width} item=${index} w`).toBeGreaterThan(0);
      expect(r.h, `width=${width} item=${index} h`).toBeGreaterThan(0);
      expect(r.x, `width=${width} item=${index} x`).toBeGreaterThanOrEqual(0);
      expect(r.right, `width=${width} item=${index} right`).toBeLessThanOrEqual(width + 0.5);
      expect(r.y, `width=${width} item=${index} y`).toBeGreaterThanOrEqual(footer.y - 0.5);
      expect(r.bottom, `width=${width} item=${index} bottom`).toBeLessThanOrEqual(footer.bottom + 0.5);
    }

    // 兩列不重疊：第一列底緣 <= 第二列頂緣
    const row1Bottom = Math.max(...m.row1.map((r) => r!.bottom));
    const row2Top = Math.min(...m.row2.map((r) => r!.y));
    expect(row1Bottom, `width=${width} 兩列重疊`).toBeLessThanOrEqual(row2Top + 0.5);

    // 當前句單行顯示（不換行破版）且有內容
    // row2 已插入 #compact-mute-btn（index 1），當前句在 index 2 → 改用 measure().sentence
    const sentence = m.sentence!;
    expect(sentence.h, `width=${width} 當前句換行`).toBeLessThanOrEqual(24);
    expect(m.sentenceText.length, `width=${width} 當前句為空`).toBeGreaterThan(4);

    // 精簡控制三件組都在第一列且互相不重疊
    const parts = [m.compact.play!, m.compact.slider!, m.compact.readout!];
    for (const part of parts) {
      expect(part.w).toBeGreaterThan(0);
      expect(part.y).toBeGreaterThanOrEqual(footer.y - 0.5);
      expect(part.bottom).toBeLessThanOrEqual(row2Top + 0.5);
      expect(part.right).toBeLessThanOrEqual(width + 0.5);
    }
    expect(m.compact.play!.right).toBeLessThanOrEqual(m.compact.slider!.x + 0.5);
    expect(m.compact.slider!.right).toBeLessThanOrEqual(m.compact.readout!.x + 0.5);

    // 原生音訊與 YouTube 控制條在 ≤430px 隱藏（改由精簡控制接手）
    expect(m.audioDisplay, `width=${width} 原生音訊應隱藏`).toBe('none');
    if (m.customDisplay !== null) expect(m.customDisplay, `width=${width} YouTube 控制應隱藏`).toBe('none');

    // 時間讀數顯示已載入長度（deep link t=120 → 2:00）
    expect(m.timeReadout, `width=${width}`).toContain('2:00');
    expect(m.timeReadout, `width=${width}`).not.toContain('--:--');
  }
});

test('手機 ≤430px：靜音接手原生音訊控制（aria-pressed、實際靜音、reload 保留）', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'P0-1 只針對 ≤430px 手機視口');
  await prepare(page);
  // 每次 test 都是新 context（localStorage 空白）；不可用 addInitScript 清 key，否則 reload 後也清掉、測不到保留。
  await page.goto(`${COURSE_PATH}${SESSION_HASH}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.session-article-title')).toContainText(TITLE);

  const mute = page.locator('#compact-mute-btn');
  await expect(mute).toBeVisible();
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#audio-element')).toBeHidden();

  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect(mute).toHaveAttribute('aria-label', '取消靜音');
  await expect
    .poll(() => page.evaluate(() => (document.getElementById('audio-element') as HTMLAudioElement | null)?.muted ?? null))
    .toBe(true);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(mute).toBeVisible();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() => page.evaluate(() => (document.getElementById('audio-element') as HTMLAudioElement | null)?.muted ?? null))
    .toBe(true);

  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await expect
    .poll(() => page.evaluate(() => (document.getElementById('audio-element') as HTMLAudioElement | null)?.muted ?? null))
    .toBe(false);
});

test('手機兩列播放器：karaoke 高亮／目前句同步，倍速與進度 reload 後保留', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'P0-1 只針對 ≤430px 手機視口');
  await prepare(page);
  await page.goto(`${COURSE_PATH}${SESSION_HASH}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.session-article-title')).toContainText(TITLE);
  await expect.poll(() => page.evaluate(() => (window as any).__TEST_API__?.getState()?.sentenceCount || 0)).toBeGreaterThan(50);

  // karaoke：把時間推到 2:00，當前句必須與高亮段落一致，且高亮段落仍在視口內（自動滾動未被破壞）
  await page.evaluate(() => (window as any).__TEST_API__.tick(120));
  const active = page.locator('.sentence.active').first();
  await expect(active).toBeVisible();
  const activeText = (await active.innerText()).replace(/\s+/g, '');
  const labelText = (await page.locator('[data-testid="player-current-sentence"]').innerText()).trim();
  expect(labelText.length).toBeGreaterThan(4);
  expect(activeText).toContain(labelText.replace(/\s+/g, '').slice(0, 10));
  const activeRect = await active.boundingBox();
  const playerRect = await page.locator('.fixed-player').boundingBox();
  expect(activeRect).toBeTruthy();
  expect(playerRect).toBeTruthy();
  expect(activeRect!.y).toBeLessThan(playerRect!.y);

  // 倍速：1.0x → 1.2x
  await expect(page.locator('#playback-rate-btn')).toHaveText('1.0x');
  await page.locator('#playback-rate-btn').click();
  await expect(page.locator('#playback-rate-btn')).toHaveText('1.2x');

  // 進度：以兩列精簡進度條拖到 30 秒
  await page.locator('#compact-seek-slider').evaluate((element) => {
    const input = element as HTMLInputElement;
    input.value = '30';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(() => page.evaluate(() => (window as any).__TEST_API__.getState().currentTime)).toBe(30);
  // 深連結參數（t=）會在 500ms 內同步；reload 時 t= 優先於 localStorage 位置
  await expect.poll(() => new URL(page.url()).searchParams.get('t')).toBe('30');

  // reload 後倍速與進度都保留
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('.session-article-title')).toContainText(TITLE);
  await expect.poll(() => page.evaluate(() => {
    const state = (window as any).__TEST_API__?.getState?.();
    return state ? { currentTime: state.currentTime, playbackRate: state.playbackRate } : null;
  })).toMatchObject({ currentTime: 30, playbackRate: 1.2 });
  await expect(page.locator('#playback-rate-btn')).toHaveText('1.2x');
  await expect(page.locator('#compact-seek-slider')).toHaveValue('30');
  await expect(page.locator('.compact-time-readout')).toContainText('0:30');
  await expect(page.locator('[data-testid="player-current-sentence"]')).not.toHaveText('');
});
