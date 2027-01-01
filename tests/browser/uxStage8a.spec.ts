import {test,expect} from '@playwright/test';
import fs from 'node:fs';
import {DEPLOYED_PHASE,slowWait,FIRST_BATCH_TIMEOUT_MS,CONVERGE_TIMEOUT_MS} from './fixtures/timingBudget';
const evidence=process.env.STAGE8A_EVIDENCE;
test('Stage 8a bounded Worker search, filters, IME, safe context and twenty-query stress',async({page,context},info)=>{
 // deployed phase 的 stress 每輪換課 → 重抓該課全部分片（線上實測 22.3 MiB／18 片走公開網路）。
 // 只放大測試總時限；慢線等待由 slowWait 的 inline timeout 界定，50ms longTask 與 p95 契約不動。
 test.setTimeout(DEPLOYED_PHASE?900000:120000);
 if(info.project.name==='desktop')await page.setViewportSize({width:1280,height:800});
 const cdp=await context.newCDPSession(page);
 if(info.project.name==='mobile')await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
 const requests:string[]=[],downloaded:string[]=[],allRequests:string[]=[],responseBytes:Record<string,number>={};let workers=0;
 // downloaded 只收「成功拿到回應」的分片請求：deployed phase 的網路瞬斷由 Worker 重試接回，
 // 失敗嘗試（無 response）沒有下載到任何位元組，不該被算成「重複下載同一分片」。
 context.on('response',async response=>{if(response.url().endsWith('.gz.bin')){ downloaded.push(response.url()); const length=Number(await response.headerValue('content-length'));if(Number.isSafeInteger(length)&&length>0)responseBytes[response.url()]=length; }});
 context.on('request',r=>{allRequests.push(r.url());if(r.url().includes('/search-index/'))requests.push(r.url());});
 page.on('worker',()=>workers++);
 await page.goto('');await page.getByTestId('cross-search-open-chooser').click();
 const panel=page.getByRole('dialog',{name:'跨講搜尋'}),input=panel.getByTestId('cross-search-input'),submit=panel.getByTestId('cross-search-submit');
 await panel.getByTestId('cross-search-course').selectOption('san-zhu-yao-dao');
 await input.dispatchEvent('compositionstart');await input.fill('菩提心');await submit.click();
 expect(requests.filter(u=>u.endsWith('.gz.bin'))).toHaveLength(0);
 await input.dispatchEvent('compositionend');
 await page.evaluate(()=>{(window as any).__longTasks=[];new PerformanceObserver(list=>{(window as any).__longTasks.push(...list.getEntries().map(e=>e.duration));}).observe({type:'longtask',buffered:false});});
 const coldStart=Date.now();await submit.click();await expect(panel.locator('.cross-search-result').first()).toBeVisible(slowWait(FIRST_BATCH_TIMEOUT_MS));await expect(submit).toBeEnabled(slowWait(FIRST_BATCH_TIMEOUT_MS));
 const coldMs=Date.now()-coldStart;
 expect(allRequests.every(u=>new URL(u).origin===new URL(page.url()).origin)).toBe(true);
 expect(workers).toBe(1);expect(downloaded.length).toBeLessThanOrEqual(2);
 await expect(panel.locator('.cross-search-meta').first()).toContainText('文字未定稿');
 await expect(panel).toContainText('版權屬原作者，此處僅自學參考用，禁止轉載。');
 expect(await panel.innerText()).not.toContain('[旁註:');
 expect(await panel.innerText()).not.toContain(String.fromCharCode(37));
 expect(await panel.locator('.cross-search-result').first().getAttribute('href')).toMatch(/\?course=.+&t=\d+&segId=.+#session-/);
 // Warm end-to-end timings include Worker result transfer and Vue rendering.
 const times:number[]=[];
 for(let i=0;i<20;i++){
  const start=await page.evaluate(()=>performance.now());
  await submit.evaluate((el:HTMLButtonElement)=>el.click());
  await expect(submit).toBeEnabled();await expect(panel.locator('.cross-search-result').first()).toBeVisible();
  times.push(await page.evaluate(()=>performance.now())-start);
  expect(Number(await panel.getAttribute('data-cache-size'))).toBeLessThanOrEqual(4);
  expect(Number(await panel.getAttribute('data-cache-bytes'))).toBeLessThanOrEqual(8*1024*1024);
 }
 // Deferred offscreen rows must still lay out and remain reachable when scrolled.
 await panel.locator('.cross-search-result').last().scrollIntoViewIfNeeded();
 await expect(panel.locator('.cross-search-result').last()).toBeInViewport();
 await panel.locator('.cross-search-result').first().scrollIntoViewIfNeeded();
 await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 const longTasks=await page.evaluate(()=>(window as any).__longTasks),heap=await cdp.send('Runtime.getHeapUsage');
 const p95=[...times].sort((a,b)=>a-b)[Math.ceil(times.length*0.95)-1];
 const result={viewport:info.project.name,cpuRate:info.project.name==='mobile'?4:1,coldMs,times,p95,longTasks,heap,workerCount:workers,requests,downloaded,allRequests,responseBytes,limitations:'Local Chromium; mobile viewport and CPU emulation, no physical device; heap is main target only; gzip assets explicitly fetched and decompressed in Worker.'};
 if(evidence){fs.mkdirSync(evidence,{recursive:true});fs.writeFileSync(`${evidence}/metrics-${info.project.name}.json`,JSON.stringify(result,null,2));await page.screenshot({path:`${evidence}/stage8a-${info.project.name}.png`});}
 expect(p95).toBeLessThan(info.project.name==='desktop'?300:800);
 expect(Math.max(0,...longTasks)).toBeLessThanOrEqual(50);
 const manifest=await (await context.request.get(new URL('search-index/manifest.json',page.url()).href)).json();
 const declaredBytes:Record<string,number>={};
 const courseShards:Record<string,number>={},courseGzip:Record<string,number>={};
 for(const course of manifest.courses){courseShards[course.courseId]=course.shards.length;courseGzip[course.courseId]=course.gzipBytes;for(const shard of course.shards)declaredBytes[new URL(shard.path+'.gz.bin',new URL('/Transcriptions/',page.url())).href]=shard.gzipBytes;}
 // Separate cold/warm stress across courses, including the two largest corpora.
 // P0-4：一次搜尋會自動續批跑完全部 shard（每批仍至多兩片、4 MiB），所以整次搜尋的下載量上限＝該課程全部 shard 的 gzip 總和。
 const stress=[];
 for(let i=0;i<20;i++){
  const course=['ru-zhong-lun','shi-liang-lun-study-group-2025','si-fa-yin','san-zhu-yao-dao'][i%4];
  await panel.getByTestId('cross-search-course').selectOption(course);
  const downloadStart=downloaded.length;
  await submit.click();await expect(submit).toBeEnabled(slowWait(CONVERGE_TIMEOUT_MS));
  await expect(panel.getByRole('alert')).toHaveCount(0);
  expect(Number(await panel.getAttribute('data-cache-size'))).toBeLessThanOrEqual(4);
  expect(Number(await panel.getAttribute('data-cache-bytes'))).toBeLessThanOrEqual(8*1024*1024);
  const rawFetched=downloaded.slice(downloadStart);
  // 不得重複下載同一分片（含快取外的重複請求）；只算成功拿到回應的請求，且不去重掩蓋。
  expect(new Set(rawFetched).size).toBe(rawFetched.length);
  expect(rawFetched.length).toBeLessThanOrEqual(courseShards[course]);
  expect(rawFetched.every(u=>new URL(u).origin===new URL(page.url()).origin)).toBe(true);
  const gzipBytes=rawFetched.reduce((n,u)=>n+declaredBytes[u],0);expect(gzipBytes).toBeLessThanOrEqual(courseGzip[course]);expect(Number.isFinite(gzipBytes)).toBe(true);
  // 每批至多 2 片（planBatch 契約）：批次數至少 ceil(分片數/2)。
  const batchesDone=Number(await panel.getAttribute('data-batches-done'));
  expect(batchesDone).toBeGreaterThanOrEqual(Math.ceil(rawFetched.length/2));
  expect(batchesDone).toBe(Number(await panel.getAttribute('data-batches-total')));
  expect(Number(await panel.getAttribute('data-shards-searched'))).toBe(courseShards[course]);
  expect(Number(await panel.getAttribute('data-shards-total'))).toBe(courseShards[course]);
  if(rawFetched.length)expect(gzipBytes).toBeGreaterThan(0);
  stress.push({measurement:"manifest gzipBytes per fetched asset, including revalidation/cache responses; logical compressed bytes, not wire bytes",course,requests:rawFetched.length,shards:courseShards[course],gzipBytes,cacheBytes:Number(await panel.getAttribute('data-cache-bytes')),cacheSize:Number(await panel.getAttribute('data-cache-size'))});
 }
 expect(allRequests.filter(u=>u.includes('/sessions/'))).toHaveLength(0);
 const stressLongTasks=await page.evaluate(()=>(window as any).__longTasks);
 if(evidence)fs.writeFileSync(`${evidence}/stress-${info.project.name}.json`,JSON.stringify({completed:stress.length,oom:0,stress,stressLongTasks},null,2));
 expect(Math.max(0,...stressLongTasks)).toBeLessThanOrEqual(50);
 await panel.getByTestId('cross-search-course').selectOption('shi-liang-lun-er');
 await expect(panel.getByLabel('搜尋科判節點',{exact:true})).toBeEnabled();
 const node=panel.getByLabel('搜尋科判節點',{exact:true});
 await node.selectOption({index:1});await submit.click();await expect(submit).toBeEnabled(slowWait(FIRST_BATCH_TIMEOUT_MS));
 await panel.getByTestId('cross-search-course').selectOption('san-zhu-yao-dao');
 await panel.getByLabel('搜尋講次',{exact:true}).selectOption('01');await submit.click();await expect(submit).toBeEnabled(slowWait(FIRST_BATCH_TIMEOUT_MS));
 await panel.getByLabel('搜尋欄位',{exact:true}).selectOption('outline');
 await panel.getByRole('button',{name:'清除篩選'}).click();await expect(panel.getByTestId('cross-search-course')).toHaveValue('');
 // P0-4：全部課程（18 片、9 批）一次搜完才收斂，零命中只有在覆蓋 100/100 分片後才說「沒有找到」。
 const totalShards=manifest.courses.reduce((n:number,c:any)=>n+c.shards.length,0);
 await input.fill('絕不存在xyz');await submit.click();await expect(submit).toBeEnabled(slowWait(CONVERGE_TIMEOUT_MS));
 await expect(panel.getByRole('status')).toContainText('沒有找到');
 await expect(panel.getByRole('status')).toContainText(`已搜完 ${totalShards}/${totalShards} 分片`);
 expect(Number(await panel.getAttribute('data-shards-searched'))).toBe(totalShards);
 expect(Number(await panel.getAttribute('data-shards-total'))).toBe(totalShards);
 expect(Number(await panel.getAttribute('data-sessions-covered'))).toBe(Number(await panel.getAttribute('data-sessions-total')));
 await expect(panel).not.toContainText('尚未搜尋完整範圍');
 expect((await panel.getByTestId('cross-search-submit').boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
