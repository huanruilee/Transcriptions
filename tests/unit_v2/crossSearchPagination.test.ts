import {config} from '@vue/test-utils';
import {createPinia} from 'pinia';
import {beforeEach} from 'vitest';
beforeEach(()=>{config.global.plugins=[createPinia()];});
import {describe,it,expect,vi,afterEach} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import CrossSearchPanel from '../../src/components/CrossSearchPanel.vue';
import {MAX_AUTO_BATCHES} from '../../src/composables/useCrossSearch';
import {planBatch} from '../../src/utils/searchBudget.js';

afterEach(()=>{vi.unstubAllGlobals();});

function manifestFor(courses:any[]){
 return {version:2,scope:'public',courses};
}
function course(courseId:string,shardCount:number,sessionIds:string[],gzipBytes=1024){
 return {courseId,courseTitle:courseId,sessionList:sessionIds.map(id=>({sessionId:id,title:id})),nodeList:[],shards:Array.from({length:shardCount},(_,i)=>({path:`search-index/${courseId}--${i}.json`,gzipBytes,sha256:`sha-${courseId}-${i}`,bytes:2048,paragraphs:1,sessionIds,nodeIds:[]}))};
}
// 以真 planBatch 模擬 Worker：每封訊息只回一批，讓測試驅動自動續搜。
function stubWorker(perHit=(msg:any)=>1){
 let worker:any;const sent:any[]=[];
 vi.stubGlobal('Worker',class {onmessage:any;constructor(){worker=this;}postMessage(m:any){sent.push(m);if(!m.cancel)queueMicrotask(()=>this.reply(m));}terminate(){}reply(m:any){
  const batch=planBatch(m.targets,m.start);
  const results=batch.targets.slice(0,1).map((t:any,i:number)=>({key:`${m.id}-${t.sha256}`,snippet:{before:'正文',match:'',after:''},tier:'初稿',url:'#x'}));
  const total=batch.targets.length*perHit(m);
  this.onmessage?.({data:{id:m.id,results,total,next:batch.next,complete:batch.complete,cacheBytes:1024,cacheSize:batch.targets.length}});
 }});
 return {sent,get worker(){return worker;}};
}

