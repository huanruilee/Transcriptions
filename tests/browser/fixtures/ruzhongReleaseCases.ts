// 入中論善顯密意疏（ru-zhong-lun）46 講 release 驗收 — 資料驅動 case builder。
//
// 來源：原本 46 支 `ruzhong*Release.spec.ts`（每支 14–15 行、單一 mega-assertion，內容只差
// 該講的 session JSON 與少數凍結常數）。S3 把 46 支合成一支資料驅動 spec，這支模組是共用實作：
//   • tests/browser/ruzhongRelease.spec.ts        跑 manifest 全部 46 講（可用 READER_RUZHONG_LECTURES 過濾）
//   • tests/browser/ruzhong01Release.spec.ts      只跑 ruzhong01（CORE_MATCH 硬寫這兩個檔名，未經 Lee 核准不動 config）
//   • tests/browser/ruzhong60aRelease.spec.ts     只跑 ruzhong60a
//
// 預期值來源（不使用被測輸出自我驗證）：
//   1. 該講自己的 session JSON（fixture 輸入）：sentences、verbatimSentences、reviewNeeded／uncertainty、
//      qualityReview.readerNotice／pendingItems、lastUpdated。
//   2. manifest 內由原 spec 逐字抽出的凍結常數（title、sourceOutlineText、verbatimSentenceCount、
//      verbatimReviewBadgeCount、verbatimBadgeSentenceId、tocAnchors、drawer title、原音連結、assets 守衛）。
//      → 這些常數當 drift 守衛：與 session JSON 衍生值不符就在測試開頭紅，不靜默放行。
//   3. dist/index.html 列出的 asset 清單與 dist 檔案 sha256（原本就是這樣比）。
import {test, expect} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const manifestPath = path.join(repoRoot, 'tests/browser/fixtures/ruzhongReleaseManifest.json');

export interface RuzhongTocAnchor {
  paragraph: 'first' | number;
  target: 'page' | 'title';
  negate: boolean;
  matcher: 'toHaveText' | 'toContainText';
  value: string;
}

export interface RuzhongReleaseLecture {
  id: string;
  lecture: string;
  fragment: string;
  sessionFile: string;
  title: string | null;
  sourceOutlineText: string;
  sentenceBadgeMode: 'pendingItems' | 'suspicionText';
  verbatimSentenceCount: number;
  verbatimReviewBadgeCount: number | null;
  verbatimBadgeDerivedFromSession: boolean;
  verbatimBadgeSentenceId: string | null;
  verbatimDrawerTitle: string;
  originalAudioLink: boolean;
  tocAnchors: RuzhongTocAnchor[];
  requireAssets: boolean;
  screenshot: string;
}

interface RuzhongReleaseManifest {
  courseId: string;
  courseRoot: string;
  count: number;
  lectures: RuzhongReleaseLecture[];
}

export const ruzhongReleaseManifest: RuzhongReleaseManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

// process 內快取：同一輪測試中 dist/ 與 dist/index.html 不會變，asset 清單與本地
// sha256 只需算一次（46 講 × 2 viewport 原本每支 test 都重讀 dist/index.html 並重算
// 兩個 asset 的 sha256）。遠端 response body 的 sha256 仍然每支 test 現算後比對。
let cachedReleaseAssets: string[] | null = null;
function releaseAssets(): string[] {
  if (cachedReleaseAssets === null) {
    const html = fs.readFileSync(path.join(repoRoot, 'dist/index.html'), 'utf8');
    cachedReleaseAssets = [...html.matchAll(/(?:src|href)="(\/Transcriptions\/assets\/[^"]+)"/g)].map(m => m[1]);
  }
  return cachedReleaseAssets;
}

const localAssetDigests = new Map<string, string>();
function localAssetSha256(asset: string): string {
  const cached = localAssetDigests.get(asset);
  if (cached !== undefined) return cached;
  const digest = createHash('sha256')
    .update(fs.readFileSync(path.join(repoRoot, 'dist', asset.slice('/Transcriptions/'.length))))
    .digest('hex');
  localAssetDigests.set(asset, digest);
  return digest;
}

