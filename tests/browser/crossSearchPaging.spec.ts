import {test,expect} from '@playwright/test';
import {DEPLOYED_PHASE,slowWait,FIRST_BATCH_TIMEOUT_MS,CONVERGE_TIMEOUT_MS} from './fixtures/timingBudget';

// P0-4 跨講搜尋：分頁完整跑完 + 覆蓋計數 + 未搜完不宣稱「沒有找到」＋窄視口可用。
test('P0-4 跨講搜尋分頁完整跑完、覆蓋計數與 320–430px 面板可用',async({page},info)=>{
 // deployed phase 的 shard 走公開網路（線上實測每批 12–26s、含重試退避），整個 spec
 // 要跑三輪搜尋；只放大測試總時限，慢線等待另由 slowWait 的 inline timeout 界定。
 test.setTimeout(DEPLOYED_PHASE?420000:120000);
 const requests:string[]=[];
 // 只收「成功拿到回應」的分片請求：deployed phase 的網路瞬斷由 Worker 重試接回，
 // 失敗嘗試沒有下載到位元組，不算進每批 ≤2 片／≤4 MiB 的下載量。
 page.on('response',r=>{if(r.url().endsWith('.gz.bin'))requests.push(r.url());});
 // 上限設成 1 批 → 走「未搜完」路徑（續搜鈕必須存在且達觸控目標）。
 await page.goto('?crossSearchMaxBatches=1');
 // 分片數動態取自 build 出的 manifest（課程擴增／分片邊界變動時 spec 不脆斷）。
 const manifest=await (await page.request.get(new URL('search-index/manifest.json',page.url()).href)).json();
 const ruZhongShards:number=manifest.courses.filter((c:any)=>c.courseId==='ru-zhong-lun').reduce((n:number,c:any)=>n+c.shards.length,0);
 const totalShards:number=manifest.courses.reduce((n:number,c:any)=>n+c.shards.length,0);
 expect(ruZhongShards).toBeGreaterThan(2);expect(totalShards).toBeGreaterThanOrEqual(ruZhongShards);
 // manifest 宣告的每片 gzip bytes（用來驗每批流量上限）。
 const declaredBytes:Record<string,number>={};
 for(const course of manifest.courses)for(const shard of course.shards)declaredBytes[new URL(shard.path+'.gz.bin',new URL('/Transcriptions/',page.url())).href]=shard.gzipBytes;
 await page.getByTestId('cross-search-open-chooser').click();
 const panel=page.getByRole('dialog',{name:'跨講搜尋'}),input=panel.getByTestId('cross-search-input'),submit=panel.getByTestId('cross-search-submit');
 await panel.getByTestId('cross-search-course').selectOption('ru-zhong-lun');
 const beforeFirst=requests.length;
 await input.fill('菩提心');await submit.click();await expect(submit).toBeEnabled(slowWait(FIRST_BATCH_TIMEOUT_MS));
 await expect(panel.getByRole('status')).toContainText('尚未搜尋完整範圍');
 await expect(panel.getByRole('status')).toContainText('未搜完，暫不判定結果');
 await expect(panel.getByRole('status')).not.toContainText('沒有找到');
 const continueBtn=panel.getByRole('button',{name:'繼續搜尋下一批'});
 expect((await continueBtn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
 const searchedAfterFirst=Number(await panel.getAttribute('data-shards-searched'));
 expect(searchedAfterFirst).toBeGreaterThan(0);
 expect(searchedAfterFirst).toBeLessThan(ruZhongShards); // 一批只跑 2 片，尚未跑完
 // 每批流量上限（Worker planBatch 契約，補回原本「每次搜尋 ≤2 片／≤4 MiB」的等價驗證）：
 // 上限設 1 批時，這批的實際下載必須 ≤2 片且 gzip 總和 ≤4 MiB。
 const firstBatch=requests.slice(beforeFirst);
 expect(Number(await panel.getAttribute('data-batches-done'))).toBe(1);
 expect(firstBatch.length).toBeGreaterThan(0);
 expect(firstBatch.length).toBeLessThanOrEqual(2);
 // fail-fast：若請求的 shard URL 不在 manifest 宣告清單（例如路徑或 query 變了），直接指出該 URL，
 // 不用 `?? 0` 把缺值吞成 0 位元（會讓下面「>0」才發現，錯誤訊息卻不知是哪一片）。
 const firstBatchBytes=firstBatch.reduce((n,u)=>{
  expect(declaredBytes[u],`manifest 未宣告此分片：${u}`).toBeDefined();
  return n+declaredBytes[u];
 },0);
 expect(firstBatchBytes).toBeGreaterThan(0);
 expect(firstBatchBytes).toBeLessThanOrEqual(4*1024*1024);
 // 按繼續 → 跑完剩下的分片，覆蓋計數到齊、批次數與批次總數相等。
 await continueBtn.click();await expect(submit).toBeEnabled(slowWait(CONVERGE_TIMEOUT_MS));
 await expect(panel.getByRole('status')).toContainText(`已搜完 ${ruZhongShards}/${ruZhongShards} 分片`);
 expect(Number(await panel.getAttribute('data-shards-searched'))).toBe(ruZhongShards);
 expect(Number(await panel.getAttribute('data-shards-total'))).toBe(ruZhongShards);
 expect(Number(await panel.getAttribute('data-batches-done'))).toBe(Number(await panel.getAttribute('data-batches-total')));
 expect(Number(await panel.getAttribute('data-sessions-covered'))).toBe(Number(await panel.getAttribute('data-sessions-total')));
 expect(Number(await panel.getAttribute('data-sessions-total'))).toBeGreaterThan(0);
 expect(await panel.innerText()).not.toContain('尚未搜尋完整範圍');
 // 結果深連結指向對應講與句（跨講命中可導航；segId 只有索引有句 ID 時才帶）。
 const first=panel.locator('.cross-search-result').first();
 await expect(first).toBeVisible();
 expect(await first.getAttribute('href')).toMatch(/\?course=.+&t=\d+(?:&segId=[^&]+)?#session-.+/);
 // 跨講：另開一頁（不帶續批上限）清除課程範圍後一次搜尋要跑完所有分片，命中跨多講。
 await page.goto('');
 await page.getByTestId('cross-search-open-chooser').click();
 const allPanel=page.getByRole('dialog',{name:'跨講搜尋'}),allInput=allPanel.getByTestId('cross-search-input'),allSubmit=allPanel.getByTestId('cross-search-submit');
 await allPanel.getByRole('button',{name:'清除篩選'}).click();
 await allInput.fill('菩提心');await allSubmit.click();await expect(allSubmit).toBeEnabled(slowWait(CONVERGE_TIMEOUT_MS));
 await expect(allPanel.getByRole('status')).toContainText(`已搜完 ${totalShards}/${totalShards} 分片`);
 expect(Number(await allPanel.getAttribute('data-shards-searched'))).toBe(totalShards);
 const hrefs=await allPanel.locator('.cross-search-result').evaluateAll(nodes=>nodes.map(n=>(n as HTMLAnchorElement).getAttribute('href')||''));
 const courses=[...new Set(hrefs.map(h=>/\?course=([^&]+)/.exec(h)?.[1]).filter(Boolean))];
 const sessions=[...new Set(hrefs.map(h=>/#session-(.+)$/.exec(h)?.[1]).filter(Boolean))];
 expect(courses.length).toBeGreaterThan(1);
 expect(sessions.length).toBeGreaterThan(1);
 // 命中總數不截斷：total 是所有分片命中數的累計（UI 呈現上限仍為 100 段並明示）。
 const statusText=await allPanel.getByRole('status').textContent();
 const totalMatch=/共 (\d+) 段/.exec(statusText||'');
 expect(totalMatch).not.toBeNull();
 expect(Number(totalMatch![1])).toBeGreaterThan(100);
 expect(await allPanel.locator('.cross-search-result').count()).toBeLessThanOrEqual(100);
 // 窄視口（320 / 375 / 390 / 430）面板可用：輸入、結果列表、導航三者都在且不溢出。
 for(const width of [320,375,390,430]){
  await page.setViewportSize({width,height:800});
  const box=await allPanel.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeLessThanOrEqual(width);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  await expect(allInput).toBeVisible();
  await expect(allSubmit).toBeVisible();
  await expect(allPanel.locator('.cross-search-result').first()).toBeVisible();
  const resultBox=await allPanel.locator('.cross-search-result').first().boundingBox();
  expect(resultBox!.x).toBeGreaterThanOrEqual(0);
  expect(resultBox!.x+resultBox!.width).toBeLessThanOrEqual(width+1);
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
 }
});
