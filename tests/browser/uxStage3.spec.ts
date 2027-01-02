import { test, expect } from '@playwright/test';
import path from 'node:path';

test('朝聖正行 session-22：Stage 3 深連結、引用與導讀證據', async ({ page }, testInfo) => {
  const readerBase = process.env.READER_BASE_URL || 'http://127.0.0.1:4173/Transcriptions/';
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(readerBase).origin });
  await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&t=600#session-22', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.session-article-title')).toContainText('2026.12.12印度朝聖法師開示');
  await expect.poll(() => page.evaluate(() => (window as any).__TEST_API__?.getState()?.currentTime)).toBe(600);
  await expect(page.locator('.sentence.active')).toBeVisible();

  const copyButton = page.locator('.sentence.active .sentence-citation-btn').first();
  await expect(copyButton).toBeVisible();
  await copyButton.click();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).toContain('朝聖正行');
  expect(clipboard).toContain(`連結：${readerBase}`);
  expect(new URL(clipboard.split('連結：')[1].split('\n')[0]).searchParams.get('course')).toBe('cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770');
  expect(clipboard).not.toMatch(/\[(疑|存疑|待定|旁註|註)[：:]/);

  // 導讀證據現在收在閱讀前準備摺疊區（F1 首屏正文），先展開再點。
  const prep = page.locator('details.reader-prep');
  if (await prep.count()) {
    if (!(await prep.evaluate((el: HTMLDetailsElement) => el.open))) {
      await prep.locator('summary').first().click();
      await expect.poll(() => prep.evaluate((el: HTMLDetailsElement) => el.open)).toBe(true);
    }
  }
  const evidence = page.locator('.overview-evidence-link').first();
  if (await evidence.count()) {
    await evidence.click();
    await expect(page.locator('.sentence.active')).toBeVisible();
  }

  const evidenceDir = process.env.UX_STAGE3_EVIDENCE_DIR;
  const screenshotPath = evidenceDir
    ? path.join(evidenceDir, `lee-session22-stage3-${testInfo.project.name}.png`)
    : testInfo.outputPath(`lee-session22-stage3-${testInfo.project.name}.png`);
  await page.screenshot({ path: screenshotPath, fullPage: false });
  await testInfo.attach('stage3-session22', { path: screenshotPath, contentType: 'image/png' });
});
