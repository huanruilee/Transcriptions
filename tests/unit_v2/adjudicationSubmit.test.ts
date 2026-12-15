import {it,expect,vi,afterEach} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import fs from 'node:fs';
import AdjudicationPanel from '../../src/components/AdjudicationPanel.vue';
import {parseHealthResponse} from '../../src/composables/useSyncBackend';
const row:any={courseId:'c',sessionId:'07',sentenceId:'s',text:'樂壽',wrong:'樂壽',correct:'樂受',confidence:'unambiguous',start:10,end:15,expectedTextHash:'a'.repeat(64),offsets:[0],context:{before:'private annotation',after:''},source:'fixture'};
const button=(w:any,name:string)=>w.findAll('button').find((b:any)=>b.text()===name)!;
async function prepared(){const w=mount(AdjudicationPanel,{props:{candidates:[row],auditionStatus:''}});await w.get('input[placeholder="請填姓名"]').setValue('Lee');await button(w,'勾選項全改').trigger('click');await button(w,'產生事件 JSON').trigger('click');return w;}
afterEach(()=>vi.unstubAllGlobals());
it('accepts actual server health response',()=>expect(parseHealthResponse({status:'online',online:true})).toBe(true));
it('submits the exported snapshot unchanged, disables during flight and summarizes duplicate/rejected results',async()=>{
 let resolve:any;const pending=new Promise(r=>resolve=r);
 const fetch=vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({status:'online',online:true})}).mockReturnValueOnce(pending);
 vi.stubGlobal('fetch',fetch);const w=await prepared();const snapshot=JSON.parse(w.get('textarea').element.value);
 await button(w,'送交本機事件後端').trigger('click');await flushPromises();expect(button(w,'送交本機事件後端').attributes('disabled')).toBeDefined();
 expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual(snapshot);expect(fetch.mock.calls.every(c=>c[0].startsWith('http://127.0.0.1:9091/'))).toBe(true);
 expect(fetch.mock.calls[1][1].body).not.toContain('private annotation');
 resolve({ok:true,json:async()=>({success:true,results:[{eventId:snapshot[0].eventId,status:'applied'}],recomputeRequired:['rebuild']})});await flushPromises();
 expect(w.text()).toContain('已寫入本機工作區，尚未 commit/push，需檢視 git diff');expect(w.text()).toContain('applied 1');expect(w.text()).toContain('rebuild');
 fetch.mockResolvedValueOnce({ok:true,json:async()=>({status:'ok'})}).mockResolvedValueOnce({ok:true,json:async()=>({success:true,results:[{eventId:snapshot[0].eventId,status:'skipped-duplicate'}]})});
 await button(w,'送交本機事件後端').trigger('click');await flushPromises();expect(w.text()).toContain('skipped 1');expect(JSON.parse(fetch.mock.calls[3][1].body)).toEqual(snapshot);
 fetch.mockResolvedValueOnce({ok:true,json:async()=>({status:'ok'})}).mockResolvedValueOnce({ok:false,json:async()=>({success:false,results:[{eventId:snapshot[0].eventId,status:'rejected',reason:'hash mismatch'}]})});
 await button(w,'送交本機事件後端').trigger('click');await flushPromises();expect(w.text()).toContain('rejected 1');expect(w.text()).toContain('hash mismatch');expect(w.text()).not.toContain('已寫入本機工作區');
});
it('keeps export available and reports offline honestly',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new Error('offline')));const w=await prepared();await button(w,'送交本機事件後端').trigger('click');await flushPromises();expect(w.text()).toContain('本機事件後端不在線');expect(w.get('textarea').element.value).toContain('eventId');expect(w.text()).not.toContain('已寫入本機工作區');
});
it('new submission UI and utility contain no percentage or third party URLs',()=>{
 const utility=fs.readFileSync('src/utils/adjudicationSubmit.ts','utf8');expect(utility).not.toMatch(/https:\/\//);expect(utility).not.toContain('%');
});
