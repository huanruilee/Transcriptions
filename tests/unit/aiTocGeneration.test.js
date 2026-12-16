import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {validateNodes, makeSection, syncHeadings, checkCourse} from '../../scripts/generate_ai_toc.mjs';
const meta={sessionId:'01',title:'開示',durationSec:1800};
function fixture(){return {paragraphs:[0,600,1200].map((start,i)=>({id:`p-${i}`,start,end:start+100,heading:null,sentences:[{id:`s-${i}`,start,text:'佛法修行'.repeat(15),rawText:'原文'}]})),contentOverview:{mainPoints:[{evidence:[{sentenceId:'s-1'}]}]}};}
const nodes=()=>[0,1,2].map(i=>({paragraphId:`p-${i}`,title:'修行次第',kind:'lecture'}));
test('valid density and coverage',()=>assert.equal(validateNodes(nodes(),fixture(),meta).passed,true));
for(const [name,change,pattern] of [
 ['density',n=>n.pop(),/density|count/],['duplicate',n=>n[1].paragraphId='p-0',/duplicate/],
 ['first',n=>n.shift(),/first/],['title',n=>n[0].title='長'.repeat(19),/title/],
 ['qa',n=>n[0].kind='qa',/qa/],['simplified',n=>n[0].title='学习',/simplified/],
]) test(name,()=>{let n=nodes();change(n);assert.match(validateNodes(n,fixture(),meta).errors.join(' '),pattern)});
test('spacing and short transition',()=>{let s=fixture();s.paragraphs[1].start=80;s.paragraphs[1].end=81;s.paragraphs[1].sentences[0].text='短';assert.match(validateNodes(nodes(),s,meta).errors.join(' '),/gap/);assert.match(validateNodes(nodes(),s,meta).errors.join(' '),/transition/)});
test('mainPoints before first fails, missing warns',()=>{let s=fixture();s.paragraphs[0].start=100;s.contentOverview.mainPoints=[{evidence:[{sentenceId:'s-0'}]}];assert.match(validateNodes(nodes(),s,meta).errors.join(' '),/coverage/);s.contentOverview.mainPoints=[{evidence:[{sentenceId:'missing'}]}];assert.ok(validateNodes(nodes(),s,meta).warnings.some(w=>w.includes('evidence')))});
test('short lecture permits one node near end',()=>{let s=fixture();s.paragraphs[0].start=390;s.contentOverview.mainPoints=[];assert.equal(validateNodes(nodes().slice(0,1),s,{...meta,durationSec:4000}).passed,false);s.paragraphs[0].start=35;assert.equal(validateNodes(nodes().slice(0,1),s,{...meta,durationSec:400}).passed,true)});
test('contract and heading/text protection',()=>{let s=fixture(),n=nodes(),section=makeSection(n,s,meta);assert.equal(section.children[0].id,'s01-k1');assert.ok(!JSON.stringify(section).includes('end_time'));let updated=syncHeadings(s,section);assert.equal(updated.paragraphs[0].heading,n[0].title);assert.deepEqual(updated.paragraphs.map(p=>p.sentences),s.paragraphs.map(p=>p.sentences))});
test('real course matches current session membership, display order and digests',()=>{const dir='courses/20261129-朝聖正行開示';const course=JSON.parse(fs.readFileSync(`${dir}/course.json`));const toc=JSON.parse(fs.readFileSync(`${dir}/toc.json`));assert.equal(toc.sections.length,course.sessions.length);assert.deepEqual(toc.sections.map(s=>s.sessionId),[...course.sessions].sort((a,b)=>(a.displayOrder??parseInt(a.sessionId,10))-(b.displayOrder??parseInt(b.sessionId,10))).map(s=>s.sessionId));assert.deepEqual(checkCourse(dir),[])});
test('explicit start mismatch, forbidden end and long gaps',()=>{let n=nodes();n[0].start_time=3;n[0].end_time=9;assert.match(validateNodes(n,fixture(),meta).errors.join(' '),/start_time mismatch/);assert.match(validateNodes(n,fixture(),meta).errors.join(' '),/end_time/);let s=fixture();s.paragraphs[2].start=1750;assert.match(validateNodes(nodes(),s,meta).errors.join(' '),/duration-60/);s.paragraphs[1].start=1600;assert.match(validateNodes(nodes(),s,meta).errors.join(' '),/gap/)});
test('QA length and lecture prefix',()=>{let n=nodes();n[0]={...n[0],kind:'qa',title:'問答：'+ '長'.repeat(13)};assert.match(validateNodes(n,fixture(),meta).errors.join(' '),/qa/);n[0]={...n[0],kind:'lecture',title:'問答：修行'};assert.match(validateNodes(n,fixture(),meta).errors.join(' '),/lecture/)});
test('digest references only advance when matching old',()=>{let s=fixture();s.contentOverview.sourceDigest='old';s.contentOverview.review={sourceDigest:'old',untouched:true};s.qualityReview={tocProjection:{sourceDigest:'other'}};let out=syncHeadings(s,makeSection(nodes(),s,meta));assert.equal(out.contentOverview.review.sourceDigest,out.contentOverview.sourceDigest);assert.equal(out.qualityReview.tocProjection.sourceDigest,'other');assert.equal(out.contentOverview.review.untouched,true)});
test('missing heading fields remain absent unless selected',()=>{let s=fixture();s.paragraphs.push({id:'unused',start:1700,end:1720,sentences:[]});let out=syncHeadings(s,makeSection(nodes(),s,meta));assert.equal(Object.hasOwn(out.paragraphs.at(-1),'heading'),false)});
test('QA sessions permit 15 nodes while lecture limit is 14',()=>{const s={paragraphs:Array.from({length:15},(_,i)=>({id:`p-${i}`,start:i*500,end:i*500+50,sentences:[{id:`s-${i}`,start:i*500,text:'修行'.repeat(25)}]}))};const n=s.paragraphs.map(p=>({paragraphId:p.id,title:'問答：修行次第',kind:'qa'}));assert.equal(validateNodes(n,s,{...meta,title:'第十次問答',durationSec:7500}).passed,true);assert.match(validateNodes(n,s,{...meta,durationSec:7500}).errors.join(' '),/count/)});
test('tail upper bound and initial coverage',()=>{let s=fixture();assert.match(validateNodes(nodes(),s,{...meta,durationSec:4000}).errors.join(' '),/tail gap/);s.paragraphs[0].start=181;assert.match(validateNodes(nodes(),s,meta).errors.join(' '),/first/)});
test('selected paragraph gains heading; unselected existing is cleared',()=>{let s=fixture();delete s.paragraphs[0].heading;s.paragraphs.push({id:'unused',heading:'舊標題',start:1700,end:1750,sentences:[]});const out=syncHeadings(s,makeSection(nodes(),s,meta));assert.equal(out.paragraphs[0].heading,'修行次第');assert.equal(out.paragraphs.at(-1).heading,null)});

