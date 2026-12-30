import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {sync,rewriteNotice,stats} from '../../scripts/disclosure_sync.mjs';
test('fixture: write/check/drift/idempotence and historical preservation',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'disclosure-')),course='courses/fixture',dir=path.join(root,course);fs.mkdirSync(path.join(dir,'sessions'),{recursive:true});
 const json=(f,d)=>fs.writeFileSync(path.join(dir,f),JSON.stringify(d,null,2)+'\n');
 try{json('course.json',{sessions:[{sessionId:'01'}]});json('sessions/session_01.json',{paragraphs:[{sentences:[{id:'s1',rawText:'原',text:'文',reviewNeeded:true}]}],qualityReview:{readerNotice:'全稿 99 句／88 段／77 句待核。前版66句待核，本輪解除 34 句。'}});fs.writeFileSync(path.join(dir,'PENDING_REVIEW.md'),'# fixture\n');
 assert.equal(sync({root,course}).length,3);sync({root,course,write:true});assert.deepEqual(sync({root,course}),[]);assert.deepEqual(sync({root,course,write:true}),[]);
 const session=JSON.parse(fs.readFileSync(path.join(dir,'sessions/session_01.json')));assert.equal(session.qualityReview.readerNotice,'全稿 1 句／1 段／1 句待核。前版66句待核，本輪解除 34 句。');assert.deepEqual(session._meta.disclosure.pendingIds,['s1']);
 fs.writeFileSync(path.join(dir,'PENDING_REVIEW.md'),fs.readFileSync(path.join(dir,'PENDING_REVIEW.md'),'utf8').replace('| 01 | 1 |','| 01 | 9 |'));assert.equal(sync({root,course}).length,1);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('historical transitions, subsets and other lecture citations remain verbatim',()=>{
 const text='待核 66→33；批次 5 句；他講 321 句；前版66句待核；基線 92 句待核；14→17 句。';assert.equal(rewriteNotice(text,{sentences:1,paragraphs:1,pending:1}),text);
});
test('stats rejects duplicate ids and missing rawText',()=>{for(const sentences of [[{id:'a'}],[{id:'a',rawText:''},{id:'a',rawText:''}]])assert.throws(()=>stats({paragraphs:[{sentences}]}));});
test('copyright remains exact in reader and exports without variants',()=>{
 const expected='版權屬原作者，此處僅自學參考用，禁止轉載。';for(const f of ['src/App.vue','src/utils/citation.ts','src/components/CopyrightNotice.vue']){const text=fs.readFileSync(f,'utf8');assert.ok(text.includes(expected));for(const line of text.match(/版權屬[^'"<\n]+/gu)??[])assert.equal(line,expected);}
});
import {invariant} from '../../scripts/ci_light_checks.mjs';
test('light invariant rejects per-id changes even when concatenation is conserved',()=>{
 const make=values=>({paragraphs:[{sentences:values.map(([id,rawText])=>({id,rawText}))}]});
 invariant(make([['a','x']]),make([['a','x']]));invariant(null,make([['new','raw']]));
 assert.throws(()=>invariant(make([['a','x'],['b','y']]),make([['a','xy'],['b','']])));
 assert.throws(()=>invariant(make([['a','x']]),make([['a','z']])));
});
import {spawnSync} from 'node:child_process';
test('CLI fixture exits nonzero on drift, preserves noncanonical JSON and rejects narrative edits',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'disclosure-cli-')),course='courses/fixture',dir=path.join(root,course);fs.mkdirSync(path.join(dir,'sessions'),{recursive:true});
 try{
 fs.writeFileSync(path.join(dir,'course.json'),'{"sessions":[{"sessionId":"01"}]}');
 const source='{"paragraphs":[{"sentences":[{"id":"s","rawText":"原","text":"文"}]}],"_meta":{ "note": "歷史 66→33" }}';fs.writeFileSync(path.join(dir,'sessions/session_01.json'),source);fs.writeFileSync(path.join(dir,'PENDING_REVIEW.md'),'# fixture\n');
 const cli=mode=>spawnSync(process.execPath,['scripts/disclosure_sync.mjs',mode,'--root',root,'--course',course],{encoding:'utf8'});
 assert.equal(cli('--check').status,1);assert.equal(cli('--write').status,0);assert.equal(cli('--check').status,0);assert.equal(cli('--write').status,0);
 assert.ok(fs.readFileSync(path.join(dir,'sessions/session_01.json'),'utf8').startsWith(source.slice(0,-3)));
 const f=path.join(dir,'sessions/session_01.json');fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace('"sentences": 1','"sentences": 7'));assert.equal(cli('--check').status,1);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
import {generate,DEFAULT_COURSE} from '../../scripts/disclosure_sync.mjs';
test('timestamp exemption is exact generator output, excludes body and arbitrary metadata',()=>{
 const read=f=>fs.readFileSync(f,'utf8'),expected=generate(read,DEFAULT_COURSE),file=`${DEFAULT_COURSE}/sessions/session_01.json`;
 assert.equal(expected.get(file),read(file));
 for(const mutate of [d=>{d.paragraphs[0].sentences[0].text+='。';},d=>{d._meta.arbitrary=true;},d=>{d.qualityReview.readerNotice+='宣稱已確認';}]){const d=JSON.parse(read(file));mutate(d);assert.notEqual(expected.get(file),JSON.stringify(d,null,2)+'\n');}
});
import {stripGenerated} from '../../scripts/disclosure_sync.mjs';
test('malformed and duplicate generated markers fail closed',()=>{
 for(const text of ['<!-- BEGIN GENERATED DISCLOSURE -->','<!-- BEGIN GENERATED DISCLOSURE --><!-- END GENERATED DISCLOSURE --><!-- BEGIN GENERATED DISCLOSURE --><!-- END GENERATED DISCLOSURE -->'])assert.throws(()=>stripGenerated(text));
});
test('noncanonical pendingIds growth and shrink survive CLI write/check',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'disclosure-array-')),course='courses/fixture',dir=path.join(root,course);fs.mkdirSync(path.join(dir,'sessions'),{recursive:true});
 try{
 fs.writeFileSync(path.join(dir,'course.json'),'{"sessions":[{"sessionId":"01"}]}');fs.writeFileSync(path.join(dir,'PENDING_REVIEW.md'),'# fixture\n');
 const file=path.join(dir,'sessions/session_01.json');
 const data={paragraphs:[{sentences:Array.from({length:40},(_,i)=>({id:`s${i}`,rawText:'原',text:'文',reviewNeeded:i<39}))}]};
 fs.writeFileSync(file,JSON.stringify(data));
 const cli=mode=>spawnSync(process.execPath,['scripts/disclosure_sync.mjs',mode,'--root',root,'--course',course],{encoding:'utf8'});
 assert.equal(cli('--write').status,0);
 for(const [index,value,count] of [[38,false,38],[38,true,39],[39,true,40]]){
 const d=JSON.parse(fs.readFileSync(file));d.paragraphs[0].sentences[index].reviewNeeded=value;fs.writeFileSync(file,JSON.stringify(d));
 assert.equal(cli('--check').status,1);assert.equal(cli('--write').status,0);assert.equal(cli('--check').status,0);
 const actual=JSON.parse(fs.readFileSync(file));assert.equal(actual._meta.disclosure.pendingIds.length,count);assert.deepEqual(actual._meta.disclosure,stats(actual));
 }
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('current notice count patterns and percentages stay coupled',()=>{
 const d={sentences:100,paragraphs:20,pending:10,pendingIds:['s1']};
 for(const [source,expected] of [
 ['讀者正文共 58 句、8 段','讀者正文共 100 句、20 段'],['現行待聽核 33 句（11.79%）','現行待聽核 10 句（10.00%）'],
 ['327 句／62 段／23 句待核（23/327，約 7.03%）','100 句／20 段／10 句待核（10/100，約 10.00%）'],
 ['即上列 33 句','即上列 10 句'],['不在上述 89 句待聽核內','不在上述 10 句待聽核內'],
 ['另有 7 句低密度轉寫未列入待聽核（見下），合計 96／293 句（32.76%）','另有 7 句低密度轉寫未列入待聽核（見下），合計 17／100 句（17.00%）'],
 ['最終正文 912 句','最終正文 100 句'],['自動重組（51 段、8 個段落小標回填）','自動重組（20 段、8 個段落小標回填）']
 ])assert.equal(rewriteNotice(source,d),expected);
});

import {patchJson,assertPendingNarrative} from '../../scripts/disclosure_sync.mjs';
test('patch post-condition fails closed on unsupported changes and insertion avoids isolated commas',()=>{
 assert.throws(()=>patchJson('{"a":1}',{a:undefined}),/post-condition/);
 const output=patchJson('{\n "note": "歷史"\n}',{note:'歷史',disclosure:{pending:1}});
 assert.ok(output.includes('"歷史",\n "disclosure"'));assert.ok(!/^\s*,\s*$/mu.test(output));
});
test('embedded pending narrative ids are hard-checked against SSOT',()=>{
 const d={pendingIds:['seg-01','seg-02']};assertPendingNarrative('待聽核句（2 句）：seg-01、seg-02。',d);
 for(const text of ['待聽核句（2 句）：。','待聽核句（2 句）：\n','待聽核句（2 句）：seg-01。','待聽核句（2 句）：seg-02、seg-01。','待聽核句（2 句）：seg-01、seg-01。'])assert.throws(()=>assertPendingNarrative(text,d),/SSOT/);
});

test('historical fraction snapshots and revision fields remain verbatim',()=>{
 const d={sentences:100,paragraphs:20,pending:10};const historical='歷史（23/327，約 7.03%）；原版 271 句／111 段；29＋1＋3＝33';assert.equal(rewriteNotice(historical,d),historical);
 const course='courses/fixture',files=new Map([[`${course}/course.json`,JSON.stringify({sessions:[{sessionId:'01'}]})],[`${course}/PENDING_REVIEW.md`,'# fixture'],[`${course}/sessions/session_01.json`,JSON.stringify({paragraphs:[{sentences:[{id:'s',rawText:'原'}]}],_meta:{revisions:[{scope:'最終正文 912 句'}]}})]]);
 assert.deepEqual(JSON.parse(generate(f=>files.get(f),course).get(`${course}/sessions/session_01.json`))._meta.revisions,[{scope:'最終正文 912 句'}]);
});
import {rewriteCourseNotice} from '../../scripts/disclosure_sync.mjs';
test('course lecture sections regenerate stale embedded lists from SSOT',()=>{
 const all=new Map([['01',{sentences:2,paragraphs:1,pending:2,pendingIds:['seg-01','seg-02']}]]);
 assert.equal(rewriteCourseNotice('第一講待聽核句（2 句）：seg-01。',all),'第一講待聽核句（2 句）：seg-01、seg-02。');
 assert.equal(rewriteCourseNotice('第一講待聽核句（2 句）：seg-01、seg-02。',all),'第一講待聽核句（2 句）：seg-01、seg-02。');
});

test('generator synchronizes course date from session without bumping session date',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'disclosure-date-')),course='courses/fixture',dir=path.join(root,course);
 try{
 fs.mkdirSync(path.join(dir,'sessions'),{recursive:true});
 const put=(f,v)=>fs.writeFileSync(path.join(dir,f),JSON.stringify(v,null,2)+'\n');
 put('course.json',{sessions:[{sessionId:'01',lastUpdated:'2026-12-16 00:00'}]});
 put('sessions/session_01.json',{lastUpdated:'2026-12-17 12:00',paragraphs:[{sentences:[{id:'s',rawText:'原',text:'文'}]}]});
 fs.writeFileSync(path.join(dir,'PENDING_REVIEW.md'),'# fixture\n');
 sync({root,course,write:true});
 assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'course.json'))).sessions[0].lastUpdated,'2026-12-17 12:00');
 assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'sessions/session_01.json'))).lastUpdated,'2026-12-17 12:00');
 assert.deepEqual(sync({root,course}),[]);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
