import {test,expect} from '@playwright/test';
import fs from 'node:fs';
test('Stage 8b evidence-derived labels, filter, next QA, IME and unknown fallback',async({page,context},info)=>{
 await page.setViewportSize(info.project.name==='desktop'?{width:1280,height:800}:{width:390,height:844});
 const cdp=await context.newCDPSession(page);if(info.project.name==='mobile')await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
 const requests:string[]=[];page.on('request',r=>requests.push(r.url()));
 await page.route('**/sessions/session_01.json',async route=>{const response=await route.fetch(),data=await response.json();data.audioUrl='';if(data.paragraphs?.[0]?.sentences?.[0])data.paragraphs[0].sentences[0].text+='[旁註:Stage8b秘密]';await route.fulfill({response,json:data});});
 await page.goto('?course=20261129-chaosheng-zhengxing#session-01');
 const nav=page.getByRole('region',{name:'問答段落導航'}),labels=page.locator('.qa-paragraph-label');
 const folder=process.env.STAGE8B_EVIDENCE||info.outputDir;fs.mkdirSync(folder,{recursive:true});
 await expect(nav).toBeVisible();await expect(labels.first()).toContainText('QA 問答範圍');await expect(nav).toContainText('AI 整理待閱校');
 expect(await nav.innerText()).not.toMatch(/Stage8b秘密|旁註|%/);expect(await labels.allTextContents()).not.toContain('Stage8b秘密');
 await nav.scrollIntoViewIfNeeded();await page.screenshot({path:`${folder}/stage8b-${info.project.name}.png`});
 const select=nav.getByRole('combobox',{name:'段落類型'}),next=nav.getByRole('link',{name:'下一問答段'});
 await expect(next).toHaveAttribute('href',/t=4/);
 const before=page.url();await next.dispatchEvent('keydown',{key:'Enter',code:'Enter',isComposing:true,cancelable:true});expect(page.url()).toBe(before);
 // Functional checks stay outside profiling: Playwright's full-list :visible scan itself forces layout.
 for(const kind of ['QA','MAIN']){
  await select.selectOption(kind);
  expect(await page.locator('.paragraph-block').evaluateAll((elements,kind)=>elements.every(el=>getComputedStyle(el).display==='none'||el.getAttribute('data-qa-kind')===kind),kind)).toBe(true);
 }
 const measured=await page.evaluate(async()=>{
  const times:number[]=[],longTasks:number[]=[];
  const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  await frame();
  const observer=new PerformanceObserver(list=>longTasks.push(...list.getEntries().map(e=>e.duration)));
  observer.observe({type:'longtask',buffered:false});
  const select=document.querySelector('.qa-navigation select') as HTMLSelectElement;
  for(let i=0;i<20;i++){
   const start=performance.now();select.value=i%2?'MAIN':'QA';select.dispatchEvent(new Event('change',{bubbles:true}));await frame();times.push(performance.now()-start);
  }
  await new Promise(resolve=>setTimeout(resolve,0));observer.disconnect();return {times,longTasks};
 });
 const {times,longTasks}=measured;
 await next.click();await expect(page).toHaveURL(/t=4(?:&|#)/);await expect(select).toHaveValue('all');await expect(page.locator('#p-001')).toBeInViewport();
 await nav.scrollIntoViewIfNeeded();
 await page.screenshot({path:`${folder}/stage8b-${info.project.name}-navigated.png`});
 const p95=[...times].sort((a,b)=>a-b)[18];
 fs.writeFileSync(`${folder}/stage8b-metrics-${info.project.name}.json`,JSON.stringify({times,p95,longTasks,requests,cpuRate:info.project.name==='mobile'?4:1,viewport:page.viewportSize(),limitations:'Local Chromium viewport/CPU emulation; performance covers twenty native select-change events through two rendered frames, excludes automation DOM visibility scans; audio removed from browser response fixture, QA navigation checks reader time/deep-link and scroll, not audio playback.'},null,2));
 expect(p95).toBeLessThan(info.project.name==='desktop'?300:800);expect(Math.max(0,...longTasks)).toBeLessThanOrEqual(50);
 expect(requests.filter(u=>u.startsWith('http')&&new URL(u).origin!==new URL(page.url()).origin)).toEqual([]);
 // No structural evidence: no controls or fake MAIN label.
 await page.goto('?course=san-zhu-yao-dao#session-01');await expect(page.locator('.paragraph-block').first()).toBeVisible();await expect(nav).toHaveCount(0);await expect(labels).toHaveCount(0);
 // Stale sidecar fingerprint must fail closed without hiding the transcript.
 await page.route('**/qa-marks/20261129-chaosheng-zhengxing/01.json',async route=>{const response=await route.fetch(),data=await response.json();data.signature='stale';await route.fulfill({response,json:data});});
 await page.goto('?course=20261129-chaosheng-zhengxing#session-01');await expect(page.locator('.paragraph-block').first()).toBeVisible();await expect(nav).toHaveCount(0);await expect(labels).toHaveCount(0);
});
