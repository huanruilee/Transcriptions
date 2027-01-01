import {config} from '@vue/test-utils';
import {createPinia} from 'pinia';
import {beforeEach} from 'vitest';
beforeEach(()=>{config.global.plugins=[createPinia()];});
import {describe,it,expect} from 'vitest';
import {paragraphRecord,buildShard,queryShard} from '../../src/utils/crossSearchCore.js';
import {SearchBudgetCache,planBatch} from '../../src/utils/searchBudget.js';

describe('Stage 8a structured index and hard budgets',()=>{
 it('removes whole notes before indexing, stores compact body and searchable fields',()=>{
  const record=paragraphRecord({sessionId:'01',sessionTitle:'標題因明',paragraph:{id:'p',start:2,heading:'科判正理',outline:'廣論科判',nodeIds:['n'],sentences:[{id:'s',start:2,text:'甲[旁註:秘密]無、自性😀乙'}]}});
  expect(record.originalText).toBe('甲無、自性😀乙');
  expect(record).not.toHaveProperty('offsets');
  const shard=buildShard({courseId:'c',records:[record]});
  expect(shard.version).toBe(2);
  expect(queryShard(shard,'秘密')).toEqual([]);
  expect(queryShard(shard,'因明',{field:'title'})).toHaveLength(1);
  expect(queryShard(shard,'正理',{field:'heading'})).toHaveLength(1);
  expect(queryShard(shard,'廣論',{field:'outline'})).toHaveLength(1);
  expect(queryShard(shard,'無自性',{sessionId:'02'})).toEqual([]);
  expect(queryShard(shard,'無自性',{nodeId:'n'})).toHaveLength(1);
  expect(queryShard(shard,'無自性',{nodeId:'missing'})).toEqual([]);
 });
 it('plans at most two shards and rejects oversized shards without silently skipping',()=>{
  const shards=Array.from({length:5},(_,i)=>({path:String(i),gzipBytes:2*1024*1024}));
  expect(planBatch(shards,0).targets).toHaveLength(2);
  expect(planBatch(shards,0).next).toBe(2);
  expect(()=>planBatch([{path:'bad',gzipBytes:5*1024*1024}],0)).toThrow();
 });
 it('evicts by both gzip bytes and entry count, uses access recency',()=>{
  const cache=new SearchBudgetCache();
  for(let i=0;i<4;i++)cache.set(String(i),{},2*1024*1024);
  cache.get('0');cache.set('4',{},2*1024*1024);
  expect(cache.get('1')).toBeUndefined();expect(cache.size).toBe(4);
  expect(cache.bytes).toBe(8*1024*1024);
  expect(()=>cache.set('bad',{},9*1024*1024)).toThrow();
 });
});