import {PENDING_BEGIN,PENDING_END} from '../../scripts/disclosure_sync.mjs';
const pendingBlock=(text)=>{const a=text.indexOf(PENDING_BEGIN),b=text.indexOf(PENDING_END);return a<0||b<a?'':text.slice(a,b);};
const pendingCounts=(block)=>[...block.matchAll(/^### session_(\d+)（(\d+) 句）$/gmu)].map(m=>{const body=block.slice(m.index+m[0].length).split(/^### /mu)[0];return {id:m[1],heading:Number(m[2]),items:(body.match(/^\d+\. `/gmu)??[]).length};});
test('§A per-lecture pending lists are regenerated from session JSON and follow reviewNeeded',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'disclosure-pending-')),course='courses/fixture',dir=path.join(root,course);fs.mkdirSync(path.join(dir,'sessions'),{recursive:true});
 try{
 fs.writeFileSync(path.join(dir,'course.json'),JSON.stringify({sessions:[{sessionId:'01'}]},null,2)+'\n');
 const file=path.join(dir,'sessions/session_01.json');
 const session=()=>({paragraphs:[{sentences:[
  {id:'a',rawText:'原甲',text:'文甲',reviewNeeded:true,reviewNote:'註一'},
  {id:'b',rawText:'原乙',text:'文乙',reviewNeeded:false},
  {id:'c',rawText:'原丙',text:'文丙',reviewNeeded:true,start:1,end:2.5,reviewNote:'註二',uncertainty:'依據二'}]}]});
 fs.writeFileSync(file,JSON.stringify(session(),null,2)+'\n');
 const stale='# fixture\n\n# session_01：fixture\n\n## A. 句級待人工聽核（99 句）\n\n1. `stale` 舊清單項目。\n';
 fs.writeFileSync(path.join(dir,'PENDING_REVIEW.md'),stale);
 const cli=mode=>spawnSync(process.execPath,['scripts/disclosure_sync.mjs',mode,'--root',root,'--course',course],{encoding:'utf8'});
 assert.equal(cli('--write').status,0);
 const text=()=>fs.readFileSync(path.join(dir,'PENDING_REVIEW.md'),'utf8');
 assert.deepEqual(pendingCounts(pendingBlock(text())),[{id:'01',heading:2,items:2}]);
 const block=pendingBlock(text());
 assert.ok(block.includes('`a`')&&block.includes('`c`')&&!block.includes('`b`')&&!block.includes('stale'));
 assert.ok(block.includes('待核依據：依據二'));
 assert.equal(text().split(PENDING_BEGIN).length-1,1);
 const data=session();data.paragraphs[0].sentences[2].reviewNeeded=false;fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');
 assert.equal(cli('--check').status,1);assert.equal(cli('--write').status,0);
 assert.deepEqual(pendingCounts(pendingBlock(text())),[{id:'01',heading:1,items:1}]);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('committed §A heading count, item count and session JSON reviewNeeded agree for every lecture',()=>{
 const text=fs.readFileSync(`${DEFAULT_COURSE}/PENDING_REVIEW.md`,'utf8'),counts=pendingCounts(pendingBlock(text));
 assert.ok(counts.length>0);
 for(const {id,heading,items} of counts){
  const session=JSON.parse(fs.readFileSync(`${DEFAULT_COURSE}/sessions/session_${id}.json`,'utf8'));
  const actual=session.paragraphs.flatMap(p=>p.sentences).filter(s=>s.reviewNeeded===true).length;
  assert.equal(heading,actual,`session ${id} heading count`);
  assert.equal(items,actual,`session ${id} item count`);
 }
});
