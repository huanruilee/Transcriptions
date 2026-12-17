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
 assert.ok(fs.readFileSync(path.join(dir,'sessions/session_01.json'),'utf8').startsWith(source.slice(0,-2)));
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
