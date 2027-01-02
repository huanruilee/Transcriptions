import {test,expect} from '@playwright/test';
import {installReaderCourseFixture,installReaderSessionFixture,expectReaderTierState,expectFrozenReviewBadges} from './fixtures/readerCourseFixture';
const COURSE='cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770';
// S2 凍結層：段級 tier 固定在候選態、session_09 的句級旗標與 seg-0033 時間戳釘住，
// 讓校核模式的 spec 不隨 repo 的 tier 翻轉或句級重算而紅（page.route 只改瀏覽器端回應）。
test.beforeEach(async({page})=>{
 await installReaderCourseFixture(page,{state:'candidate'});
 await installReaderSessionFixture(page,{sessionId:'09'});
});
test('proofread real session: local persistence, export, deep link and mobile controls',async({page})=>{
 // Native transport is stubbed below; remote metadata must not restore t=557
 // between the controlled playback click and the relative seek assertion.
 await page.route('**/*.mp3',route=>route.abort());
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&t=557&segId=seg-0033&proofread=1#session-09');
 const panel=page.locator('.proofread-panel');
 await expect(panel).toBeVisible();
 await expect(page.locator('#seg-0033')).toHaveClass(/proofread-linked/);
 await expect(page.locator('#seg-0033 .proofread-raw')).toContainText('然後禮拜的時候');
 await page.locator('#seg-0033 [data-action="edit"]').click();
 const original=await page.locator('#seg-0033 textarea').inputValue();
 const raw=await page.locator('#seg-0033 .proofread-raw').textContent();
 await page.locator('#seg-0033 textarea').fill(original+'（校核測試）');
 await page.locator('#seg-0033 [data-action="save"]').click();
 await page.reload();
 await expect(page.locator('#seg-0033 .proofread-corrected')).toHaveText(original+'（校核測試）');
 await expect(page.locator('#seg-0033 .proofread-raw')).toHaveText(raw!);
 // The panel renders before the async mount finishes restoring the deep link.
 // Wait for the reader store too, so restoration cannot race the playback click.
 await expect(page.locator('.time-readout')).toHaveText('9:17');
 // Stub only native media transport; exercise the real reader seek and end-bound handler.
 await page.evaluate(()=>{
  const audio=document.getElementById('audio-element') as HTMLAudioElement;
  (window as any).__proofreadMedia={plays:0,pauses:0,time:0};
  const state=(window as any).__proofreadMedia;
  Object.defineProperties(audio,{readyState:{get:()=>1},currentTime:{get:()=>state.time,set:(v:number)=>{state.time=v;}}});
  audio.play=async()=>{state.plays++;};audio.pause=()=>{state.pauses++;};audio.load=()=>{};
 });
 await page.locator('#seg-0033 [data-action="play"]').click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__proofreadMedia.plays)).toBe(1);
 expect(await page.evaluate(()=>(window as any).__proofreadMedia.time)).toBe(555.51);
 const pausesBeforeSeek=await page.evaluate(()=>(window as any).__proofreadMedia.pauses);
 // This session uses MP3; the footer +10 button belongs only to YouTube.
 // L invokes the same public seekRelative(10) path for either media type.
 await page.keyboard.press('l');
 await expect.poll(()=>page.evaluate(()=>(window as any).__proofreadMedia.time)).toBe(565.51);
 await page.evaluate(()=>{const audio=document.getElementById('audio-element') as HTMLAudioElement;audio.currentTime=600;audio.dispatchEvent(new Event('timeupdate'));});
 expect(await page.evaluate(()=>(window as any).__proofreadMedia.pauses)).toBe(pausesBeforeSeek);
 await page.locator('#seg-0033 [data-action="play"]').click();
 await page.evaluate(()=>{const audio=document.getElementById('audio-element') as HTMLAudioElement;audio.currentTime=586.40;audio.dispatchEvent(new Event('timeupdate'));});
 await expect.poll(()=>page.evaluate(()=>(window as any).__proofreadMedia.pauses)).toBeGreaterThan(0);
 await panel.getByTestId('proofread-filter').check();
 await expect(page.locator('#seg-0033')).toBeVisible(); // linked accepted target remains accessible
 const download=page.waitForEvent('download');
 await panel.getByRole('button',{name:'下載修正 JSON'}).click();
 const file=await download;expect(file.suggestedFilename()).toMatch(/proofread-.*09.json/);
 await expect(panel).toContainText('已匯出：');
 const data=JSON.parse(await panel.getByTestId('proofread-export').inputValue());
 expect(data.corrections).toHaveLength(1);
 expect(data.corrections[0]).toMatchObject({course:'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770',session:'09',segId:'seg-0033',originalText:original,correctedText:original+'（校核測試）',action:'edit'});
 await panel.getByRole('button',{name:'取消定位'}).click();
 await expect(page.locator('#seg-0033')).toHaveCount(0);
 await panel.getByTestId('proofread-filter').uncheck();
 await page.locator('#seg-0033 [data-action="awaiting"]').click();
 await panel.getByTestId('proofread-filter').check();
 await expect(page.locator('#seg-0033')).toBeVisible();
 for(const button of await page.locator('#seg-0033 button').all()){
  const box=await button.boundingBox();expect(box!.height).toBeGreaterThanOrEqual(44);expect(box!.width).toBeGreaterThanOrEqual(44);
 }
 await page.getByRole('button',{name:'結束校核模式'}).click();
 await expect(panel).toHaveCount(0);
 await expect(page.locator('.paragraph-block').first()).toBeVisible();
 await expect(page.locator('#seg-0033')).toContainText(original);
 await expect(page.locator('#seg-0033')).not.toContainText('（校核測試）');
});

