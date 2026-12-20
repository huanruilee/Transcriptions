import {test,expect} from '@playwright/test';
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
