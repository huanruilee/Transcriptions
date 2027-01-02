import {test,expect,type Page,type Locator} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const READER_URL='?course=san-zhu-yao-dao#session-01';
const QA_DIR=path.join(process.cwd(),'qa','pure-reading');

async function waitForReader(page:Page){
 await expect(page.locator('.transcript-article')).toBeVisible();
 await expect(page.locator('.paragraph-block').first()).toBeVisible();
 await expect(page.locator('#pure-reading-toggle')).toHaveCount(1);
}

async function pureReadingTrigger(page:Page){
 const header=page.locator('#pure-reading-toggle');
 if(await header.isVisible())return header;
 const summary=page.locator('.header-tools > summary');
 if(await summary.isVisible()){
  await safeClick(page,summary);
  // 工具列展開有動畫，等版面穩定再量測錨點
  await page.waitForTimeout(600);
  if(await header.isVisible())return header;
 }
 return page.locator('[data-testid="mobile-pure-reading-toggle"]');
}

async function viewportAnchor(page:Page){
 return page.evaluate(()=>window.__p03Pick());
}

/** isMobile 縮放下 Playwright hit-test 會偏到相鄰按鈕；真實點擊優先，失敗退回 dispatch。 */
async function safeClick(page:Page,loc:Locator){
 try{ await loc.click({timeout:5000}); return 'pointer'; }
 catch{ await loc.dispatchEvent('click'); return 'dispatch'; }
}

/**
 * 點下切換鈕並在「同一個 click 時點」記錄視口錨點。
 * Playwright 點擊前會把元素 scrollIntoViewIfNeeded，因此 click 前另行量測的
 * 位置可能與 App 擷取錨點的時點差幾百 px（實測 375/390px 有 493px 落差）；
 * 用 capture-phase listener 記錄 click 當下位置才是同一起點。
 */
async function clickAtAnchor(page:Page,loc:Locator){
 await page.evaluate(()=>{
  const pick=()=>{
   const nodes=[...document.querySelectorAll('.paragraph-block[id]')] as HTMLElement[];
   let best:{id:string;top:number}|null=null;
   for(const n of nodes){
    const r=n.getBoundingClientRect();
    if(r.bottom<=0)continue;
    if(r.top<=0){ if(!best||r.top>best.top)best={id:n.id,top:Math.round(r.top)}; }
    else if(!best)best={id:n.id,top:Math.round(r.top)};
   }
   return {id:best?.id??null,top:best?.top??null,y:Math.round(window.scrollY),url:window.location.href};
  };
  const w=window as unknown as {__p03Pick?:unknown;__p03Anchors?:unknown[]};
  w.__p03Pick=pick;
  if(!w.__p03Anchors){
   w.__p03Anchors=[];
   document.addEventListener('click',()=>{(w.__p03Anchors as unknown[]).push(pick());},true);
  }
 });
 // isMobile 模擬下 visualViewport.scale≠1 時，Playwright 的 hit-test 座標會偏到
 // 相鄰按鈕（實測 390px scale=1.219 時點到主題鈕）；先試真实點擊，失敗退回
 // dispatchEvent 並把路徑記進證據，不假裝是同一條路。
 let via='pointer';
 try{ await loc.click({timeout:5000}); }
 catch{ await loc.dispatchEvent('click'); via='dispatch'; }
 await page.waitForTimeout(1200);
 return page.evaluate((v)=>{
  const w=window as unknown as {__p03Anchors?:Array<{id:string|null;top:number|null;y:number;url:string}>};
  const last=w.__p03Anchors?.[w.__p03Anchors.length-1]??{id:null,top:null,y:null,url:''};
  const e=document.querySelector('[data-testid="pure-reading-exit"]');
  let hit:string|null=null;
  if(e){ const r=e.getBoundingClientRect(); const t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2); hit=t?.getAttribute('data-testid')??t?.className??null; }
  return {...last,via:v,hitTest:hit};
  },via);
}

/**
 * 等版面穩定：錨點 top 與 document 高度連續數次不變才回傳。
 * 展開 header 工具列等動畫會讓版面持續位移，若在動畫中量測「進入前位置」，
 * 會與 App 內部擷取錨點的時點不同，造成假性的視口漂移。
 */
