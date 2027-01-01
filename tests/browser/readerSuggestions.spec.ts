import {test, expect} from '@playwright/test';
import {installReaderCourseFixture,installReaderSessionFixture,expectReaderTierState,expectFrozenReviewBadges,READER_COURSE_QUERY} from './fixtures/readerCourseFixture';

const COURSE = 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770';
const SESSION = '26';

// 句號固定為 seg-3706：session_26 校稿後（badge 清理／新共識重跑）原 seg-0049 的
// originalText 已與現行正文不符，建議側錄依 fail-closed 設計不再顯示該句徽章；
// seg-3706 是現行正文仍與側錄 originalText 相符且含 2 列建議的句子。
const SENTENCE = 'seg-3706';

test('reader AI 建議：徽章、面板鍵盤裁決、localStorage 與 JSON 匯出', async ({page}) => {
  // 段級 tier 凍結為候選態：AI 建議面板與段級 tier 无关，repo 翻 tier 也不该让这支红。
  await installReaderCourseFixture(page, {state: 'candidate'});
  await installReaderSessionFixture(page, {sessionId: '26'});
  await page.addInitScript(() => {
    localStorage.removeItem('reader-adjudication:v1:cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770:26');
  });
  await page.goto(`?course=${COURSE}#session-${SESSION}`, {waitUntil: 'domcontentloaded'});
  await expectReaderTierState(page, 'candidate');
  const badge = page.locator(`[data-testid="suggestion-badge-${SENTENCE}"]`);
  await expect(badge).toBeVisible();
  const sentenceBefore = await page.locator(`#${SENTENCE}`).innerText();

  await badge.click();
  const panel = page.locator('[data-testid="suggestion-panel"]');
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('aria-label', 'AI 建議');

  const rows = panel.locator('[data-suggestion-id]');
  await expect(rows.first()).toBeVisible();
  const total = await rows.count();
  expect(total).toBeGreaterThan(0);

  const cursorRow = panel.locator('.suggestion-row.is-cursor').first();
  const cursorText = await cursorRow.innerText();
  // 時間碼必須來自句子的 start（不是 0:00）。
  const timeText = await cursorRow.locator('.suggestion-time').innerText();
  expect(timeText).not.toBe('0:00');
  // 面板取得焦點：'j' 移動游標，不是全域後退 10 秒。
  const timeBefore = await page.evaluate(() => (window as any).__TEST_API__?.getState()?.currentTime ?? 0);
  await page.keyboard.press('j');
  await expect(panel.locator('.suggestion-row.is-cursor').first()).not.toHaveText(cursorText);
  const timeAfter = await page.evaluate(() => (window as any).__TEST_API__?.getState()?.currentTime ?? 0);
  expect(timeAfter).toBeGreaterThan(timeBefore - 12);
  expect(timeAfter).toBeGreaterThan(0);

  await page.keyboard.press('k');
  const firstRow = panel.locator('.suggestion-row.is-cursor').first();
  const firstId = await firstRow.getAttribute('data-suggestion-id');
  await page.keyboard.press('a');
  await expect(firstRow).toHaveClass(/is-accepted/);
  const stored = await page.evaluate(() => localStorage.getItem('reader-adjudication:v1:cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770:26'));
  expect(stored || '').toContain(firstId || '');
  expect(stored || '').toContain('"decision":"accept"');

  await page.keyboard.press('u');
  await expect(firstRow).not.toHaveClass(/is-accepted/);
  await page.keyboard.press('r');
  await expect(firstRow).toHaveClass(/is-rejected/);

  await panel.locator('[data-testid="suggestion-export"]').click();
  const json = await panel.locator('[data-testid="suggestion-json"]').inputValue();
  const parsed = JSON.parse(json);
  expect(parsed.schema).toBe('reader-adjudication-export/v1');
  expect(parsed.copyright).toBe('版權屬原作者，此處僅自學參考用，禁止轉載。');
  expect(parsed.decisions.length).toBeGreaterThan(0);

  // 正文未被覆寫：原句文字不變，接受僅以顯示層標記（del/ins）。
  const sentenceAfter = await page.locator(`#${SENTENCE}`).innerText();
  expect(sentenceAfter.startsWith(sentenceBefore.trim()) || sentenceAfter.includes('前面詩節又講到')).toBe(true);
  await expect(panel).toContainText('版權屬原作者，此處僅自學參考用，禁止轉載。');

  // Escape 關閉面板；關閉後全域 j/k 恢復。
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});

// 雙態斷言（S2）：已發布態沒有過渡旁註與切換鈕，但 AI 建議徽章／面板與句級待核徽章照樣可用。
test('reader AI 建議：已發布態仍顯示建議徽章與句級待核徽章，且無過渡旁註', async ({page}) => {
  await installReaderCourseFixture(page, {state: 'published'});
  await installReaderSessionFixture(page, {sessionId: '26'});
  await page.addInitScript(() => {
    localStorage.removeItem('reader-adjudication:v1:cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770:26');
  });
  await page.goto(`${READER_COURSE_QUERY}#session-${SESSION}`, {waitUntil: 'domcontentloaded'});
  await expectReaderTierState(page, 'published');
  await expect(page.locator('.transition-note-toggle')).toHaveCount(0);
  await expect(page.locator('[data-note]')).toHaveCount(0);
  await expectFrozenReviewBadges(page, '26');
  const badge = page.locator(`[data-testid="suggestion-badge-${SENTENCE}"]`);
  await expect(badge).toBeVisible();
  await badge.click();
  const panel = page.locator('[data-testid="suggestion-panel"]');
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-suggestion-id]').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});