import {mount,flushPromises} from '@vue/test-utils';
import {vi,afterEach} from 'vitest';
import CrossSearchPanel from '../../src/components/CrossSearchPanel.vue';
import {searchNodes,nodesAtTime} from '../../src/utils/searchNodes.js';
import {sanitizeQuoteText} from '../../src/utils/citation';
afterEach(()=>{vi.unstubAllGlobals();});
it('IME composition and Enter never submit a query; filters clear and missing nodes degrade',async()=>{
 const sent:any[]=[];
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>({version:2,courses:[{courseId:'c',courseTitle:'c',sessionList:[{sessionId:'01'}],nodeList:[],shards:[]}]})}));
 vi.stubGlobal('Worker',class {postMessage(m:any){sent.push(m);}terminate(){}});
 const wrapper=mount(CrossSearchPanel);await flushPromises();
 const input=wrapper.get('input');await input.trigger('compositionstart');await input.setValue('緣起');await wrapper.get('form').trigger('submit');
 expect(sent.filter(m=>!m.cancel)).toHaveLength(0);
 await input.trigger('compositionend');await wrapper.get('form').trigger('submit');await flushPromises();expect(sent.filter(m=>!m.cancel)).toHaveLength(1);
 expect(wrapper.get('[aria-label="搜尋科判節點"]').attributes('disabled')).toBeDefined();
 await wrapper.get('[aria-label="搜尋課程範圍"]').setValue('c');await wrapper.get('button[type="button"]:not(.cross-search-close)').trigger('click');
 expect((wrapper.get('[aria-label="搜尋課程範圍"]').element as HTMLSelectElement).value).toBe('');wrapper.unmount();
});
it('indexes no note even when it spans sentences; Unicode highlight follows safe text',()=>{
 const r=paragraphRecord({sessionId:'01',paragraph:{start:0,sentences:[{id:'a',start:0,text:'甲[旁註:秘'},{id:'b',start:5,text:'密]無、自性'}]}});
 expect(r.originalText).toBe('甲無、自性');expect(r.sentences).toEqual([[0,0,'a'],[1,5,'b']]);
 for(const note of ['[疑:密]','【旁註：密】','［註：密］','[<b>疑:密</b>]','[疑:密']){
  const text='甲'+note;const safe=sanitizeQuoteText(text);
  expect(paragraphRecord({sessionId:'01',paragraph:{start:0,sentences:[{text}]}}).originalText).toBe(safe);
 }
});
it('node ranges preserve parents, infer sibling ends and never invent untimed nodes',()=>{
 const nodes=searchNodes({sections:[{id:'root',title:'根',sessionId:'01',start_time:0,children:[{title:'甲',sessionId:'01',start_time:2},{id:'b',title:'乙',sessionId:'01',start_time:5}]},{id:'untimed',title:'講次',sessionId:'01'}]},'01');
 expect(nodes).toHaveLength(3);expect(nodesAtTime(nodes,6).map(n=>n.title)).toEqual(['根','乙']);expect(new Set(nodes.map(n=>n.id)).size).toBe(3);
});
import {readBounded} from '../../src/utils/searchBudget.js';
it('rejects stream growth before parsing and accepts an exact bound',async()=>{
 const stream=()=>new ReadableStream({start(controller){controller.enqueue(new Uint8Array(3));controller.enqueue(new Uint8Array(3));controller.close();}});
 await expect(readBounded(stream(),5)).rejects.toThrow('預算');
 expect((await readBounded(stream(),6)).size).toBe(6);
});
import fs from 'node:fs';
it('new search UI and Stage 8a document contain no percentage glyph',()=>{
 for(const file of ['src/components/CrossSearchPanel.vue','src/composables/useCrossSearch.ts','docs/UX_STAGE8A.md'])expect(fs.readFileSync(file,'utf8')).not.toContain('%');
});
import {sessionSearchNodes} from '../../src/utils/searchNodes.js';
it('uses validated lecture projection just as the reader, rejects stale projection',()=>{
 const toc={sections:[{title:'課程節點',sessionId:'01',start_time:0}]};
 const document={qualityReview:{sourceDigest:'d',tocProjection:{sessionId:'01',sourceDigest:'d',nodes:[{title:'本講節點',sessionId:'01',timestamp:2}]}}};
 expect(sessionSearchNodes(toc,document,'01').map(n=>n.title)).toEqual(['本講節點']);
 document.qualityReview.tocProjection.sourceDigest='stale';
 expect(sessionSearchNodes(toc,document,'01').map(n=>n.title)).toEqual(['課程節點']);
});

