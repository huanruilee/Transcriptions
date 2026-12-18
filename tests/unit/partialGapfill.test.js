import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {rawTextIntegrity} from '../../scripts/check_session.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const file='courses/test/sessions/session_25.json';
for(const scenario of ['valid','old raw','forged raw','outside','digest','count','collision','missing evidence','same concat','missing old','historical','historical raw','historical boundary','historical declaration'])test(`partial gapfill: ${scenario}`,()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'gapfill-'));
 const git=(...a)=>execFileSync('git',a,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 const write=(p,v)=>{fs.mkdirSync(path.dirname(path.join(root,p)),{recursive:true});fs.writeFileSync(path.join(root,p),JSON.stringify(v));};
 try{
 git('init','-q');git('config','user.name','Test');git('config','user.email','test@example.invalid');
 const base={_meta:{untranscribedGaps:[{start:1,end:3}]},paragraphs:[{sentences:[{id:'old',rawText:'舊'}]}]};
 write(file,base);git('add','.');git('commit','-qm','base');const baseRef=git('rev-parse','HEAD');
 const source={segments:[{id:0,start:0,end:1,text:'新'}]},sourcePath='reviews/evidence/run/asr.json';
 const current=structuredClone(base);current.paragraphs[0].sentences.push({id:'new',rawText:'新',start:1,end:2,reviewNeeded:true});
 current._meta.gapfill={window:{start:1,end:3},sentences:1,pending:1,evidence:[{path:sourcePath,sha256:hash(JSON.stringify(source))}],sources:[{sentenceId:'new',evidencePath:sourcePath,segmentIds:[0],offset:1}]};
 const g=current._meta.gapfill,s=current.paragraphs[0].sentences;
 if(scenario==='old raw')s[0].rawText='改';
 if(scenario==='forged raw')s[1].rawText='偽';
 if(scenario==='outside')s[1].end=4;
 if(scenario==='digest')g.evidence[0].sha256='0'.repeat(64);
 if(scenario==='count')g.sentences=2;
 if(scenario==='collision')s[1].id='old';
 if(scenario==='missing evidence')g.evidence=[];
 if(scenario==='same concat'){s[0].rawText='';s[1].rawText='舊';}
 if(scenario==='missing old')s.shift();
 write(sourcePath,source);write(file,current);git('add','.');git('commit','-qm','head');
 if(scenario.startsWith('historical')){
  const historical=structuredClone(current),historicalRef=git('rev-parse','HEAD');
  if(scenario==='historical raw')current.paragraphs[0].sentences[1].rawText='改';
  if(scenario==='historical boundary')current.paragraphs[0].sentences[1].end=4;
  if(scenario==='historical declaration')current._meta.gapfill.pending=0;
  write(file,current);git('add','.');
  if(scenario!=='historical')git('commit','-qm','later');
  const later=rawTextIntegrity(historical,current,'structural',file,{rootDir:root,baseRef:historicalRef,headRef:git('rev-parse','HEAD')});
  if(scenario==='historical')assert.deepEqual(later.violations,[]);else assert.ok(later.violations.length,scenario);
  return;
 }
 const result=rawTextIntegrity(base,current,'structural',file,{rootDir:root,baseRef,headRef:git('rev-parse','HEAD')});
 if(scenario==='valid')assert.deepEqual(result.violations,[]);else assert.ok(result.violations.length,scenario);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
