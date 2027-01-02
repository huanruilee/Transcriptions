import {test,expect} from '@playwright/test';
import fs from 'node:fs/promises';
const entry='?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-07';
test('Stage 7 local bookmark, seek, native JSON restore and fragment Markdown',async({page},info)=>{
 await page.setViewportSize(info.project.name==='desktop'?{width:1280,height:800}:{width:390,height:844});
 // Locally generated silent WAV exercises the native media element without remote audio.
 const wav=Buffer.alloc(44+8000*80);wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(8000,28);wav.writeUInt16LE(1,32);wav.writeUInt16LE(8,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);wav.fill(128,44);
 await page.route('**/stage7-audio.wav',route=>{const range=route.request().headers().range?.match(/bytes=(\d+)-(\d*)/);const start=range?Number(range[1]):0,end=range&&range[2]?Math.min(Number(range[2]),wav.length-1):wav.length-1;return route.fulfill({status:range?206:200,contentType:'audio/wav',headers:{'accept-ranges':'bytes',...(range?{'content-range':`bytes ${start}-${end}/${wav.length}`}:{})},body:wav.subarray(start,end+1)});});
 await page.route('**/sessions/session_07.json',async route=>{
  const response=await route.fetch(),data=await response.json();
  const sentences=data.sentences||data.paragraphs?.flatMap((p:any)=>p.sentences||[]);
  data.audioUrl=new URL('stage7-audio.wav',new URL(process.env.READER_BASE_URL||'http://127.0.0.1:4173/Transcriptions/')).href;sentences[0].text+='[旁註:書籤秘密]';await route.fulfill({response,json:data});
 });
 const requests:string[]=[];page.on('request',request=>requests.push(request.url()));
 const openPrep=async()=>{const prep=page.locator('details.reader-prep');await prep.waitFor({state:'attached'});if(!(await prep.evaluate((el:HTMLDetailsElement)=>el.open))){await prep.locator('summary').first().click();await expect.poll(()=>prep.evaluate((el:HTMLDetailsElement)=>el.open)).toBe(true);}};
 await page.goto(entry);await openPrep();const save=page.locator('.bookmark-save').first();await expect(save).toBeVisible();await save.click();
 const panel=page.getByRole('region',{name:'個人書籤'});await panel.getByRole('button',{name:'個人書籤（1）'}).click();
 await expect(panel.locator('li')).toHaveCount(1);await expect(panel).not.toContainText('書籤秘密');
 const folder=process.env.STAGE7_EVIDENCE||info.outputDir;
 const capture=async(name:string)=>page.screenshot({path:`${folder}/stage7-${info.project.name}-${name}.png`});
 await panel.scrollIntoViewIfNeeded();await capture('saved');
 const nativeDownload=async(name:string)=>{const pending=page.waitForEvent('download');await panel.getByRole('button',{name,exact:true}).click();const download=await pending;const path=`${folder}/${info.project.name}-${download.suggestedFilename()}`;await download.saveAs(path);return {text:await fs.readFile(path,'utf8'),path};};
 const backup=await nativeDownload('匯出 JSON 備份');const b=JSON.parse(backup.text).bookmarks[0];expect(b.quoteSnapshot).not.toContain('書籤秘密');
 expect(backup.text).toContain('版權屬原作者，此處僅自學參考用，禁止轉載。');expect(backup.text).toContain('?t=');
 await expect.poll(()=>page.locator('#audio-element').evaluate((el:HTMLAudioElement)=>el.readyState)).toBeGreaterThanOrEqual(1);
 await panel.getByRole('button',{name:/跳至/}).click();await expect(page).toHaveURL(new RegExp('t='+Math.floor(b.tStart)));
 await expect.poll(()=>page.locator('#audio-element').evaluate((el:HTMLAudioElement)=>el.paused)).toBe(false);
 expect(await page.locator('#audio-element').evaluate((el:HTMLAudioElement)=>el.currentTime)).toBeGreaterThanOrEqual(b.tStart);
 await page.locator('#audio-element').evaluate((el:HTMLAudioElement)=>el.pause());
 expect(await page.locator('#audio-element').evaluate((el:HTMLAudioElement)=>el.currentTime)).toBeLessThan(b.tStart+2);
 await panel.getByRole('checkbox').check();
 const markdown=await nativeDownload('匯出選定書籤至 Obsidian');expect(markdown.text).toContain(b.quoteSnapshot);expect(markdown.text).toContain('版權屬原作者，此處僅自學參考用，禁止轉載。');expect(markdown.text).toContain('?t=');expect(markdown.text).not.toMatch(/書籤秘密|旁註|%/);
 await panel.getByRole('button',{name:/刪除書籤/}).click();await expect(panel.locator('li')).toHaveCount(0);
 await panel.locator('input[type=file]').setInputFiles(backup.path);await expect(panel).toContainText('書籤已還原');await expect(panel.locator('li')).toHaveCount(1);
 const roundtrip=await nativeDownload('匯出 JSON 備份');expect(JSON.parse(roundtrip.text).bookmarks).toEqual(JSON.parse(backup.text).bookmarks);
 await panel.locator('input[type=file]').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{')});await expect(panel).toContainText('格式無效');await expect(panel.locator('li')).toHaveCount(1);
 await page.reload();await openPrep();await panel.getByRole('button',{name:'個人書籤（1）'}).click();await expect(panel.locator('li')).toHaveCount(1);await capture('restored');
 // Version drift fixture changes only browser responses, never course files.
 await page.unroute('**/sessions/session_07.json');
 await page.route('**/sessions/session_07.json',async route=>{const response=await route.fetch(),data=await response.json();const sentences=data.sentences||data.paragraphs?.flatMap((p:any)=>p.sentences||[]);data.audioUrl=new URL('stage7-audio.wav',process.env.READER_BASE_URL||'http://127.0.0.1:4173/Transcriptions/').href;sentences[0].text='修訂後正文。';await route.fulfill({response,json:data});});
 await page.reload();await openPrep();await panel.getByRole('button',{name:'個人書籤（1）'}).click();await expect(panel).toContainText('原文已修訂');await capture('drift');
 // Cross-session handoff waits for real loading and exposes a missing-ID fallback.
 await page.route('**/sessions/session_08.json',async route=>{const response=await route.fetch(),data=await response.json();data.audioUrl=new URL('stage7-audio.wav',process.env.READER_BASE_URL||'http://127.0.0.1:4173/Transcriptions/').href;await route.fulfill({response,json:data});});
 const foreign={...b,id:'12345678-1234-4234-8234-123456789abc',sessionId:'08',sentenceId:'sent-removed',tStart:61,tEnd:64};
 await panel.locator('input[type=file]').setInputFiles({name:'cross-session.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schemaVersion:1,bookmarks:[foreign]}))});
 await panel.getByRole('button',{name:'跳至 61 秒並播放',exact:true}).click();
 await expect(page).toHaveURL(/#session-08/);await openPrep();await expect(panel).toContainText('時間錨點');await expect(page).not.toHaveURL(/bookmarkId/);
 await expect.poll(()=>page.locator('#audio-element').evaluate((el:HTMLAudioElement)=>el.paused)).toBe(false);
 expect(await page.locator('#audio-element').evaluate((el:HTMLAudioElement)=>el.currentTime)).toBeGreaterThanOrEqual(61);
 await page.locator('#audio-element').evaluate((el:HTMLAudioElement)=>el.pause());await panel.scrollIntoViewIfNeeded();await capture('cross-session');
 const origin=new URL(process.env.READER_BASE_URL||'http://127.0.0.1:4173/Transcriptions/').origin;
 // The existing page font loader may request Google fonts; bookmarks add no network path.
 expect(requests.filter(url=>url.startsWith('http')&&new URL(url).origin!==origin&&!/^https:\/\/(fonts.googleapis.com|fonts.gstatic.com)\//.test(url))).toEqual([]);
 await fs.writeFile(`${folder}/${info.project.name}-bookmark-requests.json`,JSON.stringify(requests,null,2));
});