import {SEARCH_BUDGET,expandedLimit} from '../../src/utils/searchBudget.js';
it('rejects untrusted expanded sizes independently of compressed size',()=>{
 expect(SEARCH_BUDGET.maxExpandedBytes).toBe(32*1024*1024);
 for(const bytes of [0,-1,NaN,Infinity,1.5,32*1024*1024+1])expect(()=>expandedLimit({bytes})).toThrow();
 expect(expandedLimit({bytes:1024})).toBe(1024);
});
it('partial status is announced directly and stale Worker replies cannot replace latest results',async()=>{
 let worker:any;const messages:any[]=[];
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>({version:2,courses:[]})}));
 vi.stubGlobal('Worker',class {onmessage:any;constructor(){worker=this;}postMessage(m:any){messages.push(m);}terminate(){}});
 const wrapper=mount(CrossSearchPanel);await flushPromises();
 await wrapper.get('input').setValue('甲');await wrapper.get('form').trigger('submit');await flushPromises();
 const old=messages.filter(m=>!m.cancel).at(-1).id;
 await wrapper.get('input').setValue('乙');await wrapper.get('form').trigger('submit');await flushPromises();
 const id=messages.filter(m=>!m.cancel).at(-1).id;
 worker.onmessage({data:{id,results:[{key:'new',snippet:{},tier:'初稿'}],total:1,next:2,complete:false}});await flushPromises();
 // P0-2：未搜完顯示批次進度，不宣稱「沒有找到」。
 expect(wrapper.get('[role="status"]').text()).toContain('已查 1/1 批、累計 1 段');
 expect(wrapper.get('[role="status"]').text()).not.toContain('沒有找到');
 expect(wrapper.get('.cross-search-continue').text()).toBe('繼續搜尋下一批');
 worker.onmessage({data:{id:old,results:[],total:900,complete:true}});await flushPromises();
 expect(wrapper.get('[role="status"]').text()).toContain('已查 1/1 批、累計 1 段');
 worker.onmessage({data:{id,results:[],total:0,complete:false}}); // New request below clears accumulated results.
 await wrapper.get('input').setValue('丙');await wrapper.get('form').trigger('submit');await flushPromises();
 worker.onmessage({data:{id:messages.filter(m=>!m.cancel).at(-1).id,results:[],total:0,complete:false}});await flushPromises();
 expect(wrapper.get('[role="status"]').text()).toContain('尚未搜尋完整範圍');
 expect(wrapper.get('[role="status"]').text()).not.toContain('沒有找到');
 // 搜完整範圍且零結果，才允許說「沒有找到」。
 worker.onmessage({data:{id:messages.filter(m=>!m.cancel).at(-1).id,results:[],total:0,complete:true}});await flushPromises();
 expect(wrapper.get('[role="status"]').text()).toContain('沒有找到');
 wrapper.unmount();
});

it('Worker refuses oversized manifest before fetching or allocating a decompression stream',async()=>{
 const postMessage=vi.fn(),fetch=vi.fn();
 const workerSelf:any={location:{origin:'http://localhost'},postMessage};
 vi.stubGlobal('self',workerSelf);vi.stubGlobal('fetch',fetch);
 await import('../../src/utils/searchWorker');
 await workerSelf.onmessage({data:{id:1,targets:[{bytes:SEARCH_BUDGET.maxExpandedBytes+1,gzipBytes:10}],start:0,term:'甲',filters:{},baseUrl:'/'}});
 expect(fetch).not.toHaveBeenCalled();expect(postMessage).toHaveBeenCalledWith({id:1,error:'索引解壓大小超出預算'});
});

it('yields between result batches and cancels an in-flight render when the query changes',async()=>{
 let worker:any;const messages:any[]=[];
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>({version:2,courses:[]})}));
 vi.stubGlobal('Worker',class {onmessage:any;constructor(){worker=this;}postMessage(m:any){messages.push(m);}terminate(){}});
 const wrapper=mount(CrossSearchPanel);await flushPromises();
 await wrapper.get('input').setValue('甲');await wrapper.get('form').trigger('submit');await flushPromises();
 const id=messages.filter(m=>!m.cancel).at(-1).id;
 const results=Array.from({length:92},(_,i)=>({key:String(i),snippet:{before:'正文'},tier:'初稿'}));
 const rendering=worker.onmessage({data:{id,results,total:92,next:2,complete:true}});
 await flushPromises();
 expect(wrapper.findAll('.cross-search-result').length).toBeGreaterThan(0);
 expect(wrapper.findAll('.cross-search-result').length).toBeLessThan(92);
 expect(wrapper.get('[data-testid="cross-search-submit"]').attributes('disabled')).toBeDefined();
 await wrapper.get('input').setValue('乙');await rendering;await flushPromises();
 expect(wrapper.findAll('.cross-search-result')).toHaveLength(0);
 await wrapper.get('form').trigger('submit');await flushPromises();
 await worker.onmessage({data:{id:messages.filter(m=>!m.cancel).at(-1).id,results,total:92,next:2,complete:true}});await flushPromises();
 expect(wrapper.findAll('.cross-search-result')).toHaveLength(92);
 expect(wrapper.get('[data-testid="cross-search-submit"]').attributes('disabled')).toBeUndefined();
 wrapper.unmount();
});