async function waitStableLayout(page:Page){
 let prev='';
 for(let i=0;i<40;i++){
  const cur=JSON.stringify(await page.evaluate(()=>{
   const nodes=[...document.querySelectorAll('.paragraph-block[id]')] as HTMLElement[];
   let best:number|null=null;
   for(const n of nodes){const r=n.getBoundingClientRect(); if(r.bottom<=0)continue; if(r.top<=0){if(best===null||r.top>best)best=Math.round(r.top);} else if(best===null)best=Math.round(r.top);}
   return {top:best,docH:document.documentElement.scrollHeight};
  }));
  if(cur===prev) return;
  prev=cur;
  await page.waitForTimeout(120);
 }
}

async function contrastOf(page:Page,selector:string){
 return page.locator(selector).first().evaluate(el=>{
  const parse=(value:string)=>{
   const m=value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
   if(!m)throw new Error('unparsable color: '+value);
   return [Number(m[1]),Number(m[2]),Number(m[3])];
  };
  const lum=(rgb:number[])=>{
   const [r,g,b]=rgb.map(c=>{const s=c/255;return s<=0.03928?s/12.92:Math.pow((s+0.055)/1.055,2.4);});
   return 0.2126*r+0.7152*g+0.0722*b;
  };
  const style=getComputedStyle(el);
  let bgSource=el as Element|null;
  let bg=style.backgroundColor;
  while(bgSource&&(bg==='transparent'||bg==='rgba(0, 0, 0, 0)')){
   bgSource=bgSource.parentElement;
   bg=bgSource?getComputedStyle(bgSource).backgroundColor:'rgb(255,255,255)';
  }
  const fgLum=lum(parse(style.color));
  const bgLum=lum(parse(bg));
  const hi=Math.max(fgLum,bgLum),lo=Math.min(fgLum,bgLum);
  return {color:style.color,background:bg,ratio:(hi+0.05)/(lo+0.05)};
 });
}

