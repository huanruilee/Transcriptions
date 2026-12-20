import {test,expect} from '@playwright/test';
test('proofread real session: local persistence, export, deep link and mobile controls',async({page})=>{
 await page.goto('?course=20261129-chaosheng-zhengxing&t=557&segId=seg-0033&proofread=1#session-09');
 const panel=page.locator('.proofread-panel');
 await expect(panel).toBeVisible();
 await expect(page.locator('#seg-0033')).toHaveClass(/proofread-linked/);
 await expect(page.locator('#seg-0033 .proofread-raw')).toContainText('然後禮拜的時候');
 const original=await page.locator('#seg-0033 textarea').inputValue();
 const raw=await page.locator('#seg-0033 .proofread-raw').textContent();
 await page.locator('#seg-0033 textarea').fill(original+'（校核測試）');
 await page.locator('#seg-0033 [data-action="edit"]').click();
 await page.reload();
 await expect(page.locator('#seg-0033 textarea')).toHaveValue(original+'（校核測試）');
 await expect(page.locator('#seg-0033 .proofread-raw')).toHaveText(raw!);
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
 expect(await page.evaluate(()=>(window as any).__proofreadMedia.time)).toBe(565.51);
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