it.each(['course','field','unmount'])('cancels pending result rendering on %s',async(change)=>{
 let worker:any;const messages:any[]=[];
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>({version:2,courses:[{courseId:'c',sessionList:[],nodeList:[],shards:[]}]})}));
 vi.stubGlobal('Worker',class {onmessage:any;constructor(){worker=this;}postMessage(m:any){messages.push(m);}terminate(){}});
 const wrapper=mount(CrossSearchPanel);await flushPromises();
 await wrapper.get('input').setValue('甲');await wrapper.get('form').trigger('submit');await flushPromises();
 const results=Array.from({length:92},(_,i)=>({key:String(i),snippet:{before:'正文'},tier:'初稿'}));
 const rendering=worker.onmessage({data:{id:messages.filter(m=>!m.cancel).at(-1).id,results,total:92,next:2,complete:true}});
 await flushPromises();expect(wrapper.findAll('.cross-search-result').length).toBeLessThan(92);
 if(change==='unmount')wrapper.unmount();
 else await wrapper.get(change==='course'?'[aria-label="搜尋課程範圍"]':'[aria-label="搜尋欄位"]').setValue(change==='course'?'c':'title');
 await rendering;await flushPromises();
 if(change!=='unmount'){expect(wrapper.findAll('.cross-search-result')).toHaveLength(0);expect(wrapper.text()).not.toContain('共 92 段');wrapper.unmount();}
});

it('patches fresh Worker rows on refresh without discarding their keyed DOM',async()=>{
 let worker:any;const messages:any[]=[];
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>({version:2,courses:[]})}));
 vi.stubGlobal('Worker',class {onmessage:any;constructor(){worker=this;}postMessage(m:any){messages.push(m);}terminate(){}});
 const wrapper=mount(CrossSearchPanel);await flushPromises();
 await wrapper.get('input').setValue('甲');
 const rows=Array.from({length:92},(_,i)=>({key:String(i),url:'#old',snippet:{before:'舊正文'},tier:'初稿'}));
 async function reply(results:any[],complete=true){await worker.onmessage({data:{id:messages.filter(m=>!m.cancel).at(-1).id,results,total:results.length,next:2,complete}});await flushPromises();}
 await wrapper.get('form').trigger('submit');await flushPromises();await reply(rows);
 const first=wrapper.get('.cross-search-result').element;
 await wrapper.get('form').trigger('submit');await flushPromises();
 expect(wrapper.get('[data-testid="cross-search-submit"]').attributes('disabled')).toBeDefined();
 await reply(rows.map(row=>({...row,url:'#new',snippet:{before:'新正文'}})));
 expect(messages.filter(m=>!m.cancel)).toHaveLength(2);
 expect(wrapper.findAll('.cross-search-result')).toHaveLength(92);
 expect(wrapper.get('.cross-search-result').element).toBe(first);
 for(const row of wrapper.findAll('.cross-search-result')){expect(row.text()).toContain('新正文');expect(row.attributes('href')).toBe('#new');}
 await wrapper.get('form').trigger('submit');await flushPromises();await reply(rows,false);
 await wrapper.get('.cross-search-continue').trigger('click');await flushPromises();
 await reply(Array.from({length:20},(_,i)=>({...rows[0],key:String(92+i)})));
 expect(wrapper.findAll('.cross-search-result')).toHaveLength(100);
 await wrapper.get('form').trigger('submit');await flushPromises();await reply(rows.slice(0,3));
 expect(wrapper.findAll('.cross-search-result')).toHaveLength(3);
 await wrapper.get('form').trigger('submit');await flushPromises();await reply([]);
 expect(wrapper.findAll('.cross-search-result')).toHaveLength(0);
 wrapper.unmount();
});

