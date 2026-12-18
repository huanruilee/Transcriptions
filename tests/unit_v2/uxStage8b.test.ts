import {describe,it,expect} from 'vitest';
import {deriveQaMarks,matchingMarks,paragraphSignature} from '../../src/utils/qaMarks.js';
const p=(id:string,start:number,end:number)=>({id,start,end,sentences:[{id:`sent-${id}`,text:'正文[旁註:秘密]。'}]});
const nodes=[{id:'q',sessionId:'01',paragraphId:'a',start_time:10,kind:'qa',title:'問答[旁註:秘密]',outlineSource:'ai-generated',reviewStatus:'pending-review'},{id:'m',sessionId:'01',paragraphId:'c',start_time:30,kind:'lecture',title:'正文'}];
describe('Stage 8b evidence-only marks',()=>{
 it('maps full paragraph intervals, keeps pre-anchor and boundary crossings unknown',()=>{
  const d=deriveQaMarks({nodes},[p('pre',0,9),p('a',10,19),p('b',20,31),p('c',30,40)],'01');
  expect(d.version).toBe(1);expect(d.marks.map((m:any)=>m.kind)).toEqual(['unknown','QA','unknown','MAIN']);
  expect(d.marks[1].source.sourceId).toBe('q');expect(d.marks[1].reviewStatus).toBe('pending-review');
  expect(JSON.stringify(d)).not.toMatch(/秘密|旁註/);
 });
 it('never infers QA from question text, headings or whole-session titles',()=>{
  expect(deriveQaMarks({nodes:[]},[{...p('a',0,9),heading:'問答',type:'qa'}],'01').marks[0].kind).toBe('unknown');
 });
 it('rejects missing paragraph anchors, duplicate times and drift',()=>{
  const ps=[p('a',10,19),p('c',30,40)];
  expect(deriveQaMarks({nodes:[{...nodes[0],paragraphId:'missing'}]},ps,'01').marks.every((m:any)=>m.kind==='unknown')).toBe(true);
  expect(deriveQaMarks({nodes:[nodes[0],{...nodes[1],start_time:10}]},ps,'01').marks.every((m:any)=>m.kind==='unknown')).toBe(true);
  const d=deriveQaMarks({nodes},ps,'01');expect(matchingMarks(d,ps)).toHaveLength(2);
  expect(matchingMarks(d,[{...ps[0],sentences:[{id:'sent-a',text:'修訂'}]},ps[1]])).toEqual([]);
  expect(matchingMarks({...d,version:2},ps)).toEqual([]);
 });
 it('is deterministic and ignores private annotation changes',()=>{
  const ps=[p('a',10,19),p('c',30,40)];expect(deriveQaMarks({nodes},ps,'01')).toEqual(deriveQaMarks({nodes},ps,'01'));
  expect(paragraphSignature(ps)).toBe(paragraphSignature(ps.map(p=>({...p,sentences:p.sentences.map(s=>({...s,text:s.text.replace('秘密','私密')}))}))));
 });

});

import {mount,flushPromises} from '@vue/test-utils';
import {ref,defineComponent} from 'vue';
import {vi,afterEach} from 'vitest';
import QaParagraphLabel from '../../src/components/QaParagraphLabel.vue';
import {useQaMarks} from '../../src/composables/useQaMarks';
import {generateQaMarks} from '../../scripts/qa_marks.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
afterEach(()=>vi.unstubAllGlobals());
it('labels QA and MAIN with disclosure and no private notes',()=>{
 const marks=deriveQaMarks({nodes},[p('a',10,19),p('c',30,40)],'01').marks;
 for(const mark of marks){
  const label=mount(QaParagraphLabel,{props:{mark}});
  expect(label.text()).toContain(mark.kind==='QA'?'QA 問答範圍':'MAIN 正文');
  expect(label.text()).toContain('AI 整理待閱校');expect(label.text()).not.toMatch(/秘密|旁註|%/);label.unmount();
 }
});
it('loads same-origin sidecar, filters known marks, and clears stale session data',async()=>{
 const paragraphs=ref([p('a',10,19),p('c',30,40)]),course=ref('course'),session=ref('01'),loading=ref(false);
 const payload={...deriveQaMarks({nodes},paragraphs.value,'01'),courseId:'course'};
 const fetcher=vi.fn().mockResolvedValue({ok:true,json:async()=>payload});vi.stubGlobal('fetch',fetcher);
 let result:any;const w=mount(defineComponent({setup(){result=useQaMarks(()=>course.value,()=>session.value,paragraphs,loading);return()=>null;}}));
 await flushPromises();expect(result.enabled.value).toBe(true);expect(result.mark('a').kind).toBe('QA');expect(result.mark('c').kind).toBe('MAIN');
 loading.value=true;expect(result.rows.value).toEqual([]);loading.value=false;
 paragraphs.value[0].sentences[0].text='drift';expect(result.enabled.value).toBe(false);expect(result.rows.value).toEqual([]);
 session.value='02';await flushPromises();expect(result.enabled.value).toBe(false);expect(fetcher.mock.calls[0][0]).toMatch(/^\/qa-marks\//);w.unmount();
});
it('builds repeatably, keeps missing-evidence sessions unknown and never rewrites inputs',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'qa-marks-'));
 try{
  const dir=path.join(root,'courses','fixture');fs.mkdirSync(path.join(dir,'sessions'),{recursive:true});
  fs.writeFileSync(path.join(dir,'course.json'),JSON.stringify({courseId:'fixture',sessions:[{sessionId:'01'},{sessionId:'02'}]}));
  fs.writeFileSync(path.join(dir,'toc.json'),JSON.stringify({nodes}));
  for(const id of ['01','02'])fs.writeFileSync(path.join(dir,'sessions',`session_${id}.json`),JSON.stringify({paragraphs:[p('a',10,19),p('c',30,40)]}));
  const before=fs.readFileSync(path.join(dir,'sessions','session_01.json'),'utf8');
  const a=await generateQaMarks(root),b=await generateQaMarks(root);expect([...a.assets]).toEqual([...b.assets]);
  expect(a.assets.get('fixture/01.json').marks[0].kind).toBe('QA');expect(a.assets.get('fixture/02.json').marks.every((m:any)=>m.kind==='unknown')).toBe(true);
  expect(JSON.stringify([...a.assets])).not.toMatch(/秘密|旁註/);expect(JSON.stringify(a.samples)).not.toMatch(/秘密|旁註/);
  expect(fs.readFileSync(path.join(dir,'sessions','session_01.json'),'utf8')).toBe(before);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
it('never serializes free source metadata or private notes from identifiers',()=>{
 const d=deriveQaMarks({nodes:[{...nodes[0],id:'q[旁註:秘密]',outlineSource:'private[旁註:秘密]',reviewStatus:'private[旁註:秘密]'}]},[p('a',10,19)],'01');
 expect(JSON.stringify(d)).not.toMatch(/秘密|旁註|private/);
});
it('rejects stale source anchors even when body geometry is unchanged',()=>{
 const ps=[p('a',10,19),p('c',30,40)],data=deriveQaMarks({nodes},ps,'01');
 expect(matchingMarks(data,ps,{nodes},'01')).toHaveLength(2);
 expect(matchingMarks(data,ps,{nodes:[{...nodes[0],kind:'lecture'},nodes[1]]},'01')).toEqual([]);
});
it('fails closed for malformed mark rows',()=>{
 const ps=[p('a',10,19)],data=deriveQaMarks({nodes},ps,'01');expect(matchingMarks({...data,marks:[null]},ps)).toEqual([]);
});