test('double-click inline edit confirms, cancels, persists and downloads the existing JSON schema',async({page})=>{
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&segId=seg-0033&proofread=1#session-09');
 const row=page.locator('#seg-0033');
 const sentence=row.locator('.proofread-corrected');
 const original=await sentence.textContent();
 const raw=await row.locator('.proofread-raw').textContent();
 const key='reader-proofread:v1:["cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770","09","seg-0033"]';
 await sentence.dblclick();
 const inline=row.getByTestId('proofread-inline');
 await expect(inline).toBeFocused();
 await expect(inline).toHaveValue(original!);
 await inline.fill('這次改字取消');
 await inline.press('Escape');
 await expect(inline).toHaveCount(0);
 await expect(sentence).toHaveText(original!);
 expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBeNull();
 await sentence.dblclick();
 await inline.fill(original+'（雙擊校定）');
 await inline.press('Enter');
 await expect(inline).toHaveCount(0);
 await expect(row).toContainText('已校（本機）');
 await expect(page.locator('.proofread-panel [role="status"]')).toContainText('已校 1');
 const saved=await page.evaluate(key=>localStorage.getItem(key),key);
 expect(JSON.parse(saved!)).toMatchObject({originalText:original,correctedText:original+'（雙擊校定）',action:'edit'});
 await sentence.dblclick();
 await inline.fill('已有校定後取消');
 await inline.press('Escape');
 expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe(saved);
 await page.reload();
 await expect(sentence).toHaveText(original+'（雙擊校定）');
 await expect(row.locator('.proofread-raw')).toHaveText(raw!);
 await sentence.dblclick();
 await expect(inline).toHaveValue(original+'（雙擊校定）');
 await inline.fill(original+'（離焦校定）');
 await row.locator('.proofread-raw').click();
 await expect(inline).toBeVisible();
 await row.locator('[data-action=save]').click();
 await expect(inline).toHaveCount(0);
 await expect(sentence).toHaveText(original+'（離焦校定）');
 const downloadPromise=page.waitForEvent('download');
 await page.getByRole('button',{name:'下載修正 JSON'}).click();
 const download=await downloadPromise;
 const stream=await download.createReadStream();
 const chunks:Buffer[]=[];
 for await(const chunk of stream!)chunks.push(Buffer.from(chunk));
 const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 expect(data.version).toBe(1);
 expect(data.corrections).toHaveLength(1);
 expect(data.corrections[0]).toMatchObject({course:'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770',session:'09',segId:'seg-0033',originalText:original,correctedText:original+'（離焦校定）',action:'edit'});
 await page.getByRole('button',{name:'結束校核模式'}).click();
 await expect(page.locator('.proofread-panel')).toHaveCount(0);
 await expect(page.locator('#seg-0033')).toContainText(original!);
 await page.locator('#seg-0033').dblclick();
 await expect(page.getByTestId('proofread-inline')).toHaveCount(0);
 expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!).correctedText,key)).toBe(original+'（離焦校定）');
});

