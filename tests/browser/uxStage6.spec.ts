import {test,expect} from '@playwright/test';
import fs from 'node:fs';
import {installReaderCourseFixture,installReaderSessionFixture,expectReaderTierState,expectFrozenReviewBadges,READER_COURSE_QUERY} from './fixtures/readerCourseFixture';
const evidence=process.env.STAGE6_EVIDENCE;
const entry='?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-07';
// Only this course's course.json is intercepted; every other course passes through untouched.
const targetCourseJson=(url:URL)=>url.pathname.endsWith('/course.json')&&decodeURI(url.pathname).includes('20261129-朝聖正行開示');
test('Stage 6 views, list trust, safe clipboard and mobile scroll containment',async({page},info)=>{
 if(info.project.name==='desktop')await page.setViewportSize({width:1280,height:800});
 await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(process.env.READER_BASE_URL || 'http://127.0.0.1:4173').origin});
 // 朝聖正行 26 講 badge 已發布後，tier 由 course.json 決定；本測試驗待閱校版態的旁註／清單／複製契約，
 // 故以 route 固定回待閱校版（不修改 repo 內容）；已發布態由下方 26 講 badge 契約測試覆蓋。
 await page.route(targetCourseJson,async route=>{
  const response=await route.fetch();const data=await response.json();
  if(data.courseId==='cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770')for(const s of data.sessions){s.transcriptStatus='candidate-review-required';s.status='candidate-review-required';}
  await route.fulfill({response,json:data});
 });
 // Isolated response fixture: real session body plus explicit review flag, no repo content mutation.
 // 段級 tier 凍結為候選態（course metadata 由 fixture 提供，只攔目標課程）。
 await installReaderCourseFixture(page,{state:'candidate'});
 await installReaderSessionFixture(page,{sessionId:'07',freeze:false,mutate:data=>{
  const sentences=data.sentences || data.paragraphs?.flatMap((p:any)=>p.sentences || []);
  if(sentences?.length){sentences[0].reviewNeeded=true;sentences[0].text+='[疑:長按秘密]';}
 }});
 await page.goto(entry);
 await expectReaderTierState(page,'candidate');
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
 const readerBox=await page.locator('#transcript-container').boundingBox();
 const sheetBox=await sheet.boundingBox();
 expect(readerBox).not.toBeNull();expect(sheetBox).not.toBeNull();
 const wheelPoint={x:readerBox!.x+10,y:readerBox!.y+20};
 expect(wheelPoint.x<sheetBox!.x || wheelPoint.y<sheetBox!.y || wheelPoint.x>sheetBox!.x+sheetBox!.width || wheelPoint.y>sheetBox!.y+sheetBox!.height).toBe(true);
 await page.mouse.move(wheelPoint.x,wheelPoint.y);await page.mouse.wheel(0,700);await page.waitForTimeout(250);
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
 await page.mouse.move(wheelPoint.x,wheelPoint.y);await page.mouse.wheel(0,400);
 await expect.poll(()=>page.evaluate(()=>window.scrollY+document.getElementById('transcript-container')!.scrollTop)).toBeGreaterThan(scrollBefore.window+scrollBefore.reader);
 await page.reload();await expect(page.locator('.sentence').first()).toBeVisible();await expect(page.locator('[data-note]')).toHaveCount(0);
 await expect(page.locator('.app-root')).toHaveClass(/hide-review-marks/);await expect(page.locator('body')).toHaveAttribute('data-theme','zen-dark');
 await trigger.click();await sheet.getByLabel('顯示待核標記',{exact:true}).check();await sheet.getByLabel('顯示過渡旁註（僅待閱校版）',{exact:true}).check();
 await page.keyboard.press('Escape');await expect(page.locator('[data-note]').first()).toBeVisible();
 expect(await marked.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe(originalBackground);
 // Backdrop dismissal and focus return.
 await trigger.click();await page.locator('.views-backdrop').click({position:{x:3,y:3}});await expect(trigger).toBeFocused();
 if(info.project.name==='mobile')await page.locator('#sidebar-toggle').click();
 const badges=page.locator('.session-list .trust-status-label');await expect(badges).toHaveCount(26);
 expect(await badges.first().evaluate(el=>{const reference=document.createElement('span');reference.style.color='var(--text-main)';el.append(reference);const expected=getComputedStyle(reference).color;reference.remove();return getComputedStyle(el).color===expected;})).toBe(true);
 for(const badge of await badges.all()) {await expect(badge).toContainText('△');await expect(badge).toContainText('待閱校版');expect(await badge.textContent()).not.toContain('%');}
 await expect(page.locator('.session-list progress,.session-list [role="progressbar"]')).toHaveCount(0);
 await shot('list-badges');
 if(info.project.name==='mobile')await page.locator('.sidebar-backdrop').click({position:{x:380,y:200}});
 // Exercise the real long-press handler and menu copy event on the note fixture.
 const touchSentence=page.locator('.sentence').first();
 await touchSentence.scrollIntoViewIfNeeded();
 await touchSentence.evaluate(el=>el.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,touches:[new Touch({identifier:1,target:el,clientX:195,clientY:400})]})));
 await expect(page.getByRole('button',{name:'複製文字'})).toBeVisible();
 await touchSentence.dispatchEvent('touchend');
 await page.evaluate(()=>navigator.clipboard.writeText(''));
 await page.getByRole('button',{name:'複製文字'}).click();
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toContain('版權屬原作者，此處僅自學參考用，禁止轉載。');
 const touchClip=await page.evaluate(()=>navigator.clipboard.readText());
 expect(touchClip).toContain('?t=');expect(touchClip).toContain('待閱校版，文字未定稿');
 expect(touchClip).not.toContain('長按秘密');expect(touchClip).not.toContain('[疑:');
 if(evidence)fs.writeFileSync(`${evidence}/${info.project.name}-touch-clipboard.txt`,touchClip);
 const sentence=page.locator('.sentence').filter({has:page.locator('[data-note]')}).first();
 await sentence.locator('.sentence-citation-btn').click({force:true});
 const clip=await page.evaluate(()=>navigator.clipboard.readText());
 expect(clip).toContain('版權屬原作者，此處僅自學參考用，禁止轉載。');expect(clip).toContain('?t=');expect(clip).toContain('待閱校版，文字未定稿');expect(clip).not.toMatch(/\[(?:疑|存疑|待定|旁註|註)[：:]|data-note/);
 if(evidence)fs.writeFileSync(`${evidence}/${info.project.name}-clipboard.txt`,clip);
 // Screenshot evidence viewer shows the actual native clipboard value, not a product feature.
 await page.evaluate(text=>{const pre=document.createElement('pre');pre.id='clipboard-evidence';pre.textContent='Native clipboard evidence\n'+text;Object.assign(pre.style,{position:'fixed',inset:'20px',zIndex:'20000',background:'#fff',color:'#111',whiteSpace:'pre-wrap',overflow:'auto',padding:'20px'});document.body.append(pre);},clip);
 await shot('clipboard');await page.locator('#clipboard-evidence').evaluate(el=>el.remove());
});
// 雙態斷言（S2）：已發布態 — 清單 26 講全部翻成「已發布」、過渡旁註與切換鈕消失，
// 但句級待核徽章仍在，複製契約也不再標「待閱校版，文字未定稿」。
test('Stage 6 published tier: list badges flip to 已發布, notes off, sentence review badges stay',async({page},info)=>{
 if(info.project.name==='desktop')await page.setViewportSize({width:1280,height:800});
 await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(process.env.READER_BASE_URL || 'http://127.0.0.1:4173').origin});
 await installReaderCourseFixture(page,{state:'published'});
 await installReaderSessionFixture(page,{sessionId:'09'});
 await page.goto(`${READER_COURSE_QUERY}#session-09`);
 await expect(page.locator('.session-article-title')).toBeVisible();
 await expectReaderTierState(page,'published');
 await expect(page.locator('[data-note]')).toHaveCount(0);
 await expect(page.locator('.transition-note-toggle')).toHaveCount(0);
 await expectFrozenReviewBadges(page,'09');
 if(info.project.name==='mobile')await page.locator('#sidebar-toggle').click();
 const badges=page.locator('.session-list .trust-status-label');
 await expect(badges).toHaveCount(26);
 for(const badge of await badges.all()){
  await expect(badge).toContainText('已發布');
  expect(await badge.textContent()).not.toContain('待閱校版');
 }
 if(info.project.name==='mobile')await page.locator('.sidebar-backdrop').click({position:{x:380,y:200}});
 const sentence=page.locator('.sentence').filter({has:page.locator('.sentence-review-badge')}).first();
 await sentence.scrollIntoViewIfNeeded();
 await sentence.locator('.sentence-citation-btn').click({force:true});
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toContain('版權屬原作者，此處僅自學參考用，禁止轉載。');
 const clip=await page.evaluate(()=>navigator.clipboard.readText());
 expect(clip).toContain('?t=');
 expect(clip).not.toContain('待閱校版，文字未定稿');
});
// #836 badge 回歸：朝聖正行 26 講已發布態下 badge、無過渡旁註、句級待核標記仍存在。
test('Stage 6: 朝聖正行 01／13／26 已發布 badge 與句級待核標記契約（#836 回歸）',async({page})=>{
 const course='cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770';
 // 每講各自標題：hash 切換不重載整頁，必須等目標講次真的載入並渲染後才驗，避免對前一講殘留 DOM 假綠。
 const expected:[string,string][]=[['01','五比丘迎佛塔'],['13','重閣講堂'],['26','八大聖地朝聖結行']];
 for(const [sid,title] of expected){
  const loaded=page.waitForResponse(r=>r.url().includes(`/sessions/session_${sid}.json`)&&r.status()===200);
  await page.goto(`?course=${course}#session-${sid}`);
  await loaded;
  const heading=page.locator('.session-article-title').first();
  await expect(heading).toBeVisible();
  await expect(heading).toContainText(title);
  const badge=page.locator('.session-article-meta .trust-status-label').first();
  await expect(badge).toContainText('●');
  await expect(badge).toContainText('已發布');
  await expect(badge).toContainText('文字狀態：已發布');
  await expect(page.locator('.transition-note-toggle')).toHaveCount(0);
  await expect(page.locator('[data-note]')).toHaveCount(0);
  await expect(page.locator('.sentence.has-review-needed').first()).toBeVisible();
 }
});
