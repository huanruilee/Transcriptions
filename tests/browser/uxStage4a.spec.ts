import {test,expect} from '@playwright/test';
import {installAdjudicationFixture} from './fixtures/adjudicationFixture';
import {installReaderCourseFixture,installReaderSessionFixture,expectReaderTierState,expectFrozenReviewBadges,READER_COURSE_QUERY,type ReaderCourseState} from './fixtures/readerCourseFixture';
const entry='?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&adjudicate=1#session-07';

test.beforeEach(async({page})=>{
 await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(process.env.READER_BASE_URL || 'http://127.0.0.1:4173').origin});
});
test('Stage 4a: actual candidate sidecar, selection copy, persistence and explicit event export',async({page},info)=>{
 if(info.project.name==='desktop')await page.setViewportSize({width:1280,height:800});
 // Fixture body＋generator candidates：production session_07 已收斂（see fixtures/adjudicationFixture.ts）
 // 段級 tier 凍結為候選態：repo 哪天把朝聖正行翻成已發布，這支驗的仍是「候選態才有過渡旁註」契約。
 await installReaderCourseFixture(page,{state:'candidate'});
 await installAdjudicationFixture(page);
 await page.goto(entry);
 await expectReaderTierState(page,'candidate');
 await expect(page.locator('.transition-note-toggle')).toBeVisible();
 const note=page.locator('.transition-note').first();await expect(note).toBeVisible();
 expect(await note.evaluate(el=>getComputedStyle(el,'::after').content)).toContain('[疑:樂受]');
 await note.scrollIntoViewIfNeeded();
 await note.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);const selection=window.getSelection()!;selection.removeAllRanges();selection.addRange(range);});
 await page.keyboard.press('Control+c');
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe('樂壽');
 await page.evaluate(()=>window.getSelection()?.removeAllRanges());
 await page.screenshot({path:info.outputPath('transition-notes.png')});
 await page.getByRole('button',{name:'隱藏過渡旁註'}).click();await expect(page.locator('[data-note]')).toHaveCount(0);
 await page.reload();await expect(page.getByRole('button',{name:'顯示過渡旁註'})).toBeVisible();await expect(page.locator('[data-note]')).toHaveCount(0);
 await page.getByRole('button',{name:'顯示過渡旁註'}).click();await expect(page.locator('[data-note]').first()).toBeVisible();
 const panel=page.getByRole('region',{name:'批次裁決面板'});await expect(panel).toBeVisible();
 const rows=panel.locator('.adjudication-row');expect(await rows.count()).toBeGreaterThan(1);
 const guarded=rows.filter({hasText:'須核對上下文'}).first();await expect(guarded.locator('input[type=checkbox]')).not.toBeChecked();
 await panel.getByPlaceholder('請填姓名').fill('Lee');await panel.getByRole('button',{name:'勾選項全改',exact:true}).click();
 await guarded.getByRole('button',{name:'待聽',exact:true}).click();
 await panel.getByRole('button',{name:'產生事件 JSON'}).click();
 const events=JSON.parse(await panel.locator('textarea').inputValue());
 expect(events.some((e:any)=>e.decision==='pending-listen')).toBe(true);
 expect(events.filter((e:any)=>e.decision==='change').length).toBeGreaterThan(0);
 for(const e of events){expect(e.decidedBy).toBe('Lee');expect(e.expectedTextHash).toMatch(/^[a-f0-9]{64}$/);expect(e.sessionId).toBe('07');}
 const downloadPromise=page.waitForEvent('download');await panel.getByRole('button',{name:'下載 JSON'}).click();
 const download=await downloadPromise;await download.saveAs(info.outputPath('correction-events.json'));
 await panel.getByRole('button',{name:'複製 JSON',exact:true}).click();expect(JSON.parse(await page.evaluate(()=>navigator.clipboard.readText()))).toEqual(events);
 await page.screenshot({path:info.outputPath('adjudication-panel.png')});
});
for(const status of ['published','confirmed','unknown'] as ReaderCourseState[]){
 test(`Stage 4a: ${status} never displays notes even with matching real sidecar`,async({page})=>{
  // 收窄到目標課程的凍結狀態（不再用 `**/courses/*/course.json` 全域 glob）。
  await installReaderCourseFixture(page,{state:status});
  await installAdjudicationFixture(page);
  await page.goto(entry);await expect(page.locator('.session-article-title')).toBeVisible();
  await expectReaderTierState(page,status);
  await expect(page.locator('.sentence').first()).toBeVisible();await expect(page.locator('[data-note]')).toHaveCount(0);
  await expect(page.locator('.transition-note-toggle')).toHaveCount(0);
 });
}
test('Stage 4a: real published lecture stays annotation-free',async({page})=>{
 await page.goto('?course=shi-liang-lun-er#session-30');await expect(page.locator('.sentence').first()).toBeVisible();await expect(page.locator('[data-trust-tier="已發布"]').first()).toBeVisible();await expect(page.locator('[data-note]')).toHaveCount(0);await expect(page.getByRole('region',{name:'批次裁決面板'})).toHaveCount(0);
});
test('Stage 4a: audio adapter seeks and auto-stops at the media window (controlled clock)',async({page})=>{
 await page.addInitScript(()=>{
  const states=new WeakMap<HTMLMediaElement,{time:number;at:number;paused:boolean;ticks:number}>();
  const state=(el:HTMLMediaElement)=>{if(!states.has(el))states.set(el,{time:0,at:performance.now(),paused:true,ticks:0});return states.get(el)!;};
  const read=(el:HTMLMediaElement)=>{const s=state(el);return s.time+(s.paused?0:(performance.now()-s.at)/1000);};
  // 輪詢式虛擬時鐘：app 每 50ms 輪詢一次 currentTime（src/utils/adjudicationAudition.ts:28-39），
  // 每次讀取前進 0.05s 並設上限＝試聽窗尾＋0.4s，使「試聽已自動停止」的判定不受真實排程延遲影響；
  // 上限留在窗尾＋0.5 之下，負載下也不會先命中「已超出試聽範圍」分支。
  const stepped=(el:HTMLMediaElement)=>{
   const s=state(el);const cap=(window as any).__auditionWindow;
   if(s.paused||!cap)return read(el);
   s.ticks=Math.min(s.ticks+0.05,cap.end+0.4-cap.start);
   return cap.start+s.ticks;
  };
  Object.defineProperties(HTMLMediaElement.prototype,{
   readyState:{get(){return 1;}},paused:{get(){return state(this).paused;}},
   currentTime:{get(){return stepped(this);},set(value){const s=state(this);const cap=(window as any).__auditionWindow;s.time=value;s.at=performance.now();s.ticks=cap?value-cap.start:0;(window as any).__auditionSeek=value;}},
  });
  HTMLMediaElement.prototype.load=function(){};
  HTMLMediaElement.prototype.play=async function(){const s=state(this);s.at=performance.now();s.ticks=0;s.paused=false;(window as any).__auditionPlaying=true;};
  HTMLMediaElement.prototype.pause=function(){const s=state(this);s.time=stepped(this);s.paused=true;(window as any).__auditionPlaying=false;};
 });
 await installReaderCourseFixture(page,{state:'candidate'});
 await installAdjudicationFixture(page);
 await page.goto(entry);const panel=page.getByRole('region',{name:'批次裁決面板'});await expect(panel.locator('.adjudication-row').first()).toBeVisible();
 const candidate=await panel.locator('.adjudication-row').first().getAttribute('data-candidate');
 // Read the sidecar through the page so route interception（fixture）applies；page.request bypasses page routes.
 const sidecar=await page.evaluate(async()=>await (await fetch('adjudication/cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770.json',{cache:'no-store'})).json());
 const c=sidecar.candidates.find((c:any)=>JSON.stringify([c.courseId,c.sessionId,c.sentenceId,c.wrong,c.correct])===candidate);
 // 試聽窗由 src/utils/adjudication.ts:38 的 auditionWindow(start) 決定：{start:max(0,start-1),end:start+2}。
 await page.evaluate(([start])=>{(window as any).__auditionWindow={start:Math.max(0,start-1),end:start+2};},[c.start]);
 await panel.getByRole('button',{name:'試聽 3 秒',exact:true}).first().click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__auditionSeek)).toBe(Math.max(0,c.start-1));
 await expect(panel.getByText('試聽已自動停止；裁決依據請自行選擇。',{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>(window as any).__auditionPlaying)).toBe(false);
});
test('Stage 4a: unavailable audio reports failure without a listened claim',async({page})=>{
 await installReaderCourseFixture(page,{state:'candidate'});
 await installAdjudicationFixture(page,{blankAudio:true});
 await page.goto(entry);const panel=page.getByRole('region',{name:'批次裁決面板'});await panel.getByRole('button',{name:'試聽 3 秒',exact:true}).first().click();
 await expect(panel.getByText('音檔不可用或 YouTube 尚未就緒，無法試聽。',{exact:true})).toBeVisible();
});
test('Stage 4a: YouTube adapter seeks and auto-stops (controlled player)',async({page})=>{
 await page.addInitScript(()=>{
  (window as any).YT={Player:class{
   time=0;at=0;playing=false;options:any;
   constructor(_id:any,options:any){this.options=options;(window as any).__ytAuditionReady=true;setTimeout(()=>options.events.onReady({target:this}),0);}
   getDuration(){return 5000;}getPlayerState(){return this.playing?1:2;}
   getCurrentTime(){return this.time+(this.playing?(performance.now()-this.at)/1000:0);}
   seekTo(time:number){this.time=time;this.at=performance.now();(window as any).__ytAuditionSeek=time;}
   playVideo(){this.playing=true;this.at=performance.now();this.options.events.onStateChange({data:1});}
   pauseVideo(){this.time=this.getCurrentTime();this.playing=false;(window as any).__ytAuditionPaused=true;this.options.events.onStateChange({data:2});}
   unMute(){}setPlaybackRate(){}
  }};
 });
 await page.route('https://www.youtube.com/**',route=>route.abort());
 await installReaderCourseFixture(page,{state:'candidate',mutate:course=>{for(const s of course.sessions)s.mediaType='video/youtube';}});
 await installAdjudicationFixture(page,{youtubeVideoId:'stage4atest'});
 await page.goto(entry);await expect.poll(()=>page.evaluate(()=>(window as any).__ytAuditionReady)).toBe(true);
 const panel=page.getByRole('region',{name:'批次裁決面板'});await panel.getByRole('button',{name:'試聽 3 秒',exact:true}).first().click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__ytAuditionSeek)).toBeGreaterThan(0);
 await expect(panel.getByText('試聽已自動停止；裁決依據請自行選擇。',{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>(window as any).__ytAuditionPaused)).toBe(true);
});
test('Stage 4a: all-course filter and cross-session audition retain existing verdicts',async({page})=>{
 await installReaderCourseFixture(page,{state:'candidate'});
 await installAdjudicationFixture(page,{blankAudioForAllSessions:true});
 await page.goto(entry);
 const panel=page.getByRole('region',{name:'批次裁決面板'});await expect(panel.locator('.adjudication-row').first()).toBeVisible();
 await panel.getByPlaceholder('請填姓名').fill('Lee');
 await panel.locator('.adjudication-row').first().getByRole('button',{name:'不改',exact:true}).click();
 await panel.getByLabel('講次',{exact:true}).selectOption('');
 const other=panel.locator('.adjudication-row').filter({hasText:'第 10 講'}).first();await expect(other).toBeVisible();
 await other.getByRole('button',{name:'試聽 3 秒',exact:true}).click();
 await expect(page.locator('.session-article-title')).toContainText('第五次問答（2026.12.04印度朝聖法師開示）');
 await expect(panel.getByText('音檔不可用或 YouTube 尚未就緒，無法試聽。',{exact:true})).toBeVisible();
 await panel.getByRole('button',{name:'產生事件 JSON'}).click();
 const events=JSON.parse(await panel.locator('textarea').inputValue());expect(events).toHaveLength(1);expect(events[0].decision).toBe('keep');expect(events[0].sessionId).toBe('07');
});
test('Stage 4a: production session_07 has converged（no residual candidates, notes stay off）',async({page})=>{
 // Regression for the repair outcome itself：shipped sidecar／body leave nothing for Lee to adjudicate here.
 await installReaderCourseFixture(page,{state:'candidate'});
 await page.goto(entry);
 await expect(page.locator('.session-article-title')).toBeVisible();
 await expect(page.locator('.sentence').first()).toBeVisible();
 await expect(page.locator('[data-note]')).toHaveCount(0);
 await expect(page.getByRole('region',{name:'批次裁決面板'})).toContainText('目前範圍沒有符合詞庫守衛的候選。');
});
// 雙態斷言（S2）：段級 tier 由 fixture 凍結，候選態與已發布態各驗一次
// 「句級待核徽章與 tier 無關」＋「非候選態沒有過渡旁註」。
for(const state of ['candidate','published'] as ReaderCourseState[]){
 test(`Stage 4a: ${state} tier keeps the frozen sentence review badges`,async({page})=>{
  await installReaderCourseFixture(page,{state});
  await installReaderSessionFixture(page,{sessionId:'09'});
  await page.goto(`${READER_COURSE_QUERY}#session-09`);
  await expect(page.locator('.session-article-title')).toBeVisible();
  await expectReaderTierState(page,state);
  await expectFrozenReviewBadges(page,'09');
  if(state==='published')await expect(page.locator('.transition-note-toggle')).toHaveCount(0);
 });
}