test('session 12 keeps a single draft through IME, playback and awaiting, with sticky exports',async({page})=>{
 await page.route('**/*.mp3',route=>route.abort());
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&proofread=1#session-12');
 const panel=page.locator('.proofread-panel');
 const toolbar=panel.locator('.proofread-toolbar');
 await expect(toolbar.locator('button:disabled')).toHaveCount(3);
 await expect(panel.locator('textarea')).toHaveCount(0);
 const row=panel.locator('.proofread-row').nth(20);
 const text=row.locator('.proofread-corrected');
 await text.evaluate(el=>el.scrollIntoView({block:'center'}));
 await expect(toolbar).toBeInViewport({ratio:0.95});
 await expect(toolbar).toHaveCSS('position','sticky');
 await expect(text).toHaveCSS('touch-action','manipulation');
 await expect(text).toHaveAttribute('role','button');
 await expect(text).toHaveAttribute('tabindex','0');
 await text.press('Enter');
 const input=row.locator('textarea');
 await expect(input).toBeFocused();
 await input.dispatchEvent('compositionstart');
 await input.evaluate((el:HTMLTextAreaElement)=>{
   el.value='組字完成';
   el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
   el.blur();
   el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
   el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
 });
 await expect(input).toHaveValue('組字完成');
 await expect(toolbar.locator('button:disabled')).toHaveCount(3);
 await row.locator('[data-action=play]').click();
 await expect(input).toHaveValue('組字完成');
 await row.locator('[data-action=awaiting]').click();
 await expect(input).toHaveValue('組字完成');
 await expect(toolbar.getByTestId('proofread-json')).toBeEnabled();
 await panel.locator('.proofread-row').nth(21).locator('[data-action=edit]').click();
 await expect(panel.locator('textarea')).toHaveCount(1);
 await expect(input).toHaveValue('組字完成');
 await input.fill(' ');
 await row.locator('[data-action=save]').click();
 await expect(input).toHaveAttribute('aria-invalid','true');
 await expect(row.getByRole('alert').filter({hasText:'校正文不可空白'})).toBeVisible();
 await row.locator('[data-action=cancel]').click();
 await expect(text).toBeFocused();
 await expect(text).not.toHaveText('組字完成');
 await row.locator('[data-action=edit]').click();
 await input.fill('手機校定');
 if(await page.evaluate(()=>navigator.maxTouchPoints>0))await row.locator('[data-action=save]').tap();
 else await row.locator('[data-action=save]').press('Space');
 const activeId=await panel.locator(".proofread-bottom span").textContent();
 await expect(panel.locator(`#${activeId} .proofread-corrected`)).toBeFocused();
 await expect(text).toHaveText('手機校定');
 await toolbar.getByTestId('proofread-json').click();
 await expect(panel.getByTestId('proofread-export')).toBeFocused();
 await expect(panel.getByTestId('proofread-export')).toBeInViewport();
});

