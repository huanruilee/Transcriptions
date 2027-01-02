import {test,expect,type Page} from '@playwright/test';

const READER_URL='?course=ru-zhong-lun#session-01';

async function waitForArticle(page:Page){
 await expect(page.locator('.transcript-article')).toBeVisible();
 await expect(page.locator('.paragraph-block > .sentence').first()).toBeVisible();
}

test('F1 閱讀模式首屏看得到第一句逐字稿',async({page})=>{
 await page.route('**/*.mp3',route=>route.abort());
 await page.goto(READER_URL);
 await waitForArticle(page);
 await page.evaluate(()=>document.fonts?.ready);
 await page.evaluate(()=>window.scrollTo(0,0));
 // 書籤／科判目錄／導讀／原始提綱預設收合，內容不掛載
 const prep=page.locator('details.reader-prep');
 await expect(prep).toHaveCount(1);
 expect(await prep.evaluate((el:HTMLDetailsElement)=>el.open),'reader-prep 預設收合').toBe(false);
 expect(await prep.locator('.bookmark-panel').count(),'書籤面板常駐掛載（深連結與既有書籤可用）').toBe(1);
 expect(await prep.locator('#toc-accordion-root').count(),'較重內容收合時不掛載').toBe(0);
 const viewport=page.viewportSize()!;
 const box=await page.locator('.paragraph-block > .sentence').first().boundingBox();
 expect(box,'第一句有版面').not.toBeNull();
 const label=`${viewport.width}x${viewport.height}`;
 expect(box!.y,`${label} 第一句頂端在首屏內`).toBeGreaterThanOrEqual(0);
 expect(box!.y + box!.height,`${label} 第一句底端在首屏內`).toBeLessThanOrEqual(viewport.height);
 if(viewport.width<=768){
  // 手機版：麵包屑與文章標題重複，預設不佔首屏；科判祖先鏈維持單行不截成直排
  await expect(page.locator('.reader-breadcrumb')).toBeHidden();
  const bar=await page.locator('.sticky-doctrinal-bar').boundingBox();
  expect(bar,'科判列有版面').not.toBeNull();
  expect(bar!.height,'科判列單行高度').toBeLessThanOrEqual(44);
 }
});

test('F4 側欄講次列只有一個 Tab 站位，方向鍵可移動焦點',async({page},testInfo)=>{
 test.skip(testInfo.project.name==='mobile','側欄講次列只在桌機版顯示');
 await page.route('**/*.mp3',route=>route.abort());
 await page.goto(READER_URL);
 await waitForArticle(page);
 const items=page.locator('.session-list > .session-item');
 const total=await items.count();
 expect(total,'ru-zhong-lun 講次清單夠長（原 219 筆全進 Tab 序列）').toBeGreaterThan(50);
 const tabbable=page.locator('.session-list > .session-item[tabindex="0"]');
 await expect(tabbable).toHaveCount(1);
 const first=tabbable.first();
 await first.focus();
 const activeId=()=>page.evaluate(()=>document.activeElement?.querySelector('.session-id')?.textContent?.trim()??null);
 const focusedBefore=await activeId();
 await page.keyboard.press('ArrowDown');
 await expect.poll(activeId).not.toBe(focusedBefore);
 await expect(tabbable).toHaveCount(1);
 await page.keyboard.press('End');
 const lastId=(await items.last().locator('.session-id').textContent())?.trim();
 await expect.poll(activeId).toBe(lastId);
 await page.keyboard.press('Home');
 await expect(tabbable).toHaveCount(1);
 // Tab 一次就離開講次清單，鍵盤可繼續到正文／主要控制
 await page.keyboard.press('Tab');
 const stillInList=await page.evaluate(()=>Boolean(document.activeElement?.closest('.session-list')));
 expect(stillInList,'Tab 後離開講次清單').toBe(false);
});

test('F1 1440×900 首屏也看得到第一句逐字稿',async({browser},testInfo)=>{
 test.skip(testInfo.project.name==='mobile','1440 寬度只在桌機專案跑一次');
 const ctx=await browser.newContext({viewport:{width:1440,height:900}});
 try{
  const page=await ctx.newPage();
  await page.route('**/*.mp3',route=>route.abort());
  await page.goto(READER_URL);
  await waitForArticle(page);
  await page.evaluate(()=>document.fonts?.ready);
  await page.evaluate(()=>window.scrollTo(0,0));
  const box=await page.locator('.paragraph-block > .sentence').first().boundingBox();
  expect(box,'第一句有版面').not.toBeNull();
  expect(box!.y,'1440 第一句頂端在首屏內').toBeGreaterThanOrEqual(0);
  expect(box!.y+box!.height,'1440 第一句底端在首屏內').toBeLessThanOrEqual(900);
 }finally{
  await ctx.close();
 }
});

test('科判祖先鏈預覽狀態有可見文字且與狀態一致',async({page})=>{
 await page.route('**/*.mp3',route=>route.abort());
 await page.goto(READER_URL);
 await waitForArticle(page);
 const bar=page.locator('.sticky-doctrinal-bar');
 await expect(bar).toBeVisible();
 const preview=await bar.getAttribute('data-toc-preview');
 if(preview==='true'){
  await expect(bar.locator('.toc-preview-badge')).toBeVisible();
  await expect(bar.locator('.toc-preview-badge')).toHaveText('預覽');
 }else{
  await expect(bar.locator('.toc-preview-badge')).toHaveCount(0);
 }
});

test('科判祖先鏈：錨點前顯示預覽，跳到錨點後即時更新為非預覽',async({page})=>{
 // 釋量論第二品第一講 toc 首錨點 18.62s：t=0 未命中任何節點 → 應顯示預覽徽章
 await page.route('**/*.mp3',route=>route.abort());
 await page.goto('?course=shi-liang-lun-er#session-01');
 await waitForArticle(page);
 const bar=page.locator('.sticky-doctrinal-bar');
 await expect(bar).toHaveAttribute('data-toc-preview','true');
 await expect(bar.locator('.toc-preview-badge')).toBeVisible();
 // 跳到 0:45 段落後已命中錨點 → 預覽徽章消失
 await page.locator('.paragraph-ts-badge').nth(1).click();
 await expect(bar).not.toHaveAttribute('data-toc-preview','true');
 await expect(bar.locator('.toc-preview-badge')).toHaveCount(0);
});
