import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rawTextIntegrity,evaluateStrictSession} from '../../scripts/check_session.mjs';
const base={sessionId:'02',paragraphs:[{sentences:[{id:'seg-1',rawText:' 原文 ',start:0,end:1},{id:'seg-2',rawText:'乙',start:1,end:2}]}]};
for(const [name,mutate] of [
 ['rawText',s=>s[0].rawText='改文'],['delete',s=>s.pop()],['rename',s=>s[0].id='seg-new'],
 ['missing',s=>delete s[0].rawText],['order',s=>s.reverse()],['time',s=>s[0].end=3],
])test(`finalized correction rejects ${name}`,()=>{
 const after=structuredClone(base);mutate(after.paragraphs[0].sentences);
 assert.ok(rawTextIntegrity(base,after,'finalized-correction').violations.length);
});
test('structural ID rewrite cannot hide raw text loss',()=>{
 const after=structuredClone(base);after.paragraphs[0].sentences=[{id:'new',rawText:'改文'}];
 assert.ok(rawTextIntegrity(base,after,'structural').violations.some(v=>v.includes('RAW_TEXT_CONCAT_CHANGED')));
});
test('structural split preserves exact raw stream',()=>{
 const after=structuredClone(base);after.paragraphs[0].sentences=[{id:'new',rawText:' 原文 乙'}];
 assert.deepEqual(rawTextIntegrity(base,after,'structural').violations,[]);
});
test('strict evaluator wires rawTextDiffCount',()=>assert.equal(evaluateStrictSession({rawTextDiffCount:1}).pass,false));
test('valid baseline with new session is distinct from unavailable commit', async()=>{
 const {execFileSync}=await import('node:child_process');
 const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path');
 const {computeSessionMetrics}=await import('../../scripts/check_session.mjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'foundation-base-'));
 try{
  const git=(...args)=>execFileSync('git',args,{cwd:dir});
  git('init','-q');git('-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false','commit','--allow-empty','-qm','base');
  const current=structuredClone(base);
  assert.deepEqual(computeSessionMetrics(current,dir,'new-session.json','HEAD').rawTextViolations,[]);
  assert.ok(computeSessionMetrics(current,dir,'new-session.json','bad-ref').rawTextViolations.length);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('equivalent repository paths cannot bypass the baseline',async()=>{
 const {computeSessionMetrics}=await import('../../scripts/check_session.mjs');
 const fs=await import('node:fs');
 const file='courses/20261129-朝聖正行開示/sessions/session_01.json';
 const current=JSON.parse(fs.readFileSync(file));current.paragraphs[0].sentences[0].rawText+='改';
 for(const name of [file,'./'+file,'courses/../'+file])assert.ok(computeSessionMetrics(current,process.cwd(),name,'HEAD').rawTextViolations.length,name);
});
test('standalone edit-mode may precede positional course arguments',async()=>{
 const {spawnSync}=await import('node:child_process');
 const result=spawnSync(process.execPath,['scripts/check_session.mjs','--edit-mode','finalized-correction','cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770','01'],{encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);assert.equal(JSON.parse(result.stdout).courseId,'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770');
});
test('large existing baseline session is readable beyond one MiB',async()=>{
 const {computeSessionMetrics}=await import('../../scripts/check_session.mjs');const fs=await import('node:fs');
 const file='courses/2025釋量論第二品大組共學/sessions/session_12.json';
 const session=JSON.parse(fs.readFileSync(file));
 assert.deepEqual(computeSessionMetrics(session,process.cwd(),file,'HEAD').rawTextViolations,[]);
});