test('selection, timecodes, keyboard editing, offline queue, draft recovery and reviewed import',async({page,context})=>{
 await page.route(/^https:\/\//,route=>route.abort());
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&segId=seg-0033&proofread=1#session-09');
 const panel=page.locator('.proofread-panel');const row=page.locator('#seg-0033');const text=row.locator('.proofread-corrected');
 await expect(text).toBeVisible();const original=await text.textContent();
 await expect(row.locator('.proofread-save-status')).toHaveText('○ 未修改');
 await expect.poll(()=>page.evaluate(()=>(window as any).__TEST_API__.getState().activeSentenceId)).toBe('seg-0033');
 // Drag real pointer input across text, without disabling user selection or pointer capture.
 await text.evaluate(el=>{
  const safeTop=document.querySelector('.proofread-toolbar')!.getBoundingClientRect().bottom+24;
  window.scrollBy({top:el.getBoundingClientRect().top-safeTop,behavior:'instant'});
 });
 const box=(await text.boundingBox())!;
 await page.mouse.move(box.x+5,box.y+12);await page.mouse.down();
 await page.mouse.move(box.x+Math.min(150,box.width-8),box.y+12,{steps:10});await page.mouse.up();
 expect(await page.evaluate(()=>getSelection()?.toString().trim().length || 0)).toBeGreaterThan(0);
 await expect(row.getByTestId('proofread-inline')).toHaveCount(0);
 // A spurious dblclick immediately following that drag must not convert selection into editing.
 await text.dispatchEvent('dblclick');
 await expect(row.getByTestId('proofread-inline')).toHaveCount(0);
 expect(await text.evaluate(el=>getComputedStyle(el).userSelect)).toBe('text');
 // A new, native double-click is deliberate editing even with an existing word selection.
 await text.dblclick();await expect(row.getByTestId('proofread-inline')).toBeFocused();
 await row.getByTestId('proofread-inline').press('Escape');
 await page.evaluate(()=>getSelection()?.removeAllRanges());
 await page.evaluate(()=>{
  const audio=document.getElementById('audio-element') as HTMLAudioElement;
  const state={time:0,plays:0};(window as any).__uxMedia=state;
  Object.defineProperties(audio,{readyState:{get:()=>1},currentTime:{get:()=>state.time,set:(v:number)=>{state.time=v;}}});
  audio.play=async()=>{state.plays++;};audio.pause=()=>{};audio.load=()=>{};
 });
 await row.getByRole('button',{name:'播放 seg-0033 時間碼'}).click();
 await expect(row.getByTestId('proofread-inline')).toHaveCount(0);
 await expect.poll(()=>page.evaluate(()=>(window as any).__uxMedia.time)).toBe(555.51);
 await text.press('Enter');const input=row.getByTestId('proofread-inline');
 await input.fill(original+'（未存草稿）');
 await expect(row).toContainText('✎ 未儲存');
 expect(await page.evaluate(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;})).toBe(true);
 await page.reload();await expect(input).toHaveValue(original+'（未存草稿）');
 await context.setOffline(true);await input.press('Enter');
 await expect(row).toContainText('☷ 離線：已排入本機佇列');
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('reader-proofread-queue:v1')!).corrections.length)).toBe(1);
 await context.setOffline(false);await expect(row).toContainText('✓ 本機已存（尚未回寫 GitHub）');
 await expect(panel).not.toContainText('已存雲端');
 expect(await page.evaluate(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;})).toBe(false);
 await row.locator('[data-action=next]').press('Enter');
 expect(await page.evaluate(()=>document.activeElement?.className)).toContain('proofread-corrected');
 await page.reload();await expect(text).toHaveText(original+'（未存草稿）');
 const data={version:1,corrections:[{course:'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770',session:'09',segId:'seg-0033',originalText:original,correctedText:'匯入校訂版',action:'edit',time:new Date().toISOString()}]};
 await panel.locator('.proofread-transfer>summary').click();
 await panel.getByLabel('匯入修正 JSON',{exact:true}).setInputFiles({name:'correction.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
 await expect(panel.getByTestId('import-preview')).toContainText('將覆蓋 1 句');
 await expect(text).toHaveText(original+'（未存草稿）');
 await panel.locator('[data-action=confirm-import]').click();await expect(text).toHaveText('匯入校訂版');
 await row.getByTestId('alternate-version').locator('summary').click();
 await expect(row.getByTestId('alternate-version')).toContainText(original+'（未存草稿）');
 await row.locator('[data-action=switch-version]').click();await expect(text).toHaveText(original+'（未存草稿）');
 const queueDownload=page.waitForEvent('download');await panel.getByRole('button',{name:'匯出本機佇列'}).click();
 expect((await queueDownload).suggestedFilename()).toBe('proofread-queue.json');
});