describe('P0-4 跨講搜尋：分頁完整跑完',()=>{
 it('自動續搜遍歷所有分片：total＝各批總和、覆蓋計數與批數都到齊',async()=>{
  const courses=[course('c1',3,['01','02']),course('c2',2,['03'])];
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>manifestFor(courses)}));
  const w=stubWorker();
  const wrapper=mount(CrossSearchPanel);await flushPromises();
  await wrapper.get('input').setValue('緣起');await wrapper.get('form').trigger('submit');
  await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  const live=w.sent.filter(m=>!m.cancel);
  expect(live).toHaveLength(3); // 5 分片 → 3 批（2+2+1）
  expect(live.map(m=>m.start)).toEqual([0,2,4]);
  const panel=wrapper.get('[role="dialog"]');
  expect(panel.attributes('data-batches-done')).toBe('3');
  expect(panel.attributes('data-batches-total')).toBe('3');
  expect(panel.attributes('data-shards-searched')).toBe('5');
  expect(panel.attributes('data-shards-total')).toBe('5');
  expect(panel.attributes('data-sessions-covered')).toBe('3');
  expect(panel.attributes('data-sessions-total')).toBe('3');
  const status=wrapper.get('[role="status"]').text();
  expect(status).toContain('共 5 段');
  expect(status).toContain('已搜完 5/5 分片');
  expect(status).toContain('覆蓋 3/3 講');
  expect(wrapper.find('.cross-search-continue').exists()).toBe(false);
  wrapper.unmount();
 });

 it('大結果集不截斷計數：total 累加所有批次的全部命中，渲染最多 100 段',async()=>{
  const courses=[course('c1',6,['01','02','03'])];
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>manifestFor(courses)}));
  let worker:any;const sent:any[]=[];
  vi.stubGlobal('Worker',class {onmessage:any;constructor(){worker=this;}postMessage(m:any){sent.push(m);if(!m.cancel)queueMicrotask(()=>{const batch=planBatch(m.targets,m.start);this.onmessage({data:{id:m.id,results:[{key:`k${m.start}`,snippet:{before:'正文'},tier:'初稿',url:'#x'}],total:80,next:batch.next,complete:batch.complete}});});}terminate(){}});
  const wrapper=mount(CrossSearchPanel);await flushPromises();
  await wrapper.get('input').setValue('甲');await wrapper.get('form').trigger('submit');
  await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  const live=sent.filter(m=>!m.cancel);
  expect(live).toHaveLength(3);
  const status=wrapper.get('[role="status"]').text();
  expect(status).toContain('共 240 段');
  expect(status).toContain('先顯示前 3 段');
  expect(wrapper.findAll('.cross-search-result')).toHaveLength(3);
  wrapper.unmount();
 });

 it('自動續搜有上限：達上限停下來並保留繼續鈕，按繼續可跑完',async()=>{
  const shards=MAX_AUTO_BATCHES*2+2;
  const courses=[course('c1',shards,['01','02'])];
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>manifestFor(courses)}));
  const w=stubWorker();
  const wrapper=mount(CrossSearchPanel);await flushPromises();
  await wrapper.get('input').setValue('甲');await wrapper.get('form').trigger('submit');
  await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  const live=w.sent.filter(m=>!m.cancel);
  expect(live).toHaveLength(MAX_AUTO_BATCHES);
  const status=wrapper.get('[role="status"]').text();
  expect(status).toContain('尚未搜尋完整範圍');
  expect(status).toContain('未搜完，暫不判定結果');
  expect(status).not.toContain('沒有找到');
  expect(wrapper.get('[role="dialog"]').attributes('data-shards-searched')).toBe(String(MAX_AUTO_BATCHES*2));
  await wrapper.get('.cross-search-continue').trigger('click');
  await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  const after=w.sent.filter(m=>!m.cancel);
  expect(after).toHaveLength(MAX_AUTO_BATCHES+1);
  expect(wrapper.get('[role="dialog"]').attributes('data-shards-searched')).toBe(String(shards));
  expect(wrapper.get('[role="status"]').text()).toContain('共');
  wrapper.unmount();
 });

 it('全部搜完且零命中才說沒有找到，並揭露覆蓋分片數',async()=>{
  const courses=[course('c1',3,['01']),course('c2',1,['02'])];
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>manifestFor(courses)}));
  let worker:any;const sent:any[]=[];
  vi.stubGlobal('Worker',class {onmessage:any;constructor(){worker=this;}postMessage(m:any){sent.push(m);if(!m.cancel)queueMicrotask(()=>{const batch=planBatch(m.targets,m.start);this.onmessage({data:{id:m.id,results:[],total:0,next:batch.next,complete:batch.complete}});});}terminate(){}});
  const wrapper=mount(CrossSearchPanel);await flushPromises();
  await wrapper.get('input').setValue('絕無此詞');await wrapper.get('form').trigger('submit');
  await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  expect(sent.filter(m=>!m.cancel)).toHaveLength(2);
  const status=wrapper.get('[role="status"]').text();
  expect(status).toContain('沒有找到');
  expect(status).toContain('已搜完 4/4 分片');
  expect(status).toContain('2/2 講');
  wrapper.unmount();
 });

 it('unlisted 講次即使出現在 manifest 也不會進入公開搜尋範圍',async()=>{
  const unlisted='cs-31a390d2b7f08ec2edb01da1b97e4b314d997111';
  const courses=[course('c1',1,['01']),course(unlisted,1,['99'])];
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>manifestFor(courses)}));
  const w=stubWorker();
  const wrapper=mount(CrossSearchPanel);await flushPromises();
  const options=wrapper.get('[data-testid="cross-search-course"]').findAll('option').map(o=>o.attributes('value'));
  expect(options).toEqual(['','c1']);
  await wrapper.get('input').setValue('甲');await wrapper.get('form').trigger('submit');
  await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  const live=w.sent.filter(m=>!m.cancel);
  expect(live).toHaveLength(1);
  expect(live[0].targets.map((t:any)=>t.path)).toEqual(['search-index/c1--0.json']);
  wrapper.unmount();
 });

 it('講次篩選時覆蓋計數只算實際搜尋範圍的講次（不高估）',async()=>{
  const courses=[course('c1',2,['01','02','03'])];
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>manifestFor(courses)}));
  const w=stubWorker();
  const wrapper=mount(CrossSearchPanel);await flushPromises();
  const courseSel=wrapper.get('[data-testid="cross-search-course"]');
  await courseSel.setValue('c1');await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  const sessionSel=wrapper.get('[aria-label="搜尋講次"]');
  await sessionSel.setValue('01');await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  await wrapper.get('input').setValue('甲');await wrapper.get('form').trigger('submit');
  await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  const panel=wrapper.get('[role="dialog"]');
  expect(w.sent.filter(m=>!m.cancel).flatMap(m=>m.targets.flatMap((t:any)=>t.scopeSessionIds))).toEqual(['01','01']);
  expect(panel.attributes('data-sessions-total')).toBe('1');
  expect(panel.attributes('data-sessions-covered')).toBe('1');
  expect(wrapper.get('[role="status"]').text()).toContain('1/1 講');
  wrapper.unmount();
 });

 it('只選科判節點時覆蓋分母只算該節點所屬講次（不把同分片其他講算進已覆蓋）',async()=>{
  const nodeId='01:/2/1/0/2/1/1:';
  const shard={path:'search-index/c1--0.json',gzipBytes:1024,sha256:'sha-c1-0',bytes:2048,paragraphs:1,sessionIds:['01','02'],nodeIds:[nodeId]};
  const courses=[{courseId:'c1',courseTitle:'c1',sessionList:[{sessionId:'01',title:'01'},{sessionId:'02',title:'02'}],nodeList:[{id:nodeId,title:'科判'}],shards:[shard]}];
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>manifestFor(courses)}));
  const w=stubWorker();
  const wrapper=mount(CrossSearchPanel);await flushPromises();
  await wrapper.get('[data-testid="cross-search-course"]').setValue('c1');await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  await wrapper.get('[aria-label="搜尋科判節點"]').setValue(nodeId);await flushPromises();
  await wrapper.get('input').setValue('甲');await wrapper.get('form').trigger('submit');
  await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  const panel=wrapper.get('[role="dialog"]');
  // Worker 只搜該節點（nodeIds 內），所以 scopeSessionIds／覆蓋分母只算節點所屬的講 01。
  expect(w.sent.filter(m=>!m.cancel).flatMap(m=>m.targets.flatMap((t:any)=>t.scopeSessionIds))).toEqual(['01']);
  expect(panel.attributes('data-sessions-total')).toBe('1');
  expect(panel.attributes('data-sessions-covered')).toBe('1');
  expect(wrapper.get('[role="status"]').text()).toContain('1/1 講');
  wrapper.unmount();
 });

 it('達續搜上限且累計命中超過渲染上限時，狀態列顯示累計 total 不低報',async()=>{
  const shards=MAX_AUTO_BATCHES*2+2;
  const courses=[course('c1',shards,['01','02'])];
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>manifestFor(courses)}));
  vi.stubGlobal('Worker',class {onmessage:any;constructor(){}postMessage(m:any){if(!m.cancel)queueMicrotask(()=>{const batch=planBatch(m.targets,m.start);this.onmessage({data:{id:m.id,results:[{key:`k${m.start}`,snippet:{before:'正文'},tier:'初稿',url:'#x'}],total:80*batch.targets.length,next:batch.next,complete:batch.complete}});});}terminate(){}});
  const wrapper=mount(CrossSearchPanel);await flushPromises();
  await wrapper.get('input').setValue('甲');await wrapper.get('form').trigger('submit');
  await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  const status=wrapper.get('[data-testid="cross-search-partial"]').text();
  const rendered=wrapper.findAll('.cross-search-result').length;
  expect(rendered).toBeLessThanOrEqual(100);
  expect(status).toContain(`累計 ${MAX_AUTO_BATCHES*2*80} 段`);
  expect(status).toContain(`先顯示前 ${rendered} 段`);
  wrapper.unmount();
 });

 it('預設範圍 late resolve 不凍住已送出的搜尋：index manifest 慢時搜尋仍跑完',async()=>{
  // 線上實測情境：面板開關比 manifest.json 快 → applyDefaultScope 在搜尋送達後才 resolve，
  // 若它仍套用預設課程會 bump id 讓進行中的搜尋被丟棄（loading 卡住、面板凍住）。
  const courses=[course('c1',2,['01','02']),course('c2',1,['03'])];
  let resolveManifest:()=>void;
  vi.stubGlobal('fetch',vi.fn().mockImplementation(()=>new Promise(r=>{resolveManifest=()=>r({ok:true,json:async()=>manifestFor(courses)});})));
  const w=stubWorker();
  const wrapper=mount(CrossSearchPanel,{props:{currentCourseId:'c1'}});
  await flushPromises();
  await wrapper.get('input').setValue('緣起');
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  resolveManifest!(); // manifest 才 resolve；applyDefaultScope 此時想套預設課程
  await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  const panel=wrapper.get('[role="dialog"]');
  expect(panel.attributes('data-shards-total')).toBe('3'); // 未被 late scope 吃掉（全部課程 3 片）
  expect(panel.attributes('data-shards-searched')).toBe('3');
  expect(panel.attributes('data-batches-done')).toBe('2'); // 3 片 → 2 批（2+1）
  const status=wrapper.get('[role="status"]').text();
  expect(status).toContain('已搜完 3/3 分片');
  expect(wrapper.findAll('.cross-search-result').length).toBeGreaterThan(0);
  expect(panel.attributes('data-sessions-covered')).toBe('3');
  wrapper.unmount();
 });

 it('預設範圍：使用者未動手時仍預選目前課程（正向對照）',async()=>{
  const courses=[course('c1',2,['01','02']),course('c2',1,['03'])];
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>manifestFor(courses)}));
  stubWorker();
  const wrapper=mount(CrossSearchPanel,{props:{currentCourseId:'c1'}});
  await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  expect(wrapper.get('select[data-testid="cross-search-course"]').element.value).toBe('c1');
  // 已自己換範圍時不被覆寫。
  const other=mount(CrossSearchPanel,{props:{currentCourseId:'c1'}});
  await flushPromises();await new Promise(r=>setTimeout(r,0));await flushPromises();
  const sel=other.get('select[data-testid="cross-search-course"]');
  await sel.setValue('c2');await flushPromises();
  expect(sel.element.value).toBe('c2');
  other.unmount();wrapper.unmount();
 });

 it('索引管線可切 scope：public 排除 unlisted、hidden 只收 unlisted（P1 擴充點）',async()=>{
  const fs=await import('node:fs');const os=await import('node:os');const path=await import('node:path');
  const {generateSearchIndex}=await import('../../scripts/search_index.mjs');
  const unlisted='cs-31a390d2b7f08ec2edb01da1b97e4b314d997111';
  const root=fs.mkdtempSync(path.join(process.env.TMPDIR||os.tmpdir(),'search-scope-'));
  const session={title:'第一講',paragraphs:[{id:'p1',start:0,sentences:[{id:'s1',start:0,text:'緣起性空'}]}]};
  for(const [dir,courseId] of [['pub','pub-course'],['hid',unlisted]]){
   fs.mkdirSync(path.join(root,'courses',dir,'sessions'),{recursive:true});
   fs.writeFileSync(path.join(root,'courses',dir,'course.json'),JSON.stringify({courseId,title:courseId,sessions:[{sessionId:'01'}]}));
   fs.writeFileSync(path.join(root,'courses',dir,'sessions','session_01.json'),JSON.stringify(session));
  }
  const pub=await generateSearchIndex(root,{scope:'public'});
  expect(pub.manifest.scope).toBe('public');
  expect(pub.manifest.courses.map((c:any)=>c.courseId)).toEqual(['pub-course']);
  const hidden=await generateSearchIndex(root,{scope:'hidden'});
  expect(hidden.manifest.scope).toBe('hidden');
  expect(hidden.manifest.courses.map((c:any)=>c.courseId)).toEqual([unlisted]);
  await expect(generateSearchIndex(root,{scope:'bogus'})).rejects.toThrow();
  fs.rmSync(root,{recursive:true,force:true});
 });
});