export function defineRuzhongReleaseCases(lectures: RuzhongReleaseLecture[]) {
  for (const lec of lectures) {
    test.describe(lec.id, () => {
      test('original URL, pending labels, full text, raw view and actual download match release', async ({page}, info) => {
        const source = JSON.parse(fs.readFileSync(path.join(repoRoot, ruzhongReleaseManifest.courseRoot, 'sessions', lec.sessionFile), 'utf8'));
        const rows: any[] = source.paragraphs.flatMap((p: any) => p.sentences);
        const verbatimRows: any[] = source.paragraphs.flatMap((p: any) => p.verbatimSentences);
        const assets = releaseAssets();
        if (lec.requireAssets && assets.length < 2) throw new Error('Missing release assets');

        // drift 守衛：凍結常數（原 spec 的獨立預期值）必須與該講 session JSON 相符，否則紅在資料層。
        expect(verbatimRows.length, `drift: ${lec.id} verbatimSentences 總數與凍結常數 ${lec.verbatimSentenceCount} 不符`).toBe(lec.verbatimSentenceCount);
        const expectedVerbatimBadges = verbatimRows.filter((v: any) => v.reviewNeeded || v.uncertainty).length;
        if (!lec.verbatimBadgeDerivedFromSession) {
          expect(expectedVerbatimBadges, `drift: ${lec.id} verbatim 待核數與凍結常數 ${lec.verbatimReviewBadgeCount} 不符`).toBe(lec.verbatimReviewBadgeCount);
        }

        await page.route(/https:\/\/(?:[^/]+\.)?(?:youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\//, r => r.abort());
        // Full audio decode and real native first/last seek are separately verified against hash-matched official audio locally.
        await page.route('https://buddha.flyday.com.tw/**', r => r.abort());
        const errors: string[] = [];
        const responses = new Map<string, import('@playwright/test').Response>();
        page.on('pageerror', e => errors.push(e.message));
        page.on('response', r => {const p = new URL(r.url()).pathname; if (assets.includes(p)) responses.set(p, r)});

        await page.goto(`?course=${ruzhongReleaseManifest.courseId}#${lec.fragment}`);
        if (lec.title) await expect(page.locator('.session-article-title')).toContainText(lec.title);
        await expect(page.locator('.session-reader-notice')).toContainText(source.qualityReview.readerNotice);
        await expect(page.locator('.update-tag')).toContainText(source.lastUpdated);
        await expect(page.locator('.status-tag')).toContainText('待');
        if (lec.originalAudioLink) await expect(page.getByRole('link', {name: '原音抽查與待覆核清單'})).toBeVisible();

        const sentences = page.locator('.paragraph-block > .sentence');
        await expect(sentences).toHaveCount(rows.length);
        expect(await sentences.evaluateAll(nodes => nodes.map(n => ({id: n.id, text: [...n.querySelectorAll(':scope > span:not(.sentence-review-badge):not(.sentence-note-badge)')].map(s => s.textContent).join('')})))).toEqual(rows.map((s: any) => ({id: s.id, text: s.text})));

        for (const anchor of lec.tocAnchors) {
          const block = anchor.paragraph === 'first' ? page.locator('.paragraph-block').first() : page.locator('.paragraph-block').nth(anchor.paragraph);
          const target = block.locator(anchor.target === 'page' ? '.toc-anchor-page' : '.toc-anchor-title');
          if (anchor.negate) await expect(target).not.toContainText(anchor.value);
          else if (anchor.matcher === 'toHaveText') await expect(target).toHaveText(anchor.value);
          else await expect(target).toContainText(anchor.value);
        }
        await expect(page.locator('.source-outline')).toContainText(lec.sourceOutlineText);
        const expectedSentenceBadges = lec.sentenceBadgeMode === 'pendingItems'
          ? source.qualityReview.pendingItems.length
          : rows.filter((s: any) => s.text.includes('【存疑】')).length;
        await expect(page.locator('.sentence-review-badge')).toHaveCount(expectedSentenceBadges);

        await page.locator('.verbatim-global-toggle-btn').click();
        await expect(page.locator('.verbatim-sentence-item')).toHaveCount(verbatimRows.length);
        await expect(page.locator('.verbatim-review-badge')).toHaveCount(expectedVerbatimBadges);
        if (lec.verbatimBadgeSentenceId) await expect(page.locator(`#${lec.verbatimBadgeSentenceId} .verbatim-review-badge`)).toBeVisible();
        await expect(page.locator('.verbatim-drawer-title').first()).toContainText(lec.verbatimDrawerTitle);
        expect(await page.locator('.verbatim-sentence-item').evaluateAll(nodes => nodes.map(n => ({id: n.id, text: n.querySelector('.verbatim-text')?.textContent?.trim()})))).toEqual(verbatimRows.map((s: any) => ({id: s.id, text: s.text})));

        const button = page.locator('#download-transcript-mobile-btn');
        await button.scrollIntoViewIfNeeded();
        const downloadPromise = page.waitForEvent('download');
        if (info.project.name === 'mobile') await button.tap(); else await button.click();
        const d = await downloadPromise;
        const text = fs.readFileSync((await d.path())!, 'utf8');
        expect(text).toContain(source.qualityReview.readerNotice);
        expect(text).toContain(source.lastUpdated);
        expect(text.split('\n').filter(l => /^\[\d\d:\d\d:\d\d\]/.test(l))).toEqual(rows.map((s: any) => `[${[Math.floor(s.start / 3600), Math.floor(s.start % 3600 / 60), Math.floor(s.start % 60)].map(n => String(n).padStart(2, '0')).join(':')}] ${s.text.trim()}`));
        expect(text).toContain(rows.at(-1).text);

        await expect.poll(() => responses.size).toBe(assets.length);
        for (const a of assets) {
          const r = responses.get(a)!;
          expect(r.ok()).toBe(true);
          expect(createHash('sha256').update(await r.body()).digest('hex')).toBe(localAssetSha256(a));
        }

        if (info.project.name === 'mobile') expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        expect(errors).toEqual([]);
        await page.locator('.session-article-title').scrollIntoViewIfNeeded();
        await page.screenshot({path: info.outputPath(lec.screenshot)});
      });
    });
  }
}

// 依 READER_RUZHONG_LECTURES（逗號分隔，接受 `ruzhong01` 或 `01`／`60A`）過濾；未設定＝全 46 講。
export function selectRuzhongReleaseLectures(ids?: string[]): RuzhongReleaseLecture[] {
  const wanted = ids ?? (process.env.READER_RUZHONG_LECTURES
    ? process.env.READER_RUZHONG_LECTURES.split(',').map(s => s.trim()).filter(Boolean)
    : undefined);
  if (!wanted || wanted.length === 0) return ruzhongReleaseManifest.lectures;
  const selected = ruzhongReleaseManifest.lectures.filter(l => wanted.includes(l.id) || wanted.includes(l.lecture));
  const missing = wanted.filter(w => !selected.some(l => l.id === w || l.lecture === w));
  if (missing.length) throw new Error(`ruzhongReleaseManifest 找不到講次：${missing.join(', ')}`);
  return selected;
}