test('header groups, scoped search, distinct playback marks, timecodes and mobile disclosure',async({page},testInfo)=>{
 await page.route(/^https:\/\//,route=>route.abort());
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-09');
 await expect(page.locator('.session-article-title')).toBeVisible();
 if(testInfo.project.name==='mobile')await page.locator('.header-tools>summary').click();
 for(const name of ['閱讀','校勘','資料'])await expect(page.getByRole('group',{name,exact:true})).toBeVisible();
 await expect(page.locator('#export-notes-btn')).toContainText('下載 Markdown');
 await expect(page.getByRole('button',{name:'切換校核模式'})).toHaveAttribute('aria-pressed','false');
 if(testInfo.project.name==='mobile')await page.locator('.header-tools>summary').click();
 await expect(page.getByTestId('reader-search-box')).toContainText('本講');
 await page.locator('#search-input').fill('禮拜');
 await expect(page.locator('#search-results-counter')).toContainText(/1 \/ \d+ · \d+%/);
 await expect(page.locator('.sentence.search-focused').first()).toBeVisible();
 const selected=page.locator('.sentence.search-focused').first();
 const id=await selected.getAttribute('id');
 await selected.locator('.sentence-time').click();
 await expect(selected).toHaveClass(/active/);await expect(selected).toHaveClass(/search-focused/);
 const styles=await selected.evaluate(el=>({search:getComputedStyle(el).outlineStyle,playing:getComputedStyle(el).boxShadow}));
 expect(styles.search).toBe('dashed');expect(styles.playing).not.toBe('none');
 await page.locator('#search-input').fill('不可能存在的搜尋詞XYZ');
 await expect(page.getByTestId('reader-search-box')).toContainText('0 個結果');
 await expect(page.locator(`[id="${id}"]`)).toHaveClass(/active/);
 await page.getByTestId('cross-search-open').click();
 await expect(page.getByRole('dialog',{name:'跨講搜尋'})).toContainText('搜尋範圍：跨講');
 await page.getByRole('button',{name:'關閉跨講搜尋'}).click();
 await page.setViewportSize({width:390,height:844});
 if(await page.locator('.header-tools').getAttribute('open')!==null)await page.locator('.header-tools>summary').click();
 await page.setViewportSize({width:1280,height:900});
 await expect(page.getByRole('group',{name:'閱讀',exact:true})).toBeVisible();
});

test('session and course navigation can be cancelled and recover the scoped draft',async({page})=>{
 await page.route(/^https:\/\//,route=>route.abort());
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&segId=seg-0033&proofread=1#session-09');
 const row=page.locator('#seg-0033');await row.locator('[data-action=edit]').click();
 await row.getByTestId('proofread-inline').fill('跨講保留的草稿');
 page.once('dialog',dialog=>dialog.dismiss());
 await page.evaluate(()=>(window as any).__TEST_API__.loadSession('10'));
 await expect(row.getByTestId('proofread-inline')).toHaveValue('跨講保留的草稿');
 expect(await page.evaluate(()=>(window as any).__TEST_API__.getState().sessionId)).toBe('09');
 page.once('dialog',dialog=>dialog.accept());
 await page.evaluate(()=>(window as any).__TEST_API__.loadSession('10'));
 await expect.poll(()=>page.evaluate(()=>(window as any).__TEST_API__.getState().sessionId)).toBe('10');
 await page.evaluate(()=>(window as any).__TEST_API__.loadSession('09'));
 await expect(row.getByTestId('proofread-inline')).toHaveValue('跨講保留的草稿');
 page.once('dialog',dialog=>dialog.dismiss());
 await page.locator('#course-select').selectOption('san-zhu-yao-dao',{force:true});
 await expect(page.locator('#course-select')).toHaveValue('cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770');
 await expect(row.getByTestId('proofread-inline')).toHaveValue('跨講保留的草稿');
 page.once('dialog',dialog=>dialog.accept());
 await page.locator('#course-select').selectOption('san-zhu-yao-dao',{force:true});
 await expect(page.locator('.session-article-title')).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>(window as any).__TEST_API__.getState().sessionId)).toBe('01');
 // Unlisted courses remain reachable by direct links, not discovery dropdowns.
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&segId=seg-0033&proofread=1#session-09');
 await expect.poll(()=>page.evaluate(()=>(window as any).__TEST_API__.getState().sessionId)).toBe('09');
 await expect(row.getByTestId('proofread-inline')).toHaveValue('跨講保留的草稿');
 await row.getByTestId('proofread-inline').press('Enter');
 await expect(row.locator('.proofread-save-status')).toContainText('本機已存');
 expect(await page.evaluate(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;})).toBe(false);
 let prompts=0;page.on('dialog',async dialog=>{prompts++;await dialog.accept();});
 await page.evaluate(()=>(window as any).__TEST_API__.loadSession('10'));
 await expect.poll(()=>page.evaluate(()=>(window as any).__TEST_API__.getState().sessionId)).toBe('10');
 await page.locator('#course-select').selectOption('san-zhu-yao-dao',{force:true});
 await expect.poll(()=>page.evaluate(()=>(window as any).__TEST_API__.getState().sessionId)).toBe('01');
 expect(prompts).toBe(0);
});