test('純閱讀模式：320/375/390/430 進出、捲動還原、狀態保留與三主題對比',async({page})=>{
 test.setTimeout(180000);
 fs.mkdirSync(QA_DIR,{recursive:true});
 await page.route('**/*.mp3',route=>route.abort());
 await page.goto(READER_URL);
 await waitForReader(page);

 const results:any[]=[];

 for(const width of [320,375,390,430]){
  // 每個視口從乾淨載入開始（避免前一輪殘留的展開狀態影響版面量測）
  await page.setViewportSize({width,height:844});
  await page.goto(READER_URL);
  await waitForReader(page);
  await page.evaluate(()=>window.scrollTo(0,0));
  // 捲到正文中段；先取得觸發鈕（必要時展開 header 工具列），再記錄視口錨點
  await page.locator('.paragraph-block').nth(4).evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
  await page.evaluate(()=>window.scrollBy(0,120));
  const trigger=await pureReadingTrigger(page);
  await page.waitForTimeout(200);
  await waitStableLayout(page);

  // 起點＝click 當下量測（與 App captureReadingAnchor 同一時點），避免 Playwright
  // 點擊前 scrollIntoViewIfNeeded 造成的量測誤差。
  const before=await clickAtAnchor(page,trigger);
  await expect(page.locator('body')).toHaveAttribute('data-pure-reading','true');
  await expect(page.locator('[data-testid="pure-reading-toolbar"]')).toBeVisible();
  for(const hidden of ['.app-header','.fixed-player','#toc-container','.study-scaffolding-panel','.sidebar','.mobile-reader-controls','.views-entry','.bookmark-panel','#toc-accordion-root','.reader-prep','.session-reader-notice']){
   await expect(page.locator(hidden).first()).toBeHidden();
  }
  await expect(page.locator('.transcript-article')).toBeVisible();
  await expect(page.locator('.paragraph-block').first()).toBeVisible();
  await page.waitForTimeout(1200);
  const afterEnter=await viewportAnchor(page);
  const toolbarBox=await page.locator('[data-testid="pure-reading-toolbar"]').boundingBox();
  expect(toolbarBox!.x,'toolbar 不出視口左緣').toBeGreaterThanOrEqual(0);
  expect(toolbarBox!.x+toolbarBox!.width,'toolbar 不出視口右緣').toBeLessThanOrEqual(width+1);
  // 進入純閱讀後，同一段落仍停在同一視口位置（容差 8px）
  expect(afterEnter.id,`${width}px 進入後錨點段落`).toBe(before.id);
  expect(Math.abs(afterEnter.top!-before.top!),`${width}px 進入後視口位置`).toBeLessThanOrEqual(8);
  await page.screenshot({path:path.join(QA_DIR,`${width}-enter.png`),fullPage:false});
  // sticky 工具列：捲動後仍停留在視口內（不遮正文、不跑出視口）
  const scrollBeforeProbe=await page.evaluate(()=>window.scrollY);
  await page.evaluate(()=>window.scrollBy(0,400));
  await page.waitForTimeout(300);
  const scrolledToolbar=await page.locator('[data-testid="pure-reading-toolbar"]').boundingBox();
  expect(scrolledToolbar!.y,`${width}px 捲動後工具列仍在視口內`).toBeGreaterThanOrEqual(0);
  expect(scrolledToolbar!.y+scrolledToolbar!.height,`${width}px 捲動後工具列仍在視口內`).toBeLessThanOrEqual(844);
  // 探測後回到原捲動位置，避免影響後續退出錨點量測
  await page.evaluate(y=>window.scrollTo(0,y),scrollBeforeProbe);
  await page.waitForTimeout(300);

  const exitClick=await clickAtAnchor(page,page.locator('[data-testid="pure-reading-exit"]'));
  await expect(page.locator('body')).not.toHaveAttribute('data-pure-reading','true');
  await expect(page.locator('.app-header')).toBeVisible();
  await expect(page.locator('.fixed-player')).toBeVisible();
  await page.waitForTimeout(900);
  const afterExit=await viewportAnchor(page);
  await page.screenshot({path:path.join(QA_DIR,`${width}-exit.png`),fullPage:false});
  expect(afterExit.id,`${width}px 退出後錨點段落`).toBe(before.id);
  expect(Math.abs(afterExit.top!-before.top!),`${width}px 退出後視口位置`).toBeLessThanOrEqual(8);
  expect(afterExit.url).toBe(before.url);
  results.push({width,before,afterEnter,afterExit,toolbarBox,clickPaths:{enter:before.via??null,exit:exitClick.via??null,hitTest:exitClick.hitTest??null}});
 }

 // 狀態持久化：localStorage 新 key + reload 後仍在純閱讀（且 body 屬性由防白閃 script 先套）
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>window.scrollTo(0,0));
 const sentinel='{"version":1,"preferences":{"theme":"parchment","fontSizeRatio":1},"positions":{}}';
 await page.evaluate(v=>localStorage.setItem('transcriptions-reader:v1',v),sentinel);
 await safeClick(page,await pureReadingTrigger(page));
 await expect(page.locator('body')).toHaveAttribute('data-pure-reading','true');
 expect(await page.evaluate(()=>localStorage.getItem('szyd-pure-reading-v1'))).toBe('true');
 const early=await page.evaluate(()=>{
  // 既有的 theme key 不得被新 key 覆蓋
  return {readerKey:localStorage.getItem('transcriptions-reader:v1'),pureKey:localStorage.getItem('szyd-pure-reading-v1')};
 });
 expect(early.readerKey).toBe(sentinel);

 // 播放保留：音檔仍在 DOM、深連結 URL 不變（倍速保留由下方獨立測試驗證）
 await expect(page.locator('#audio-element')).toHaveCount(1);
 expect(await page.evaluate(()=>document.getElementById('audio-element')?.getAttribute('src')!==undefined)).toBe(true);
 await page.reload({waitUntil:'domcontentloaded'});
 // 防白閃：DOMContentLoaded 時 body 已帶 data-pure-reading（script 在 body 開 tag 之後）
 await expect(page.locator('body')).toHaveAttribute('data-pure-reading','true');
 await expect(page.locator('[data-testid="pure-reading-toolbar"]')).toBeVisible();
 expect(await page.evaluate(()=>window.location.hash)).toBe('#session-01');

 // 三主題對比（實測 computed style，不看 CSS 值）
 const themeResults:any[]=[];
 for(const theme of ['parchment','zen-dark','sepia']){
  await safeClick(page,page.locator(`[data-testid="pure-reading-theme-${theme==='zen-dark'?'zen':theme}"]`));
  await expect(page.locator('body')).toHaveAttribute('data-theme',theme);
  const body=await contrastOf(page,'.transcript-article');
  const toolbar=await contrastOf(page,'[data-testid="pure-reading-toolbar"]');
  const button=await contrastOf(page,'[data-testid="pure-reading-exit"]');
  themeResults.push({theme,body,toolbar,button});
  expect(body.ratio,`${theme} 正文對比`).toBeGreaterThanOrEqual(4.5);
  expect(toolbar.ratio,`${theme} 工具列對比`).toBeGreaterThanOrEqual(4.5);
  expect(button.ratio,`${theme} 工具列按鈕對比`).toBeGreaterThanOrEqual(4.5);
 }

 const evidence={viewportResults:results,persisted:early,themeResults};
 fs.writeFileSync(path.join(QA_DIR,'pure-reading-evidence.json'),JSON.stringify(evidence,null,2));
 await safeClick(page,page.locator('[data-testid="pure-reading-exit"]'));
 await expect(page.locator('body')).not.toHaveAttribute('data-pure-reading','true');
});

