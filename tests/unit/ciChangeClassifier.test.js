import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {classifyChanges,parseNameStatus} from '../../scripts/ci_change_classifier.mjs';
for(const c of JSON.parse(fs.readFileSync('tests/fixtures/efficiency/changes.json')))test(c.name,()=>assert.deepEqual(classifyChanges(c.files),{tier:c.tier,reason:c.reason,sessions:c.sessions}));
test('NUL Git status includes rename source and target',()=>assert.deepEqual(parseNameStatus('R100\0old\0new\0M\0code\0'),[{status:'R100',path:'new',oldPath:'old'},{status:'M',path:'code'}]));
test('truncated Git status fails closed',()=>assert.equal(classifyChanges(parseNameStatus('M\0')).tier,'full'));
import {execFileSync} from 'node:child_process';
import os from 'node:os';import path from 'node:path';
test('shadow workflow preserves every original full gate step verbatim',()=>{
 // Do not compare against origin/main: after this workflow merges, origin/main
 // is the new workflow itself, so that baseline self-destructs on main push.
 const now=fs.readFileSync('.github/workflows/acceptance.yml','utf8');
 const start=now.indexOf('      - name: Classify changes inside job'),end=now.indexOf('      - name: Prove fixed baseline');
 assert.ok(start>=0&&end>start);
 const added=now.slice(start,end),rest=now.replace(added,'');
 assert.ok(added.includes('shadow only'));assert.ok(!added.includes('continue-on-error'));
 for(const step of ['Prove fixed baseline and rawText regressions without ffmpeg','Build reviewable shadow from tested commit','Run completion gate','Run Vue/Vitest regression gate','Save reader browser evidence'])assert.ok(rest.includes(step),step);
 assert.ok(!rest.includes('Classify changes inside job'));assert.ok(!rest.includes('ci_change_classifier'));
});
test('light simulator runs local checks and full simulator requests unchanged complete jobs',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'classifier-integration-'));
 try{
 for(const [name,files,tier] of [['light',[{status:'M',path:'courses/20261129-朝聖正行開示/sessions/session_01.json'}],'light'],['full',[{status:'M',path:'scripts/x.mjs'}],'full']]){
 const file=path.join(dir,name+'.json');fs.writeFileSync(file,JSON.stringify(files));
 const result=JSON.parse(execFileSync(process.execPath,['scripts/ci_shadow_checks.mjs','--base','HEAD','--head','HEAD','--files',file],{encoding:'utf8'}));
 assert.equal(result.effectiveTier,tier);assert.equal(result.pass,true);if(tier==='light'){assert.deepEqual(result.checks.map(c=>[c.name,c.pass]),[['batch',true],['generator-consistency',true],['preflight',true]]);assert.ok(result.durationMs<120000);}
 }
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
