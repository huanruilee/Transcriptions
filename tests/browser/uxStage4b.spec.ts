import {test,expect} from '@playwright/test';
import {installAdjudicationFixture} from './fixtures/adjudicationFixture';
import {installReaderCourseFixture,installReaderSessionFixture,expectReaderTierState,expectFrozenReviewBadges,READER_COURSE_QUERY} from './fixtures/readerCourseFixture';
const entry='?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&adjudicate=1#session-07';
test('Stage 4b: identical export snapshot, local submission, duplicate and offline fallback',async({page},info)=>{
 if(info.project.name==='desktop')await page.setViewportSize({width:1280,height:800});
 // Fixture body＋generator candidates：production session_07 已收斂（see fixtures/adjudicationFixture.ts）
 await installReaderCourseFixture(page,{state:'candidate'});
 await installAdjudicationFixture(page);
 let online=true;let submitted:any[]=[];
 await page.route('http://127.0.0.1:9091/**',async route=>{
  if(!online){await route.abort();return;}
  const request=route.request();const headers={'access-control-allow-origin':new URL(request.headers().origin || 'http://127.0.0.1:4173').origin,'access-control-allow-headers':'Content-Type, X-Adjudication-Events','access-control-allow-methods':'GET, POST, OPTIONS'};
  if(request.method()==='OPTIONS'){await route.fulfill({status:204,headers});return;}
  if(request.url().endsWith('/api/health')){await route.fulfill({json:{status:'online',online:true},headers});return;}
  expect(request.headers()['x-adjudication-events']).toBe('1');
  const events=request.postDataJSON();submitted.push(events);
  await route.fulfill({headers,json:{success:true,results:events.map((e:any)=>({eventId:e.eventId,status:submitted.length===1?'applied':'skipped-duplicate'})),recomputeRequired:['Review contentOverview before publication']}});
 });
 await page.goto(entry);const panel=page.getByRole('region',{name:'批次裁決面板'});
 await expectReaderTierState(page,'candidate');
 await expect(panel.locator('.adjudication-row').first()).toBeVisible();
 await panel.getByPlaceholder('請填姓名').fill('Lee');await panel.getByRole('button',{name:'勾選項不改',exact:true}).click();
 await panel.getByRole('button',{name:'產生事件 JSON'}).click();const snapshot=JSON.parse(await panel.locator('textarea').inputValue());
 await panel.getByRole('button',{name:'送交本機事件後端'}).click();await expect(panel).toContainText('已寫入本機工作區，尚未 commit/push，需檢視 git diff');expect(submitted[0]).toEqual(snapshot);
 await panel.getByRole('button',{name:'送交本機事件後端'}).click();await expect(panel).toContainText(`skipped ${snapshot.length}`);expect(submitted[1]).toEqual(snapshot);
 await expect(panel).toContainText('無新寫入');
 await panel.getByText(/無新寫入/).scrollIntoViewIfNeeded();
 const folder=process.env.STAGE4B_EVIDENCE;
 await page.screenshot({path:folder?`${folder}/stage4b-${info.project.name}-submitted.png`:info.outputPath('submitted.png'),fullPage:false});
 online=false;await panel.getByRole('button',{name:'送交本機事件後端'}).click();await expect(panel).toContainText('本機事件後端不在線');await expect(panel).not.toContainText('已寫入本機工作區');
 const promise=page.waitForEvent('download');await panel.getByRole('button',{name:'下載 JSON'}).click();const download=await promise;await download.saveAs(info.outputPath('fallback-events.json'));
 expect(JSON.parse(await panel.locator('textarea').inputValue())).toEqual(snapshot);
 await panel.getByText(/本機事件後端不在線/).scrollIntoViewIfNeeded();
 await page.screenshot({path:folder?`${folder}/stage4b-${info.project.name}-offline.png`:info.outputPath('offline.png'),fullPage:false});
});
// 雙態斷言（S2）：候選態才有過渡旁註／切換鈕；已發布態沒有旁註但句級待核徽章照樣在。
test('Stage 4b: candidate and published tier boundary on frozen session 09',async({page})=>{
 await installReaderCourseFixture(page,{state:'published'});
 await installReaderSessionFixture(page,{sessionId:'09'});
 await page.goto(`${READER_COURSE_QUERY}#session-09`);
 await expect(page.locator('.session-article-title')).toBeVisible();
 await expectReaderTierState(page,'published');
 await expect(page.locator('.transition-note-toggle')).toHaveCount(0);
 await expectFrozenReviewBadges(page,'09');
});
test('Stage 4b: candidate tier still shows 待閱校版 and keeps the frozen sentence review badges',async({page})=>{
 await installReaderCourseFixture(page,{state:'candidate'});
 await installReaderSessionFixture(page,{sessionId:'09'});
 await page.goto(`${READER_COURSE_QUERY}#session-09`);
 await expect(page.locator('.session-article-title')).toBeVisible();
 await expectReaderTierState(page,'candidate');
 await expectFrozenReviewBadges(page,'09');
});
