import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {classifyChanges,parseNameStatus} from '../../scripts/ci_change_classifier.mjs';
for(const c of JSON.parse(fs.readFileSync('tests/fixtures/efficiency/changes.json')))test(c.name,()=>assert.deepEqual(classifyChanges(c.files),{tier:c.tier,reason:c.reason,sessions:c.sessions}));
test('NUL Git status includes rename source and target',()=>assert.deepEqual(parseNameStatus('R100\0old\0new\0M\0code\0'),[{status:'R100',path:'new',oldPath:'old'},{status:'M',path:'code'}]));
test('truncated Git status fails closed',()=>assert.equal(classifyChanges(parseNameStatus('M\0')).tier,'full'));
import {execFileSync} from 'node:child_process';
import os from 'node:os';import path from 'node:path';
test('tiered workflow keeps required job names and gates heavy steps individually',()=>{
 const now=fs.readFileSync('.github/workflows/acceptance.yml','utf8');
 for(const name of ['Foundation shadow and rawText guards','Unit and acceptance tests','Reader browser release contract'])assert.ok(now.includes('name: '+name));
 assert.equal((now.match(/id: classify/gu)||[]).length,3);
 assert.equal((now.match(/name: Prove light checks/gu)||[]).length,3);
 assert.ok(now.includes('node scripts/disclosure_sync.mjs --check'));
 assert.ok(!now.includes('continue-on-error'));assert.ok(!now.includes('shadow only'));
 for(const step of ['Run completion gate','Run Vue/Vitest regression gate','Install dependencies'])assert.ok(now.includes(`name: ${step}\n        if: steps.classify.outputs.tier != 'light'`));
});
test('light simulator runs local checks and full simulator requests unchanged complete jobs',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'classifier-integration-'));
 try{
 for(const [name,files,tier] of [['light',[{status:'M',path:'courses/20261129-朝聖正行開示/sessions/session_01.json'}],'light'],['full',[{status:'M',path:'scripts/x.mjs'}],'full']]){
 const file=path.join(dir,name+'.json');fs.writeFileSync(file,JSON.stringify(files));
 const result=JSON.parse(execFileSync(process.execPath,['scripts/ci_light_checks.mjs','--base','HEAD','--head','HEAD','--files',file],{encoding:'utf8'}));
 assert.equal(result.effectiveTier,tier);assert.equal(result.pass,true);if(tier==='light'){for(const name of ['rawText-invariants','disclosure','derived-diff-boundary','preflight','batch','generator-consistency'])assert.ok(result.checks.some(c=>c.name===name&&c.pass));assert.ok(result.durationMs<120000);}
 }
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('strict whitelist: session plus same-course derived disclosures only',()=>{
 const session={status:'M',path:'courses/20261129-朝聖正行開示/sessions/session_01.json'};
 for(const file of ['course.json','PENDING_REVIEW.md','correction-dates.html'])assert.equal(classifyChanges([session,{status:'M',path:`courses/20261129-朝聖正行開示/${file}`}]).tier,'light');
 for(const file of ['scripts/ci_change_classifier.mjs','.github/workflows/acceptance.yml','courses/20261129-朝聖正行開示/publications/lecture_01.txt','courses/other/course.json','docs/a.md','tests/a.js','package.json','reviews/evidence/a.json'])assert.equal(classifyChanges([session,{status:'M',path:file}]).tier,'full',file);
 assert.equal(classifyChanges([{status:'M',path:'courses/20261129-朝聖正行開示/course.json'}]).tier,'full');
 assert.equal(classifyChanges([session],{event:'push'}).tier,'full');
 for(const input of [null,{},[null],[{status:'C100',path:session.path}],[]])assert.equal(classifyChanges(input).tier,'full');
});

for (const course of ['四念住','2025釋量論第二品大組共學','入中論善顯密意疏','人造課']) test(`unregistered/locked ${course} requires full`,()=>assert.equal(classifyChanges([{status:'M',path:`courses/${course}/sessions/session_${course==='四念住'?'08':'01'}.json`}]).tier,'full'));
test('classifier CLI missing event fails closed',()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'classifier-event-'));try {const f=path.join(dir,'files.json');fs.writeFileSync(f,JSON.stringify([{status:'M',path:'courses/20261129-朝聖正行開示/sessions/session_03.json'}]));const env={...process.env};delete env.GITHUB_EVENT_NAME;assert.equal(JSON.parse(execFileSync(process.execPath,['scripts/ci_change_classifier.mjs',f],{env,encoding:'utf8'})).tier,'full');}finally{fs.rmSync(dir,{recursive:true,force:true});}});

test('added session_26 requires full',()=>assert.equal(classifyChanges([{status:'A',path:'courses/20261129-朝聖正行開示/sessions/session_26.json'}]).tier,'full'));
