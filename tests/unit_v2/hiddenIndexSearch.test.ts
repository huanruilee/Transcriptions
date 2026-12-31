import {it,expect,vi,afterEach} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import {createPinia} from 'pinia';
import CrossSearchPanel from '../../src/components/CrossSearchPanel.vue';
import {useSecretEntryStore} from '../../src/stores/secretEntry';
import {planBatch} from '../../src/utils/searchBudget.js';
const hidden=['cs-31a390d2b7f08ec2edb01da1b97e4b314d997111','cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770'];
const course=(id:string)=>({courseId:id,courseTitle:id,sessionList:[],nodeList:[],shards:[{path:`search-index/${hidden.includes(id)?'hidden/':''}${id}.json`,gzipBytes:100,sessionIds:['01'],nodeIds:[]}]});
afterEach(()=>{vi.unstubAllGlobals();localStorage.clear();});
async function settle(){await flushPromises();await new Promise(r=>setTimeout(r,10));await flushPromises();}
function setup(fail=false,preFetch?:any){
 const fetcher=preFetch||vi.fn(async(url:string)=>({ok:!url.includes('/hidden/')||!fail,json:async()=>({version:2,scope:url.includes('/hidden/')?'hidden':'public',courses:url.includes('/hidden/')?hidden.map(course):[course('public'),course(hidden[0])]})}));
 vi.stubGlobal('fetch',fetcher);const sent:any[]=[];const workers:any[]=[];
 vi.stubGlobal('Worker',class {onmessage:any;terminate=vi.fn();constructor(){workers.push(this);}postMessage(m:any){if(m.cancel)return;sent.push(m);queueMicrotask(()=>{const b=planBatch(m.targets,m.start);this.onmessage?.({data:{id:m.id,next:b.next,complete:b.complete,total:b.targets.length,results:b.targets.map((t:any)=>({key:t.path,url:`?course=${t.courseId}`,snippet:{before:t.courseId},tier:'初稿'}))}});});}});
 const pinia=createPinia();const wrapper=mount(CrossSearchPanel,{global:{plugins:[pinia]}});const store=useSecretEntryStore(pinia);
 const search=async()=>{await wrapper.get('input').setValue('關鍵詞');await wrapper.get('form').trigger('submit');await settle();};
 return {wrapper,store,fetcher,sent,workers,search};
}
it('未解鎖只讀公開索引；解鎖合併範圍並逐批搜尋；清除後終止快取且可重新解鎖',async()=>{
 const {wrapper:w,store,fetcher,sent,workers,search}=setup();await settle();
 expect(fetcher).toHaveBeenCalledTimes(1);expect(w.findAll('select[data-testid="cross-search-course"] option')).toHaveLength(2);
 expect(w.get('section').attributes('data-hidden-index')).toBe('off');expect(w.find('[data-testid="cross-search-hidden-note"]').exists()).toBe(false);
 await search();expect(sent[0].targets.map((t:any)=>t.courseId)).toEqual(['public']);
 store.unlocked=true;await settle();expect(fetcher.mock.calls.some(([u])=>u.includes('/hidden/'))).toBe(true);
 expect(w.findAll('select[data-testid="cross-search-course"] option')).toHaveLength(4);expect(w.get('section').attributes('data-hidden-index')).toBe('on');expect(w.get('[data-testid="cross-search-hidden-note"]').text()).toContain('不是密碼保護');
 sent.length=0;await search();expect(sent.map(m=>m.start)).toEqual([0,2]);expect(sent[0].targets.map((t:any)=>t.path)).toContain(`search-index/hidden/${hidden[0]}.json`);
 expect(sent.every(m=>planBatch(m.targets,m.start).targets.length<=2)).toBe(true);expect(w.findAll('.cross-search-result')).toHaveLength(3);
 await w.get('[data-testid="cross-search-course"]').setValue(hidden[0]);await search();
 store.lock();await settle();expect(workers[0].terminate).toHaveBeenCalledTimes(1);expect(w.findAll('.cross-search-result')).toHaveLength(0);expect(w.get('section').attributes('data-hidden-index')).toBe('off');expect((w.get('select').element as HTMLSelectElement).value).toBe('');
 expect(w.findAll('select[data-testid="cross-search-course"] option')).toHaveLength(2);sent.length=0;await search();expect(sent[0].targets.map((t:any)=>t.courseId)).toEqual(['public']);
 store.unlocked=true;await settle();expect(fetcher.mock.calls.filter(([u])=>u.includes('/hidden/'))).toHaveLength(2);w.unmount();
});
it('隱藏 manifest 404 不阻斷公開搜尋',async()=>{
 const {wrapper:w,store,search}=setup(true);store.unlocked=true;await settle();expect(w.get('section').attributes('data-hidden-index')).toBe('off');expect(w.get('[data-testid="cross-search-hidden-error"]').text()).toContain('僅搜尋公開');await search();expect(w.findAll('.cross-search-result')).toHaveLength(1);w.unmount();
});
it('隱藏 manifest 暫時失敗後，下一次搜尋會重試並恢復隱藏範圍',async()=>{
 const {wrapper:w,store,search}=setup();await settle();let hiddenCalls=0;
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
  if(url.includes('/hidden/')){hiddenCalls+=1;return hiddenCalls===1?{ok:false,json:async()=>({})}:{ok:true,json:async()=>({version:2,scope:'hidden',courses:hidden.map(course)})};}
  return {ok:true,json:async()=>({version:2,scope:'public',courses:[course('public'),course(hidden[0])]})};}));
 store.unlocked=true;await settle();expect(w.get('section').attributes('data-hidden-index')).toBe('off');expect(hiddenCalls).toBe(1);
 await search();expect(hiddenCalls).toBe(2);expect(w.get('section').attributes('data-hidden-index')).toBe('on');
 expect(w.findAll('select[data-testid="cross-search-course"] option')).toHaveLength(4);w.unmount();
});
it('隱藏索引持續失敗時，自動續批不會每批重發 hidden 請求',async()=>{
 const manyShards={...course('public'),shards:[0,1,2].map((n:number)=>({path:`search-index/${n}.json`,gzipBytes:100,sessionIds:['01'],nodeIds:[]}))};
 let hiddenCalls=0;
 const fetcher=vi.fn(async(url:string)=>{
  if(url.includes('/hidden/')){hiddenCalls+=1;return {ok:false,json:async()=>({})};}
  return {ok:true,json:async()=>({version:2,scope:'public',courses:[manyShards]})};});
 const {wrapper:w,store,search}=setup(false,fetcher);
 store.unlocked=true;await settle();expect(hiddenCalls).toBe(1);
 await search();expect(hiddenCalls).toBe(2);
 expect(Number(w.get('section').attributes('data-shards-total'))).toBe(3);
 expect(Number(w.get('section').attributes('data-batches-done'))).toBeGreaterThanOrEqual(2);
 w.unmount();
});
it('舊世代的 hidden manifest 失敗不清掉新世代快取',async()=>{
 const {wrapper:w,store,search}=setup();await settle();const pending:any[]=[];
 const fetcher=vi.fn((url:string)=>url.includes('/hidden/')
  ?new Promise((res,rej)=>pending.push({res,rej}))
  :Promise.resolve({ok:true,json:async()=>({version:2,scope:'public',courses:[course('public'),course(hidden[0])]})}));
 vi.stubGlobal('fetch',fetcher);
 store.unlocked=true;await settle();expect(pending).toHaveLength(1);
 store.lock();await settle();store.unlocked=true;await settle();expect(pending).toHaveLength(2);
 pending[1].res({ok:true,json:async()=>({version:2,scope:'hidden',courses:hidden.map(course)})});await settle();
 expect(w.get('section').attributes('data-hidden-index')).toBe('on');
 pending[0].rej(new Error('舊世代失敗'));await settle();
 const hiddenCalls=fetcher.mock.calls.filter(([u]:any)=>u.includes('/hidden/')).length;
 await search();
 expect(fetcher.mock.calls.filter(([u]:any)=>u.includes('/hidden/')).length).toBe(hiddenCalls);
 expect(w.get('section').attributes('data-hidden-index')).toBe('on');w.unmount();
});
it('清除解鎖後丟棄尚未回傳的 hidden manifest',async()=>{
 const {wrapper:w,store}=setup();await settle();let resolve:any;
 vi.stubGlobal('fetch',vi.fn(()=>new Promise(r=>{resolve=r;})));store.unlocked=true;await settle();store.lock();await settle();resolve({ok:true,json:async()=>({version:2,scope:'hidden',courses:hidden.map(course)})});await settle();expect(w.get('section').attributes('data-hidden-index')).toBe('off');expect(w.findAll('select[data-testid="cross-search-course"] option')).toHaveLength(2);w.unmount();
});

it.each([{version:1,scope:'hidden'},{version:2,scope:'public'}])('拒收錯誤隱藏索引宣告 %j 且保留公開搜尋',async declaration=>{
 const {wrapper:w,store,search,sent}=setup();await settle();
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({...declaration,courses:hidden.map(course)})})));
 store.unlocked=true;await settle();expect(w.get('section').attributes('data-hidden-index')).toBe('off');expect(w.find('[data-testid="cross-search-hidden-error"]').exists()).toBe(true);
 await search();expect(sent[0].targets.map((t:any)=>t.courseId)).toEqual(['public']);w.unmount();
});