test('B bottom workflow, resume, undo and playback modes',async({page})=>{
 await page.route('**/*.mp3',route=>route.abort());
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&proofread=1#session-12');
 const panel=page.locator('.proofread-panel');
 await expect(panel).toBeVisible();
 const bar=panel.locator('.proofread-bottom');
 await expect(bar).toHaveCSS('position','fixed');
 await expect(bar).toBeInViewport();
 await expect(panel).toContainText('尚未送出');
 await bar.getByRole('button',{name:'✓ 接受本句',exact:true}).click();
 await expect(panel.locator('[role=status]')).toContainText('已處理 1/');
 await bar.getByRole('button',{name:'Undo 復原'}).click();
 await expect(panel.locator('[role=status]')).toContainText('已處理 0/');
 await bar.getByRole('button',{name:'? 本句仍待核',exact:true}).click();
 await bar.getByRole('button',{name:'下一待核',exact:true}).click();
 await expect(panel.locator('.proofread-flash')).toHaveCount(1);
 await bar.getByLabel('校核播放速度').selectOption('0.75');
 await bar.getByLabel('單句循環').check();
 await bar.getByRole('button',{name:'✎ 編輯本句',exact:true}).click();
 const input=panel.getByTestId('proofread-inline');
 await input.fill('B 流程測試');
 await expect(bar.getByTestId('bottom-save')).toBeInViewport();
 await page.evaluate(()=>{const v=window.visualViewport!;Object.defineProperty(v,'height',{configurable:true,value:window.innerHeight-240});v.dispatchEvent(new Event('resize'));});
 await expect(bar).toHaveCSS('bottom','240px');
 await bar.getByTestId('bottom-save').click();
 await page.evaluate(()=>{const v=window.visualViewport!;delete (v as any).height;v.dispatchEvent(new Event('resize'));});
 await expect(input).toHaveCount(0);
 await bar.getByRole('button',{name:'Undo 復原'}).click();
 await panel.getByTestId('proofread-filter').check();
 const position=await page.evaluate(()=>JSON.parse(localStorage.getItem('reader-proofread-position:v1')!));
 expect(position).toMatchObject({session:'12',onlyAwaiting:true,speed:.75});
 await page.reload();
 await panel.getByTestId('proofread-resume').click();
 await expect(panel.getByTestId('proofread-filter')).toBeChecked();
 await expect(bar.getByLabel('校核播放速度')).toHaveValue('0.75');
 // Native transport is controlled; real timeupdate handlers enforce sentence bounds.
 await page.evaluate(()=>{
  const audio=document.getElementById('audio-element') as HTMLAudioElement;
  (window as any).__b={time:0,plays:0,pauses:0};const state=(window as any).__b;
  Object.defineProperties(audio,{readyState:{get:()=>1},currentTime:{get:()=>state.time,set:(v:number)=>state.time=v}});
  audio.play=async()=>{state.plays++;audio.dispatchEvent(new Event('play'));};
  audio.pause=()=>{state.pauses++;};audio.load=()=>{};
 });
 await bar.getByRole('button',{name:'播放本句／重播',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__b.plays)).toBeGreaterThan(0);
 await expect(panel.locator('.proofread-playing')).toHaveCount(1);
 expect(await page.locator('#audio-element').evaluate((el:HTMLAudioElement)=>el.playbackRate)).toBe(.75);
 const playing=panel.locator('.proofread-playing');
 const end=Number((await playing.locator('p').first().textContent())!.match(/–([\d.]+) 秒/)![1]);
 await bar.getByLabel('單句循環').check();
 const plays=await page.evaluate(()=>(window as any).__b.plays);
 await page.evaluate(end=>{const a=document.getElementById('audio-element') as HTMLAudioElement;a.currentTime=end;a.dispatchEvent(new Event('timeupdate'));},end);
 await expect.poll(()=>page.evaluate(()=>(window as any).__b.plays)).toBeGreaterThan(plays);
 await bar.getByLabel('單句循環').uncheck();
 await page.evaluate(end=>{const a=document.getElementById('audio-element') as HTMLAudioElement;a.currentTime=end;a.dispatchEvent(new Event('timeupdate'));},end);
 await expect.poll(()=>page.evaluate(()=>(window as any).__b.pauses)).toBeGreaterThan(0);
 await page.locator('#audio-element').dispatchEvent('error');
 const retry=panel.getByRole('button',{name:'重試音訊'});
 await expect(retry).toBeVisible();
 const beforeRetry=await page.evaluate(()=>(window as any).__b.plays);
 await retry.click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__b.plays)).toBeGreaterThan(beforeRetry);
 await bar.getByRole('button',{name:'下一句',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__b.plays)).toBeGreaterThan(beforeRetry+1);
 await bar.getByLabel('連續播放').check();
 const nextEnd=Number((await panel.locator('.proofread-playing p').first().textContent())!.match(/–([\d.]+) 秒/)![1]);
 const beforeContinuous=await page.evaluate(()=>(window as any).__b.plays);
 await page.evaluate(end=>{const a=document.getElementById('audio-element') as HTMLAudioElement;a.currentTime=end;a.dispatchEvent(new Event('timeupdate'));},nextEnd);
 await expect.poll(()=>page.evaluate(()=>(window as any).__b.plays)).toBeGreaterThan(beforeContinuous);
});

