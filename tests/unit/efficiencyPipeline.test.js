import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {validateSession,runPipeline} from '../../scripts/transcript_pipeline.mjs';
const fixture=()=>JSON.parse(fs.readFileSync('tests/fixtures/efficiency/sessions.json'));
test('synthetic validation summary is exact',()=>{
 const s=fixture()['01'];
 assert.deepEqual(validateSession(s,s,'session_01.json'),{checks:[{name:'structure',pass:true},{name:'rawText',pass:true},{name:'sentenceId',pass:true},{name:'disclosure',pass:true}],counts:{sentences:1,reviewNeeded:1,reviewRatio:1},errors:[]});
});
for(const [name,mutate] of [['raw',s=>s.paragraphs[0].sentences[0].rawText+='改'],['id',s=>s.paragraphs[0].sentences.push({...s.paragraphs[0].sentences[0]})],['reference',s=>s.contentOverview={mainPoints:[{evidence:[{sentenceId:'absent'}]}]}],['disclosure',s=>s.qualityReview=null]])test(`invalid ${name} fails`,()=>{const s=fixture()['01'],b=structuredClone(s);mutate(s);assert.ok(validateSession(s,b,'x').errors.length);});
test('finalize validation failure leaves no partial outputs; batch never writes',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'eff-pipeline-'));
 try{
 const sessions=fixture();sessions['02'].paragraphs[0].sentences[0].rawText=null;
 const out=path.join(root,'out');const r=runPipeline({mode:'finalize',course:{sessions:[{sessionId:'01'},{sessionId:'02'}]},sessions,baselines:fixture(),outDir:out});
 assert.equal(r.pass,false);assert.equal(fs.existsSync(out),false);
 const b=runPipeline({mode:'batch',course:{},sessions:fixture(),baselines:fixture(),selected:['01'],outDir:out});assert.equal(b.pass,true);assert.equal(fs.existsSync(out),false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('unknown gap count is unknown, not zero; total sentence disclosure is distinct from review count',()=>{
 const s=fixture()['01'];s.qualityReview.readerNotice='待閱校。全文 1 句，其中 1 句待核。';s._meta={speakerMarking:{untranscribedGapCount:null,untranscribedGaps:[],gapVerification:'數量未經核實'}};
 assert.deepEqual(validateSession(s,s,'x').errors,[]);
 s.qualityReview.readerNotice='待閱校，其中 2 句待核。';assert.equal(validateSession(s,s,'x').checks.at(-1).pass,false);
});
test('successful finalize is deterministic and matches frozen artifact bytes',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'eff-success-'));try{
 const course=JSON.parse(fs.readFileSync('tests/fixtures/efficiency/course.json')),sessions=fixture();
 for(const id of ['a','b']){
 const out=path.join(root,id),summary=runPipeline({mode:'finalize',course,sessions,baselines:fixture(),outDir:out,clock:()=>0});
 assert.equal(summary.pass,true,JSON.stringify(summary.errors));
 for(const [file,bytes] of Object.entries(JSON.parse(fs.readFileSync('tests/fixtures/efficiency/artifacts.json'))))assert.equal(fs.readFileSync(path.join(out,file),'utf8'),bytes);
 }
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('real shadow sessions satisfy source, bindings and disclosure invariants',()=>{
 for(const id of ['01','02']){
 const s=JSON.parse(fs.readFileSync(`courses/20261129-朝聖正行開示/sessions/session_${id}.json`));
 const r=validateSession(s,s,id);assert.deepEqual(r.errors,[]);assert.equal(r.counts.sentences,s.paragraphs.flatMap(p=>p.sentences).length);assert.equal(r.counts.reviewNeeded,s.paragraphs.flatMap(p=>p.sentences).filter(s=>s.reviewNeeded).length);
 }
});
test('batch summary schema has exact frozen JSON at a controlled clock',()=>{
 const summary=runPipeline({mode:'batch',course:JSON.parse(fs.readFileSync('tests/fixtures/efficiency/course.json')),sessions:fixture(),baselines:fixture(),selected:['01'],clock:()=>0});
 assert.deepEqual(summary,JSON.parse(fs.readFileSync('tests/fixtures/efficiency/batch-summary.json')));
});
