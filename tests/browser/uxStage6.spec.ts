import {test,expect} from '@playwright/test';
import fs from 'node:fs';
const evidence=process.env.STAGE6_EVIDENCE;
const entry='?course=20261129-chaosheng-zhengxing#session-07';
test('Stage 6 views, list trust, safe clipboard and mobile scroll containment',async({page},info)=>{
 if(info.project.name==='desktop')await page.setViewportSize({width:1280,height:800});
 await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(process.env.READER_BASE_URL || 'http://127.0.0.1:4173').origin});
 // Isolated response fixture: real session body plus explicit review flag, no repo content mutation.
 await page.route('**/sessions/session_07.json',async route=>{
  const response=await route.fetch();const data=await response.json();
  const sentences=data.sentences || data.paragraphs?.flatMap((p:any)=>p.sentences || []);
  if(sentences?.length)sentences[0].reviewNeeded=true;
  await route.fulfill({response,json:data});
 });
 await page.goto(entry);
 await expect(page.locator('[data-note]').first()).toBeVisible();
 const marked=page.locator('.sentence.has-review-needed').first();await expect(marked).toBeVisible();
 const originalBackground=await marked.evaluate(el=>getComputedStyle(el).backgroundColor);
 const trigger=page.getByRole('button',{name:'顯示設定',exact:true});await trigger.click();
 const sheet=page.getByRole('dialog',{name:'顯示設定'});await expect(sheet).toBeVisible();
 await sheet.getByLabel('顯示待核標記',{exact:true}).uncheck();
 await expect(page.locator('.app-root')).toHaveClass(/hide-review-marks/);
 expect(await marked.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
 await sheet.getByLabel('顯示過渡旁註（僅待閱校版）',{exact:true}).uncheck();await expect(page.locator('[data-note]')).toHaveCount(0);
 const oldFont=Number.parseFloat(await marked.evaluate(el=>getComputedStyle(el).fontSize));
 const oldScale=await page.locator('.app-root').evaluate(el=>getComputedStyle(el).getPropertyValue('--font-scale'));
 await sheet.getByRole('button',{name:'放大字級',exact:true}).click();
 expect(Number.parseFloat(await marked.evaluate(el=>getComputedStyle(el).fontSize))).toBeGreaterThan(oldFont);
 expect(Number(await page.locator('.app-root').evaluate(el=>getComputedStyle(el).getPropertyValue('--font-scale')))).toBeGreaterThan(Number(oldScale));
 await sheet.getByLabel('主題',{exact:true}).selectOption('zen-dark');await expect(page.locator('body')).toHaveAttribute('data-theme','zen-dark');
 await sheet.getByLabel('主題',{exact:true}).focus();
 await page.keyboard.press('Tab');await expect(sheet.getByRole('button',{name:'關閉顯示設定'})).toBeFocused();
 await page.keyboard.press('Shift+Tab');await expect(sheet.getByLabel('主題',{exact:true})).toBeFocused();
 const scrollBefore=await page.evaluate(()=>({window:window.scrollY,reader:document.getElementById('transcript-container')!.scrollTop}));
 await page.mouse.move(5,100);await page.mouse.wheel(0,700);await page.waitForTimeout(250);
 expect(await page.evaluate(()=>({window:window.scrollY,reader:document.getElementById('transcript-container')!.scrollTop}))).toEqual(scrollBefore);
 if(info.project.name==='mobile'){
  const rect=await sheet.boundingBox();expect(Math.round(rect!.y+rect!.height)).toBe(844);
  expect(await sheet.evaluate(el=>getComputedStyle(el).overscrollBehavior)).toBe('contain');
  // Real touch drag on backdrop must not move the background reader.
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:5,y:120}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:5,y:40}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  expect(await page.evaluate(()=>document.getElementById('transcript-container')!.scrollTop)).toBe(scrollBefore.reader);
 }
 const shot=async(name:string)=>page.screenshot({path:evidence?`${evidence}/${info.project.name}-${name}.png`:info.outputPath(`${name}.png`)});
 await shot('sheet');await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);await expect(trigger).toBeFocused();
 await page.reload();await expect(page.locator('.sentence').first()).toBeVisible();await expect(page.locator('[data-note]')).toHaveCount(0);
 await expect(page.locator('.app-root')).toHaveClass(/hide-review-marks/);await expect(page.locator('body')).toHaveAttribute('data-theme','zen-dark');
 await trigger.click();await sheet.getByLabel('顯示待核標記',{exact:true}).check();await sheet.getByLabel('顯示過渡旁註（僅待閱校版）',{exact:true}).check();
 await page.keyboard.press('Escape');await expect(page.locator('[data-note]').first()).toBeVisible();
 expect(await marked.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe(originalBackground);
 // Backdrop dismissal and focus return.
 await trigger.click();await page.locator('.views-backdrop').click({position:{x:3,y:3}});await expect(trigger).toBeFocused();
 if(info.project.name==='mobile')await page.locator('#sidebar-toggle').click();
 const badges=page.locator('.session-list .trust-status-label');await expect(badges).toHaveCount(25);
 expect(await badges.first().evaluate(el=>{const reference=document.createElement('span');reference.style.color='var(--text-main)';el.append(reference);const expected=getComputedStyle(reference).color;reference.remove();return getComputedStyle(el).color===expected;})).toBe(true);
 for(const badge of await badges.all()) {await expect(badge).toContainText('△');await expect(badge).toContainText('待閱校版');expect(await badge.textContent()).not.toContain('%');}
 await expect(page.locator('.session-list progress,.session-list [role="progressbar"]')).toHaveCount(0);
 await shot('list-badges');
 if(info.project.name==='mobile')await page.locator('.sidebar-backdrop').click({position:{x:380,y:200}});
 const sentence=page.locator('.sentence').filter({has:page.locator('[data-note]')}).first();
 await sentence.locator('.sentence-citation-btn').click({force:true});
 const clip=await page.evaluate(()=>navigator.clipboard.readText());
 expect(clip).toContain('版權屬原作者，此處僅自學參考用，禁止轉載。');expect(clip).toContain('?t=');expect(clip).toContain('待閱校版，文字未定稿');expect(clip).not.toMatch(/\[(?:疑|存疑|待定|旁註|註)[：:]|data-note/);
 if(evidence)fs.writeFileSync(`${evidence}/${info.project.name}-clipboard.txt`,clip);
 // Screenshot evidence viewer shows the actual native clipboard value, not a product feature.
 await page.evaluate(text=>{const pre=document.createElement('pre');pre.id='clipboard-evidence';pre.textContent='Native clipboard evidence\n'+text;Object.assign(pre.style,{position:'fixed',inset:'20px',zIndex:'20000',background:'#fff',color:'#111',whiteSpace:'pre-wrap',overflow:'auto',padding:'20px'});document.body.append(pre);},clip);
 await shot('clipboard');await page.locator('#clipboard-evidence').evaluate(el=>el.remove());
});