test('proofread rate survives reload without resume and resets media to 1x',async({page})=>{
 await page.route('**/*.mp3',route=>route.abort());
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&proofread=1#session-12');
 const rate=page.getByLabel('校核播放速度');
 await rate.selectOption('0.75');
 await expect(page.locator('#audio-element')).toHaveJSProperty('playbackRate',.75);
 await page.reload();
 await expect(rate).toHaveValue('0.75');
 await rate.selectOption('1');
 await expect(page.locator('#audio-element')).toHaveJSProperty('playbackRate',1);
});

test('dark-theme next-awaiting flash keeps save-state text readable',async({page})=>{
 await page.route('**/*.mp3',route=>route.abort());
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&proofread=1#session-12');
 const panel=page.locator('.proofread-panel');await expect(panel).toBeVisible();
 if(await page.locator('.header-tools>summary').isVisible())await page.locator('.header-tools>summary').click();
 await page.locator('#theme-zen-btn').click();
 if(await page.locator('.header-tools>summary').isVisible())await page.locator('.header-tools>summary').click();
 await panel.locator('.proofread-bottom').getByRole('button',{name:'下一待核',exact:true}).click();
 const ratio=await panel.locator('.proofread-flash .proofread-save-status').evaluate(el=>{
  const rgb=(value:string)=>value.match(/[\d.]+/g)!.map(Number);
  const foreground=rgb(getComputedStyle(el).color);
  const overlay=rgb(getComputedStyle(el.closest('.proofread-row')!).backgroundColor);
  const base=rgb(getComputedStyle(document.querySelector('.app-root')!).backgroundColor);
  const alpha=overlay[3] ?? 1,background=base.map((channel,i)=>channel*(1-alpha)+overlay[i]*alpha);
  const luminance=(channels:number[])=>channels.slice(0,3).map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
  const values=[luminance(foreground),luminance(background)].sort((a,b)=>b-a);
  return (values[0]+.05)/(values[1]+.05);
 });
 expect(ratio).toBeGreaterThanOrEqual(4.5);
});

test('mobile session drawer stays above the proofreading bottom bar',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.route('**/*.mp3',route=>route.abort());
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&proofread=1#session-12');
 await expect(page.locator('.proofread-bottom')).toBeVisible();
 await page.locator('#sidebar-toggle').click();
 const sidebar=page.locator('.sidebar');await expect(sidebar).toHaveClass(/mobile-open/);
 const last=sidebar.locator('.session-item').last();await last.scrollIntoViewIfNeeded();
 const receivesClick=await last.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('.session-item')===el;
 });
 expect(receivesClick).toBe(true);
 await last.click();
 await expect(last).toHaveAttribute('aria-current','page');
 await expect(sidebar).not.toHaveClass(/mobile-open/);
});

