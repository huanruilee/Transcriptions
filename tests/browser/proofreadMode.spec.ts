import {test,expect,type Locator} from '@playwright/test';
// Native dblclick selects a word. Editing now requires an empty selection;
// exercise that branch explicitly while the selection test below covers native dragging/dblclick.
async function collapsedDoubleClick(sentence:Locator){
 await sentence.evaluate(el=>{window.getSelection()?.removeAllRanges();el.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));});
}

test('proofread real session: local persistence, export, deep link and mobile controls',async({page})=>{
 // Native transport is stubbed below; remote metadata must not restore t=557
 // between the controlled playback click and the relative seek assertion.
 await page.route('**/*.mp3',route=>route.abort());
 await page.goto('?course=20261129-chaosheng-zhengxing&t=557&segId=seg-0033&proofread=1#session-09');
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
 const data=JSON.parse(await panel.getByTestId('proofread-export').inputValue());
 expect(data.corrections).toHaveLength(1);
 expect(data.corrections[0]).toMatchObject({course:'20261129-chaosheng-zhengxing',session:'09',segId:'seg-0033',originalText:original,correctedText:original+'（校核測試）',action:'edit'});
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
 await page.goto('?course=20261129-chaosheng-zhengxing&segId=seg-0033&proofread=1#session-09');
 const row=page.locator('#seg-0033');
 const sentence=row.locator('.proofread-corrected');
 const original=await sentence.textContent();
 const raw=await row.locator('.proofread-raw').textContent();
 const key='reader-proofread:v1:["20261129-chaosheng-zhengxing","09","seg-0033"]';
 await collapsedDoubleClick(sentence);
 const inline=row.getByTestId('proofread-inline');
 await expect(inline).toBeFocused();
 await expect(inline).toHaveValue(original!);
 await inline.fill('這次改字取消');
 await inline.press('Escape');
 await expect(inline).toHaveCount(0);
 await expect(sentence).toHaveText(original!);
 expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBeNull();
 await collapsedDoubleClick(sentence);
 await inline.fill(original+'（雙擊校定）');
 await inline.press('Enter');
 await expect(inline).toHaveCount(0);
 await expect(row).toContainText('已校（本機）');
 await expect(page.locator('.proofread-panel [role="status"]')).toContainText('已校 1');
 const saved=await page.evaluate(key=>localStorage.getItem(key),key);
 expect(JSON.parse(saved!)).toMatchObject({originalText:original,correctedText:original+'（雙擊校定）',action:'edit'});
 await collapsedDoubleClick(sentence);
 await inline.fill('已有校定後取消');
 await inline.press('Escape');
 expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe(saved);
 await page.reload();
 await expect(sentence).toHaveText(original+'（雙擊校定）');
 await expect(row.locator('.proofread-raw')).toHaveText(raw!);
 await collapsedDoubleClick(sentence);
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
 expect(data.corrections[0]).toMatchObject({course:'20261129-chaosheng-zhengxing',session:'09',segId:'seg-0033',originalText:original,correctedText:original+'（離焦校定）',action:'edit'});
 await page.getByRole('button',{name:'結束校核模式'}).click();
 await expect(page.locator('.proofread-panel')).toHaveCount(0);
 await expect(page.locator('#seg-0033')).toContainText(original!);
 await page.locator('#seg-0033').dblclick();
 await expect(page.getByTestId('proofread-inline')).toHaveCount(0);
 expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!).correctedText,key)).toBe(original+'（離焦校定）');
});

test('session 12 keeps a single draft through IME, playback and awaiting, with sticky exports',async({page})=>{
 await page.route('**/*.mp3',route=>route.abort());
 await page.goto('?course=20261129-chaosheng-zhengxing&proofread=1#session-12');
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
 await expect(row.getByRole('alert')).toBeVisible();
 await row.locator('[data-action=cancel]').click();
 await expect(text).toBeFocused();
 await expect(text).not.toHaveText('組字完成');
 await row.locator('[data-action=edit]').click();
 await input.fill('手機校定');
 if(await page.evaluate(()=>navigator.maxTouchPoints>0))await row.locator('[data-action=save]').tap();
 else await row.locator('[data-action=save]').press('Space');
 await expect(text).toBeFocused();
 await expect(text).toHaveText('手機校定');
 await toolbar.getByTestId('proofread-json').click();
 await expect(panel.getByTestId('proofread-export')).toBeFocused();
 await expect(panel.getByTestId('proofread-export')).toBeInViewport();
});

test('selection, timecodes, keyboard editing, offline queue, draft recovery and reviewed import',async({page,context})=>{
 await page.route(/^https:\/\//,route=>route.abort());
 await page.goto('?course=20261129-chaosheng-zhengxing&segId=seg-0033&proofread=1#session-09');
 const panel=page.locator('.proofread-panel');const row=page.locator('#seg-0033');const text=row.locator('.proofread-corrected');
 await expect(text).toBeVisible();const original=await text.textContent();
 await text.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);const selection=getSelection()!;selection.removeAllRanges();selection.addRange(range);el.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));});
 await expect(row.getByTestId('proofread-inline')).toHaveCount(0);
 expect(await text.evaluate(el=>getComputedStyle(el).userSelect)).toBe('text');
 await page.evaluate(()=>getSelection()?.removeAllRanges());
 await expect.poll(()=>page.evaluate(()=>(window as any).__TEST_API__.getState().activeSentenceId)).toBe('seg-0033');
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
 await row.locator('[data-action=next]').press('Enter');
 expect(await page.evaluate(()=>document.activeElement?.className)).toContain('proofread-corrected');
 await page.reload();await expect(text).toHaveText(original+'（未存草稿）');
 const data={version:1,corrections:[{course:'20261129-chaosheng-zhengxing',session:'09',segId:'seg-0033',originalText:original,correctedText:'匯入校訂版',action:'edit',time:new Date().toISOString()}]};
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
 await page.goto('?course=20261129-chaosheng-zhengxing#session-09');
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
 await page.goto('?course=20261129-chaosheng-zhengxing&segId=seg-0033&proofread=1#session-09');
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
 await expect(page.locator('#course-select')).toHaveValue('20261129-chaosheng-zhengxing');
 await expect(row.getByTestId('proofread-inline')).toHaveValue('跨講保留的草稿');
 page.once('dialog',dialog=>dialog.accept());
 await page.locator('#course-select').selectOption('san-zhu-yao-dao',{force:true});
 await expect(page.locator('.session-article-title')).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>(window as any).__TEST_API__.getState().sessionId)).toBe('01');
 await page.locator('#course-select').selectOption('20261129-chaosheng-zhengxing',{force:true});
 await expect.poll(()=>page.evaluate(()=>(window as any).__TEST_API__.getState().sessionId)).toBe('01');
 await page.evaluate(()=>(window as any).__TEST_API__.loadSession('09'));
 await expect(row.getByTestId('proofread-inline')).toHaveValue('跨講保留的草稿');
});