it('does not rescan unchanged native filter options when the query updates',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>({version:2,courses:[{courseId:'c',sessionList:[{sessionId:'01',title:'講次'}],nodeList:[{id:'01:n',title:'節點'}],shards:[]}]})}));
 const wrapper=mount(CrossSearchPanel);await flushPromises();
 await wrapper.get('[aria-label="搜尋課程範圍"]').setValue('c');await flushPromises();
 const selects=['搜尋講次','搜尋科判節點'].map(label=>wrapper.get(`[aria-label="${label}"]`).element as HTMLSelectElement);
 const scans=selects.map(select=>vi.spyOn(select,'options','get'));
 await wrapper.get('input').setValue('新查詢');await flushPromises();
 for(const scan of scans)expect(scan).not.toHaveBeenCalled();
 wrapper.unmount();
});

it('slices large filter inventories, exposes every option and cancels stale course options',async()=>{
 const tasks:Array<()=>void>=[];
 vi.stubGlobal('MessageChannel',class {
  port1={onmessage:()=>{},close(){}};
  port2={postMessage:()=>tasks.push(()=>this.port1.onmessage()),close(){}};
 });
 async function drain(){while(tasks.length){tasks.shift()!();await flushPromises();}}
 const sessions=Array.from({length:219},(_,i)=>({sessionId:String(i),title:'講次'+i}));
 const nodes=Array.from({length:557},(_,i)=>({id:String(i)+':n',title:'節點'+i}));
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>({version:2,courses:[{courseId:'large',sessionList:sessions,nodeList:nodes,shards:[]},{courseId:'small',sessionList:[{sessionId:'only',title:'唯一講次'}],nodeList:[],shards:[]}]})}));
 const wrapper=mount(CrossSearchPanel);await flushPromises();
 const course=wrapper.get('[aria-label="搜尋課程範圍"]');
 let session=wrapper.get('[aria-label="搜尋講次"]'),node=wrapper.get('[aria-label="搜尋科判節點"]');
 const initialSession=session.element;
 await course.setValue('large');await flushPromises();
 session=wrapper.get('[aria-label="搜尋講次"]');node=wrapper.get('[aria-label="搜尋科判節點"]');
 expect(session.element).toBe(initialSession);
 expect(session.attributes('disabled')).toBeDefined();expect(node.attributes('disabled')).toBeDefined();
 const optionScans=[session,node].map(select=>vi.spyOn(select.element as HTMLSelectElement,'options','get'));
 await drain();
 for(const scan of optionScans)expect(scan).not.toHaveBeenCalled();
 session=wrapper.get('[aria-label="搜尋講次"]');node=wrapper.get('[aria-label="搜尋科判節點"]');
 expect(session.element).not.toBe(initialSession);
 expect(session.findAll('option')).toHaveLength(220);expect(node.findAll('option')).toHaveLength(558);
 await course.setValue('small');await flushPromises();
 await course.setValue('large');await flushPromises();await course.setValue('small');
 await drain();
 session=wrapper.get('[aria-label="搜尋講次"]');node=wrapper.get('[aria-label="搜尋科判節點"]');
 expect(session.findAll('option')).toHaveLength(2);expect(session.text()).toContain('唯一講次');expect(node.findAll('option')).toHaveLength(1);wrapper.unmount();
});