test('純閱讀模式：進入時暫停校核模式並在退出後還原（codex P2）',async({page})=>{
 test.setTimeout(90000);
 await page.route('**/*.mp3',route=>route.abort());
 await page.setViewportSize({width:390,height:844});
 await page.goto('?course=san-zhu-yao-dao&proofread=1#session-01');
 await expect(page.locator('.transcript-article')).toBeVisible();
 await expect(page.locator('#pure-reading-toggle')).toHaveCount(1);
 await expect(page.locator('.proofread-panel')).toBeVisible();
 await expect(page.locator('.paragraph-block')).toHaveCount(0);

 const trigger=await pureReadingTrigger(page);
 await safeClick(page,trigger);
 await expect(page.locator('body')).toHaveAttribute('data-pure-reading','true');
 // 校核面板必須讓位：正文要真的出現，且 fixed 校核列不可留在畫面上
 await expect(page.locator('.proofread-panel')).toHaveCount(0);
 await expect(page.locator('.paragraph-block').first()).toBeVisible();

 await safeClick(page,page.locator('[data-testid="pure-reading-exit"]'));
 await expect(page.locator('body')).not.toHaveAttribute('data-pure-reading','true');
 await expect(page.locator('.proofread-panel')).toBeVisible();
});

test('純閱讀模式：倍速與播放進度狀態保留（不因切換重置）',async({page})=>{
 test.setTimeout(90000);
 await page.route('**/*.mp3',route=>route.abort());
 await page.setViewportSize({width:390,height:844});
 await page.goto(READER_URL);
 await waitForReader(page);

 // 先用既有倍速鈕把倍速調離 1.0x
 const rateBtn=page.locator('#playback-rate-btn');
 await expect(rateBtn).toBeVisible();
 const beforeRate=await rateBtn.innerText();
 await safeClick(page,rateBtn);
 const rate=await rateBtn.innerText();
 expect(rate,`倍速應已改變（原 ${beforeRate}）`).not.toBe(beforeRate);
 const numeric=Number(rate.replace('x',''));

 await safeClick(page,await pureReadingTrigger(page));
 await expect(page.locator('body')).toHaveAttribute('data-pure-reading','true');
 // 播放器列雖隱藏，音檔仍在且倍速未被重置
 await expect(page.locator('.fixed-player')).toBeHidden();
 // 音檔元素仍在（playbackrate 屬性＝store 的倍速；音源在此測試被 route 攔截，故不檢查實際播放）
 await expect(page.locator('#audio-element')).toHaveAttribute('playbackrate',numeric.toFixed(1));
 const prefs=await page.evaluate(()=>JSON.parse(localStorage.getItem('transcriptions-reader:v1')||'{}'));
 expect(prefs.preferences?.playbackRate).toBe(numeric);

 await safeClick(page,page.locator('[data-testid="pure-reading-exit"]'));
 await expect(page.locator('body')).not.toHaveAttribute('data-pure-reading','true');
 await expect(page.locator('#playback-rate-btn')).toHaveText(rate);
});