test('cross-course switching asks once even when both courses have session-09 drafts',async({page})=>{
 await page.route(/^https:\/\//,route=>route.abort());
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&proofread=1&segId=seg-0033#session-09');
 await page.locator('#seg-0033 [data-action=edit]').click();
 await page.getByTestId('proofread-inline').fill('甲課09未儲存草稿');
 await page.evaluate(async()=>{
  const data=await (await fetch(new URL('courses/釋量論第二品/sessions/session_09.json',location.href))).json();
  const sentence=(data.sentences || data.paragraphs.flatMap((p:any)=>p.sentences))[0];
  localStorage.setItem('reader-proofread-draft:v1:shi-liang-lun-er:09',JSON.stringify({version:1,id:sentence.id,originalText:sentence.text,text:sentence.text+'（乙課09草稿）'}));
 });
 let prompts=0;page.on('dialog',async dialog=>{prompts++;await dialog.accept();});
 await page.locator('#course-select').selectOption('shi-liang-lun-er',{force:true});
 await expect.poll(()=>page.evaluate(()=>(window as any).__TEST_API__.getState().sessionId)).toBe('01');
 expect(prompts).toBe(1);
 expect(await page.evaluate(()=>localStorage.getItem('reader-proofread-draft:v1:cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770:09'))).toContain('甲課09未儲存草稿');
 expect(await page.evaluate(()=>localStorage.getItem('reader-proofread-draft:v1:shi-liang-lun-er:09'))).toContain('乙課09草稿');
});

test('768px keeps mobile disclosure closed across resize and uses the mobile sidebar',async({page})=>{
 await page.route(/^https:\/\//,route=>route.abort());
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-09');
 await expect(page.locator('.session-article-title')).toBeVisible();
 await page.setViewportSize({width:767,height:900});
 const details=page.locator('.header-tools'),summary=details.locator('summary');
 await expect(summary).toBeVisible();
 if(await details.getAttribute('open')!==null)await summary.click();
 await expect(details).not.toHaveAttribute('open');
 // Settle the native toggle event before crossing the exact CSS boundary.
 await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 await page.setViewportSize({width:768,height:900});
 await expect(details).not.toHaveAttribute('open');
 await page.setViewportSize({width:767,height:900});
 await page.setViewportSize({width:768,height:900});
 await expect(details).not.toHaveAttribute('open');
 await expect(summary).not.toHaveAttribute('aria-expanded');
 await page.locator('#sidebar-toggle').click();
 await expect(page.locator('.sidebar')).toHaveClass(/mobile-open/);
 await expect(page.locator('#sidebar-toggle')).toHaveAttribute('aria-expanded','true');
});

test('ordinary reader ignores dragged selection and opens the editor on native double-click',async({page})=>{
 await page.route(/^https:\/\//,route=>route.abort());
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-09');
 const sentence=page.locator('.paragraph-block > .sentence').first();
 await expect(sentence).toBeVisible();
 await sentence.scrollIntoViewIfNeeded();
 const box=await sentence.evaluate(el=>{
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  let node:Node|null;
  while((node=walker.nextNode()))if(node.textContent!.trim().length>5){
   const range=document.createRange();range.selectNodeContents(node);
   const rect=range.getClientRects()[0];return {x:rect.x,y:rect.y,width:rect.width,height:rect.height};
  }
  throw new Error('Sentence has no selectable text');
 });
 const before=await page.evaluate(()=>(window as any).__TEST_API__.getState().currentTime);
 await page.mouse.move(box.x+2,box.y+box.height/2);await page.mouse.down();
 await page.mouse.move(box.x+Math.min(box.width-2,100),box.y+box.height/2,{steps:8});await page.mouse.up();
 expect(await page.evaluate(()=>window.getSelection()?.isCollapsed)).toBe(false);
 await expect(page.locator('.modal-dialog[aria-labelledby="editor-title"]')).toHaveCount(0);
 expect(await page.evaluate(()=>(window as any).__TEST_API__.getState().currentTime)).toBe(before);
 await page.mouse.dblclick(box.x+10,box.y+box.height/2);
 await expect(page.locator('.modal-dialog[aria-labelledby="editor-title"]')).toBeVisible();
});

// 雙態斷言（S2）：候選態／已發布態各驗一次 — 段級 tier 標籤、退出校核後的句級待核徽章，
// 以及複製契約（候選態標「待閱校版，文字未定稿」，已發布態不標）。
for(const state of ['candidate','published'] as const){
 test(`tier 凍結（${state}）：校核模式段級標籤、句級待核徽章與複製契約`,async({page})=>{
  await page.route('**/*.mp3',route=>route.abort());
  await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(process.env.READER_BASE_URL || 'http://127.0.0.1:4173').origin});
  await installReaderCourseFixture(page,{state});
  await installReaderSessionFixture(page,{sessionId:'09'});
  await page.goto(`?course=${COURSE}&proofread=1#session-09`);
  await expect(page.locator('.proofread-panel')).toBeVisible();
  await expectReaderTierState(page,state);
  if(state==='published')await expect(page.locator('.transition-note-toggle')).toHaveCount(0);
  await page.getByRole('button',{name:'結束校核模式'}).click();
  await expect(page.locator('.proofread-panel')).toHaveCount(0);
  await expect(page.locator('.session-article-title')).toBeVisible();
  await expectFrozenReviewBadges(page,'09');
  const sentence=page.locator('.sentence').filter({has:page.locator('.sentence-review-badge')}).first();
  await sentence.scrollIntoViewIfNeeded();
  await sentence.locator('.sentence-citation-btn').dispatchEvent('click');
  await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toContain('版權屬原作者，此處僅自學參考用，禁止轉載。');
  const clip=await page.evaluate(()=>navigator.clipboard.readText());
  expect(clip).toContain('?t=');
  if(state==='candidate')expect(clip).toContain('待閱校版，文字未定稿');
  else expect(clip).not.toContain('文字未定稿');
 });
}
