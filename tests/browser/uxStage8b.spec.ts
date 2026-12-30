import {test,expect} from '@playwright/test';
import fs from 'node:fs';
test('Stage 8b evidence-derived static labels, disclosure, scroll performance and fail-closed fallback',async({page,context},info)=>{
 await page.setViewportSize(info.project.name==='desktop'?{width:1280,height:800}:{width:390,height:844});
 const cdp=await context.newCDPSession(page);if(info.project.name==='mobile')await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
 const requests:string[]=[];page.on('request',r=>requests.push(r.url()));
 await page.route('**/sessions/session_01.json',async route=>{const response=await route.fetch(),data=await response.json();data.audioUrl='';if(data.paragraphs?.[0]?.sentences?.[0])data.paragraphs[0].sentences[0].text+='[旁註:Stage8b秘密]';await route.fulfill({response,json:data});});
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-01');
 const labels=page.locator('.qa-paragraph-label');
 const folder=process.env.STAGE8B_EVIDENCE||info.outputDir;fs.mkdirSync(folder,{recursive:true});
 await expect(labels.first()).toContainText('QA 問答範圍');
 await expect(page.locator('[data-qa-kind="MAIN"] .qa-paragraph-label').first()).toContainText('MAIN 正文');
 await expect(labels.first()).toContainText('AI 整理待閱校');
 expect((await labels.allTextContents()).join(' ')).not.toMatch(/Stage8b秘密|旁註|%/);
 await expect(page.locator('.qa-navigation')).toHaveCount(0);
 await labels.first().scrollIntoViewIfNeeded();await page.screenshot({path:`${folder}/stage8b-${info.project.name}.png`});
 const measured=await page.evaluate(async()=>{
  const times:number[]=[],longTasks:number[]=[];
  const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  await frame();
  const observer=new PerformanceObserver(list=>longTasks.push(...list.getEntries().map(e=>e.duration)));
  observer.observe({type:'longtask',buffered:false});
  const startY=window.scrollY,step=Math.max(100,Math.floor(innerHeight*.6));
  for(let i=0;i<20;i++){
   const start=performance.now();window.scrollTo({top:startY+(i<10?i+1:19-i)*step,behavior:'instant' as ScrollBehavior});await frame();times.push(performance.now()-start);
  }
  await new Promise(resolve=>setTimeout(resolve,0));observer.disconnect();return {times,longTasks};
 });
 const {times,longTasks}=measured;
 const p95=[...times].sort((a,b)=>a-b)[18];
 fs.writeFileSync(`${folder}/stage8b-metrics-${info.project.name}.json`,JSON.stringify({times,p95,longTasks,requests,cpuRate:info.project.name==='mobile'?4:1,viewport:page.viewportSize(),limitations:'Stage 8b-1 only includes the data pipeline and static paragraph labels; no QaNavigation jumps or QaReadingScope filtering. Twenty scroll steps plus double requestAnimationFrame in local Chromium viewport/CPU emulation with retain-on-failure trace; excludes seekToTime and does not claim seek longTask is solved. Audio removed from browser response fixture; not a physical device.'},null,2));
 expect(p95).toBeLessThan(info.project.name==='desktop'?300:800);expect(Math.max(0,...longTasks)).toBeLessThanOrEqual(50);
 expect(requests.filter(u=>u.startsWith('http')&&new URL(u).origin!==new URL(page.url()).origin)).toEqual([]);
 // No structural evidence: no controls or fake MAIN label.
 await page.goto('?course=san-zhu-yao-dao#session-01');await expect(page.locator('.paragraph-block').first()).toBeVisible();await expect(page.locator('.qa-navigation')).toHaveCount(0);await expect(labels).toHaveCount(0);
 // Stale sidecar fingerprint must fail closed without hiding the transcript.
 await page.route('**/qa-marks/cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770/01.json',async route=>{const response=await route.fetch(),data=await response.json();data.signature='stale';await route.fulfill({response,json:data});});
 await page.goto('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-01');await expect(page.locator('.paragraph-block').first()).toBeVisible();await expect(page.locator('.qa-navigation')).toHaveCount(0);await expect(labels).toHaveCount(0);
});