test('canonical course refuses execution without calling MiniMax',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ai-toc-canonical-'));
 try{fs.writeFileSync(path.join(dir,'course.json'),JSON.stringify({courseId:'protected',sessions:[]}));fs.writeFileSync(path.join(dir,'toc.json'),JSON.stringify({outlineSource:'canonical',sections:[]}));
 const result=spawnSync(process.execPath,['scripts/generate_ai_toc.mjs','--course',dir],{encoding:'utf8'});assert.equal(result.status,1);assert.match(result.stderr,/canonical toc is protected/);assert.equal(fs.readdirSync(dir).length,2);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('check detects id, heading, digest, and end_time tampering locally',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ai-toc-check-'));const write=(p,v)=>fs.writeFileSync(path.join(dir,p),JSON.stringify(v));
 try{fs.mkdirSync(path.join(dir,'sessions'));const s=fixture(),section=makeSection(nodes(),s,meta);const synced=syncHeadings(s,section);const toc={courseId:'fixture',courseTitle:'測試',outlineSource:'ai-generated',reviewStatus:'pending-review',generatedBy:'MiniMax-M3',sections:[section]};
 write('course.json',{courseId:'fixture',title:'測試',sessions:[meta]});write('toc.json',toc);write('sessions/session_01.json',synced);assert.deepEqual(checkCourse(dir),[]);
 const saved=synced.lastUpdated;synced.lastUpdated='2000-01-01 00:00';write('sessions/session_01.json',synced);assert.deepEqual(checkCourse(dir),[]);
 synced.lastUpdated='invalid';write('sessions/session_01.json',synced);assert.match(checkCourse(dir).join(' '),/invalid lastUpdated/);
 synced.lastUpdated=saved;write('sessions/session_01.json',synced);
 section.children[0].id='wrong';section.end_time=1800;write('toc.json',toc);assert.match(checkCourse(dir).join(' '),/contract mismatch/);assert.match(checkCourse(dir).join(' '),/end_time/);
 delete section.end_time;section.children[0].id='s01-k1';write('toc.json',toc);synced.paragraphs[0].heading='舊標題';synced.contentOverview.sourceDigest='stale';write('sessions/session_01.json',synced);assert.match(checkCourse(dir).join(' '),/heading\/digest mismatch/);assert.match(checkCourse(dir).join(' '),/digest missing\/stale/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('short lecture explicitly exempts the 60-second tail minimum',()=>{const s=fixture();s.contentOverview.mainPoints=[];assert.equal(validateNodes(nodes().slice(0,1),s,{...meta,durationSec:50}).passed,true)});
test('title limit counts Unicode code points, not UTF-16 units',()=>{const n=nodes();n[0].title='𠀀'.repeat(18);assert.equal(validateNodes(n,fixture(),meta).passed,true);n[0].title+='𠀀';assert.match(validateNodes(n,fixture(),meta).errors.join(' '),/title length/)});

test('session JSON format detection preserves supported bytes',async()=>{
 const {detectJsonFormat,serializeJson}=await import('../../scripts/generate_ai_toc.mjs');
 for(const indent of [1,2,4,0])for(const newline of ['', '\n']){
  const data=fixture(),raw=JSON.stringify(data,null,indent)+newline;
  const format=detectJsonFormat(raw,data);assert.equal(format.fallback,false);assert.equal(serializeJson(data,format),raw);
 }
 assert.equal(detectJsonFormat(' {"a":1}',{a:1}).fallback,true);
});
test('mixed provenance aggregation and check contract',async()=>{
 const {aggregateGeneratedBy}=await import('../../scripts/generate_ai_toc.mjs');
 assert.equal(aggregateGeneratedBy([{generatedBy:'MiniMax-M3'},{generatedBy:'Codex'},{generatedBy:'MiniMax-M3'}]),'MiniMax-M3; Codex');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ai-toc-provenance-'));
 try{fs.mkdirSync(path.join(dir,'sessions'));const section=makeSection(nodes(),fixture(),meta,'Codex');
 const toc={courseId:'fixture',courseTitle:'測試',outlineSource:'ai-generated',reviewStatus:'pending-review',generatedBy:'Codex',sections:[section]};
 for(const [file,data] of [['course.json',{courseId:'fixture',title:'測試',sessions:[meta]}],['toc.json',toc],['sessions/session_01.json',syncHeadings(fixture(),section)]])fs.writeFileSync(path.join(dir,file),JSON.stringify(data));
 assert.deepEqual(checkCourse(dir),[]);toc.generatedBy='MiniMax-M3';fs.writeFileSync(path.join(dir,'toc.json'),JSON.stringify(toc));assert.match(checkCourse(dir).join(' '),/root contract/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('invalid candidate refuses all writes without network',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ai-toc-candidate-'));
 try{fs.mkdirSync(path.join(dir,'sessions'));fs.mkdirSync(path.join(dir,'candidates'));
 for(const [file,data] of [['course.json',{courseId:'fixture',sessions:[meta]}],['toc.json',{sections:[]}],['sessions/session_01.json',fixture()],['candidates/session_01.candidate.json',{generatedBy:'Codex',nodes:[]}]])fs.writeFileSync(path.join(dir,file),JSON.stringify(data));
 const before=fs.readFileSync(path.join(dir,'sessions/session_01.json'),'utf8');
 const r=spawnSync(process.execPath,['scripts/generate_ai_toc.mjs','--course',dir,'--apply-candidates',path.join(dir,'candidates')],{encoding:'utf8',timeout:3000});
 assert.equal(r.status,1);assert.match(r.stderr,/count/);assert.equal(fs.readFileSync(path.join(dir,'sessions/session_01.json'),'utf8'),before);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('candidate preflight rejects a later invalid session before writing an earlier valid one',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ai-toc-batch-'));
 try{
  fs.mkdirSync(path.join(dir,'sessions'));fs.mkdirSync(path.join(dir,'candidates'));
  const metas=[meta,{...meta,sessionId:'02'}];
  const put=(file,data)=>fs.writeFileSync(path.join(dir,file),JSON.stringify(data));
  put('course.json',{courseId:'fixture',sessions:metas});put('toc.json',{sections:[]});
  for(const m of metas){put(`sessions/session_${m.sessionId}.json`,fixture());put(`candidates/session_${m.sessionId}.candidate.json`,{generatedBy:'Codex',nodes:m.sessionId==='01'?nodes():[]});}
  const before=fs.readFileSync(path.join(dir,'sessions/session_01.json'),'utf8'),tocBefore=fs.readFileSync(path.join(dir,'toc.json'),'utf8');
  const result=spawnSync(process.execPath,['scripts/generate_ai_toc.mjs','--course',dir,'--apply-candidates',path.join(dir,'candidates')],{encoding:'utf8',timeout:3000});
  assert.equal(result.status,1);assert.match(result.stderr,/session_02.candidate.json.*count/);
  assert.equal(fs.readFileSync(path.join(dir,'sessions/session_01.json'),'utf8'),before);assert.equal(fs.readFileSync(path.join(dir,'toc.json'),'utf8'),tocBefore);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('token preserving mixed JSON only replaces heading/digest tokens',async()=>{
 const {serializeSession}=await import('../../scripts/generate_ai_toc.mjs');
 const raw=String.raw`{
 "paragraphs": [{"id":"p-0","start":1.50,"heading":null,"sentences":[{"text":"quote: \"heading\": null; slash \\ and \u4f5b"}]}],
 "contentOverview": {"sourceDigest":"old","review":{"sourceDigest":"old"}},
 "qualityReview":{"tocProjection":{"sourceDigest":"different"}}
}`+'\n';
 const updated=JSON.parse(raw);updated.paragraphs[0].heading='新"標題';updated.contentOverview.sourceDigest='new';updated.contentOverview.review.sourceDigest='new';
 assert.equal(serializeSession(raw,updated),raw.replace('"heading":null','"heading":'+JSON.stringify('新"標題')).replaceAll('"sourceDigest":"old"','"sourceDigest":"new"'));
 const bad=structuredClone(updated);bad.paragraphs[0].start=2;assert.throws(()=>serializeSession(raw,bad),/unauthorized/);
});
test('token preserving inserts missing heading using neighboring key order',async()=>{
 const {serializeSession}=await import('../../scripts/generate_ai_toc.mjs');
 const raw='{\n "paragraphs": [{"id":"a","heading":null,"sentences":[]}, {"id":"b","sentences":[],"start":1.50}]\n}\n';
 const updated=JSON.parse(raw);updated.paragraphs[1].heading='新增';
 const out=serializeSession(raw,updated);
 assert.equal(out,raw.replace('"id":"b","sentences"','"id":"b","heading": "新增","sentences"'));
 assert.deepEqual(JSON.parse(out),updated);
});
test('token preserving replaces all digest paths while retaining nested decoys',async()=>{
 const {serializeSession}=await import('../../scripts/generate_ai_toc.mjs');
 const raw=' {"paragraphs":[{}],"contentOverview":{"sourceDigest":"old","review":{"sourceDigest":"old"}},"qualityReview":{"tocProjection":{"sourceDigest":"old"}},"decoy":{"heading":null,"sourceDigest":"old"}}';
 const updated=JSON.parse(raw);updated.paragraphs[0].heading='新增';
 updated.contentOverview.sourceDigest=updated.contentOverview.review.sourceDigest=updated.qualityReview.tocProjection.sourceDigest='new';
 const result=serializeSession(raw,updated);
 assert.equal(result,raw.replace('[{}]','[{"heading": "新增"}]').replace('"sourceDigest":"old"','"sourceDigest":"new"').replace('"review":{"sourceDigest":"old"','"review":{"sourceDigest":"new"').replace('"tocProjection":{"sourceDigest":"old"','"tocProjection":{"sourceDigest":"new"'));
 const bad=structuredClone(updated);bad.decoy.heading='forbidden';assert.throws(()=>serializeSession(raw,bad),/unauthorized/);
 assert.throws(()=>serializeSession('{bad',updated),SyntaxError);
});

 test('display order is numeric, supports fractions and does not mutate metadata',async()=>{
 const {orderedSessions}=await import('../../scripts/generate_ai_toc.mjs');
 const input=[{sessionId:'11'},{sessionId:'24',displayOrder:15.5},{sessionId:'10'},{sessionId:'23',displayOrder:10.5},{sessionId:'16'},{sessionId:'15'},{sessionId:'02',displayOrder:0}];
 const before=structuredClone(input);assert.deepEqual(orderedSessions(input).map(s=>s.sessionId),['02','10','23','11','15','24','16']);assert.deepEqual(input,before);
 });
 test('report compaction strips history nodes recursively and retains provenance and note',async()=>{
 const {compactReport}=await import('../../scripts/generate_ai_toc.mjs');
 const attempt={attempt:1,passed:false,errors:['quota'],warnings:[],nodeCount:3,model:'MiniMax-M3',nodes:nodes()};
 const input={note:'quota fallback',generatedBy:'MiniMax-M3; Codex',sessions:{'01':{generatedBy:'Codex',history:[attempt]}},previousFailedRuns:[{sessions:{'01':{history:[attempt]}}}]};
 const out=compactReport(input);assert.equal(JSON.stringify(out).includes('paragraphId'),false);assert.equal(out.note,input.note);assert.equal(out.generatedBy,input.generatedBy);assert.equal(out.sessions['01'].generatedBy,'Codex');
 const {nodes:removed,...expected}=attempt;assert.deepEqual(out.sessions['01'].history[0],expected);assert.deepEqual(out.previousFailedRuns[0].sessions['01'].history[0],expected);assert.ok(input.sessions['01'].history[0].nodes);
 });

test('report serialization is lossless after compaction and bounded for archived runs',async()=>{
 const {serializeReport,compactReport}=await import('../../scripts/generate_ai_toc.mjs');
 const history=[{attempt:1,passed:false,errors:['quota'],warnings:[],nodeCount:0,model:'MiniMax-M3',nodes:nodes()}];
 const sessions=Object.fromEntries(Array.from({length:24},(_,i)=>[String(i),{status:'failed',history}]));
 const report={note:'quota fallback',sessions,previousFailedRuns:Array.from({length:5},()=>({sessions}))};
 const text=serializeReport(report);assert.deepEqual(JSON.parse(text),compactReport(report));assert.ok(text.split('\n').length<1000);assert.equal(serializeReport(JSON.parse(text)),text);
});

 test('heading sync bumps Taipei lastUpdated and preserves source fingerprint',async()=>{
 const {fingerprint,taipeiTimestamp}=await import('../../scripts/generate_ai_toc.mjs');
 const s=fixture();s.lastUpdated='2020-01-01 00:00';const m={...meta,lastUpdated:s.lastUpdated};
 const stamp=taipeiTimestamp(new Date('2026-12-15T00:03:00Z'));
 assert.equal(stamp,'2026-12-15 08:03');
 const out=syncHeadings(s,makeSection(nodes(),s,m),stamp);
 assert.equal(out.lastUpdated,stamp);assert.equal(s.lastUpdated,'2020-01-01 00:00');
 assert.equal(fingerprint(s,m),fingerprint(out,{...m,lastUpdated:stamp}));
 out.paragraphs[0].sentences[0].text+='變更';assert.notEqual(fingerprint(s,m),fingerprint(out,m));
 });
 test('mixed token serialization replaces only top-level lastUpdated',async()=>{
 const {serializeSession}=await import('../../scripts/generate_ai_toc.mjs');
 const raw=' {"lastUpdated":"2020-01-01 00:00", "paragraphs":[],"decoy":{"lastUpdated":"keep"},"number":1.50}';
 const out=JSON.parse(raw);out.lastUpdated='2026-12-15 08:03';
 assert.equal(serializeSession(raw,out),raw.replace('2020-01-01 00:00',out.lastUpdated));
 });

test('course timestamp serialization retains all unrelated tokens',async()=>{
 const {serializeCourse}=await import('../../scripts/generate_ai_toc.mjs');
 const raw=' {"updatedAt":"old", "lastCorrectionDate":"old", "sessions":[{"sessionId":"01","lastUpdated":"old","durationSec":1.50}]}';
 const out=JSON.parse(raw);out.updatedAt=out.sessions[0].lastUpdated='2026-12-15 08:03';out.lastCorrectionDate='2026-12-15';
 assert.equal(serializeCourse(raw,out),raw.replace('"updatedAt":"old"','"updatedAt":"2026-12-15 08:03"').replace('"lastCorrectionDate":"old"','"lastCorrectionDate":"2026-12-15"').replace('"lastUpdated":"old"','"lastUpdated":"2026-12-15 08:03"'));
 out.sessions[0].durationSec=2;assert.throws(()=>serializeCourse(raw,out),/unauthorized/);
});

// Lee's six-rule kepan authorization: allow 13-14 nodes without merging distinct topics.
test('lecture permits 13 and 14 nodes but still rejects 15; QA remains capped at 15',()=>{
 const s={paragraphs:Array.from({length:16},(_,i)=>({id:`p-${i}`,start:i*500,end:i*500+100,sentences:[{id:`s-${i}`,start:i*500,text:'修行'.repeat(25)}]}))};
 const n=s.paragraphs.map(p=>({paragraphId:p.id,title:'修行次第',kind:'lecture'}));
 for(const count of [13,14])assert.equal(validateNodes(n.slice(0,count),s,{...meta,durationSec:count*500}).passed,true);
 assert.match(validateNodes(n.slice(0,15),s,{...meta,durationSec:7500}).errors.join(' '),/count/);
 assert.equal(validateNodes(n.slice(0,15),s,{...meta,title:'第十次問答',durationSec:7500}).passed,true);
 assert.match(validateNodes(n,s,{...meta,title:'第十次問答',durationSec:8000}).errors.join(' '),/count/);
});

// Independent questions must not be merged solely to satisfy average density.
test('QA-majority sessions permit bounded 360..420 density without weakening other gates',()=>{
 const s={paragraphs:Array.from({length:11},(_,i)=>({id:`p-${i}`,start:i*390,end:i*390+100,sentences:[{id:`s-${i}`,start:i*390,text:'修行'.repeat(25)}]}))};
 const n=s.paragraphs.map((p,i)=>({paragraphId:p.id,title:i<8?'問答：修行次第':'修行次第',kind:i<8?'qa':'lecture'}));
 const m={...meta,title:'第五次問答',durationSec:4365};
 assert.equal(validateNodes(n,s,m).passed,true);
 assert.ok(validateNodes(n,s,m).warnings.some(w=>w.includes('QA density exception')));
 assert.match(validateNodes(n,s,{...m,title:'開示'}).errors.join(' '),/density/);
 const fewQA=structuredClone(n);fewQA[0]={...fewQA[0],title:'修行次第',kind:'lecture'};
 assert.match(validateNodes(fewQA,s,m).errors.join(' '),/density/);
 assert.match(validateNodes(n,s,{...m,durationSec:3959}).errors.join(' '),/density/);
 const bad=structuredClone(s);bad.paragraphs[1].start=80;
 assert.match(validateNodes(n,bad,m).errors.join(' '),/gap/);
 const badTitle=structuredClone(n);badTitle[0].title='問答：'+'長'.repeat(13);
 assert.match(validateNodes(badTitle,s,m).errors.join(' '),/qa title/);
});

// Independently verified s14 questions at 3698.55 / 3761.87 must stay separate.
test('explicit next-question invitation permits bounded QA spacing without weakening other gates',()=>{
 const s=fixture();s.paragraphs[2].start=663.32;s.paragraphs[2].end=763.32;
 s.paragraphs[2].sentences[0].start=663.32;
 s.paragraphs[2].sentences[0].text='來，請說。當我做抉擇時，怎麼知道決定是否正確？'+'修行'.repeat(20);
 const n=nodes().map(x=>({...x,title:'問答：修行抉擇',kind:'qa'}));
 const m={...meta,title:'第七次問答'};
 const gate=validateNodes(n,s,m);
 assert.equal(gate.passed,true);
 assert.ok(gate.warnings.some(w=>w.includes('QA spacing exception')));
 assert.match(validateNodes(n,s,meta).errors.join(' '),/gap/);
 for(const index of [1,2]){
  const lecture=structuredClone(n);lecture[index]={...lecture[index],kind:'lecture',title:'修行抉擇'};
  assert.match(validateNodes(lecture,s,m).errors.join(' '),/gap/);
 }
 const noInvitation=structuredClone(s);noInvitation.paragraphs[2].sentences[0].text='繼續同一問題。'+'修行'.repeat(30);
 assert.match(validateNodes(n,noInvitation,m).errors.join(' '),/gap/);
 for(const start of [659.99,600,599,2101]){
  const bad=structuredClone(s);bad.paragraphs[2].start=start;
  assert.match(validateNodes(n,bad,m).errors.join(' '),/gap/);
 }
 const short=structuredClone(s);short.paragraphs[2].end=664;short.paragraphs[2].sentences[0].text='來，請說。';
 assert.match(validateNodes(n,short,m).errors.join(' '),/transition/);
 const badTitle=structuredClone(n);badTitle[2].title='問答：'+'長'.repeat(13);
 assert.match(validateNodes(badTitle,s,m).errors.join(' '),/qa title/);
});
