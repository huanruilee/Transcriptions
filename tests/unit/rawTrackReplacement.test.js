import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {rawTextIntegrity} from '../../scripts/check_session.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
function fixture({ancestor=false}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'rawtrack-'));
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
 git('init','-q');git('config','user.name','Test');git('config','user.email','test@example.invalid');
 const file='courses/test/sessions/session_15.json';fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});
 const base={_meta:{audioSource:{sha256:'a'.repeat(64)}},paragraphs:[{sentences:[{id:'s1',rawText:'舊原文'}]}]};
 fs.writeFileSync(path.join(root,file),JSON.stringify(base));git('add','.');git('commit','-qm','base');let baseRef=git('rev-parse','HEAD');
 const old={sourceCommit:baseRef,ssotPath:file,rawTextConcat:'舊原文'};
 if(ancestor){git('commit','--allow-empty','-qm','baseline advances without raw changes');baseRef=git('rev-parse','HEAD');}
 const fresh={segments:[{start:0,end:1,text:'新原文'}],rawTextConcat:'新原文'};
 const previous={sourceCommit:baseRef,ssotPath:file,rawTextConcatSha256:hash(old.rawTextConcat),evidencePath:'reviews/evidence/run/previous.json',evidenceSha256:hash(JSON.stringify(old))};
 const replacement={engine:'faster-whisper',model:'large-v3',computeType:'float16',beam:10,vad:{minSilenceMs:900,padMs:400},promptDigest:hash('prompt'),generatedAt:'2026-12-17T00:00:00Z',audioSha256:'a'.repeat(64),evidencePath:'reviews/evidence/run/new.json',evidenceSha256:hash(JSON.stringify(fresh)),rawTextConcatSha256:hash(fresh.rawTextConcat),reason:'repair',scope:'full-lecture-re-asr',humanProofread:false};
 const current={_meta:{rawTrackReplacement:{previous,replacement}},qualityReview:{readerNotice:'舊版117處≥3秒空隙合計817.6秒，全講重新辨識，未經人工逐句聽核；新軌共1句、1段，本版1／1句待聽核。'},paragraphs:[{sentences:[{id:'s1',rawText:'新原文',reviewNeeded:true}]}]};
 const save=()=>{fs.mkdirSync(path.join(root,'reviews/evidence/run'),{recursive:true});if(!previous.evidencePath.endsWith('absent.json'))fs.writeFileSync(path.join(root,previous.evidencePath),JSON.stringify(old));fs.writeFileSync(path.join(root,replacement.evidencePath),JSON.stringify(fresh));fs.writeFileSync(path.join(root,file),JSON.stringify(current));git('add','.');git('commit','-qm','head','--allow-empty');return {rootDir:root,baseRef,headRef:git('rev-parse','HEAD')};};
 return {root,git,file,base,current,old,fresh,previous,replacement,save};
}
const cases=[
 ['complete',null,null],
 ['missing declaration',f=>delete f.current._meta.rawTrackReplacement,'RAW_TEXT_CONCAT_CHANGED'],
 ['missing old evidence',f=>f.previous.evidencePath='reviews/evidence/absent.json','PREVIOUS_EVIDENCE'],
 ['old missing character',f=>f.old.rawTextConcat='舊原','PREVIOUS_TEXT'],
 ['forged digest',f=>f.replacement.evidenceSha256='0'.repeat(64),'REPLACEMENT_DIGEST'],
 ['new evidence mismatch',f=>f.fresh.segments[0].text='別文','REPLACEMENT_TEXT'],
 ['audio mismatch',f=>f.replacement.audioSha256='b'.repeat(64),'AUDIO_SHA'],
 ['notice counts',f=>f.current.qualityReview.readerNotice=f.current.qualityReview.readerNotice.replace('1句、1段','2句、1段'),'NOTICE'],
 ['false human approval',f=>f.replacement.humanProofread=true,'HUMAN_PROOFREAD'],
 ['false public human approval',f=>f.current.qualityReview.humanProofread=true,'HUMAN_PROOFREAD'],
 ['wrong source commit',f=>f.previous.sourceCommit='0'.repeat(40),'SOURCE'],
 ];
for(const [name,mutate,code] of cases)test(`raw-track replacement: ${name}`,()=>{const f=fixture();try{mutate?.(f);const context=f.save();const result=rawTextIntegrity(f.base,f.current,'structural',f.file,context);if(code)assert.match(result.violations.join('\n'),new RegExp(code));else assert.deepEqual(result.violations,[]);}finally{fs.rmSync(f.root,{recursive:true,force:true});}});
test('replacement cannot authorize finalized correction',()=>{const f=fixture();try{const r=rawTextIntegrity(f.base,f.current,'finalized-correction',f.file,f.save());assert.ok(r.violations.length);}finally{fs.rmSync(f.root,{recursive:true,force:true});}});

test('working-tree evidence cannot replace pinned Git evidence',()=>{const f=fixture();try{const context=f.save();fs.writeFileSync(path.join(f.root,f.replacement.evidencePath),'forged working copy');assert.deepEqual(rawTextIntegrity(f.base,f.current,'structural',f.file,context).violations,[]);const altered=structuredClone(f.current);altered.paragraphs[0].sentences[0].rawText='uncommitted raw';assert.match(rawTextIntegrity(f.base,altered,'structural',f.file,context).violations.join('\n'),/SOURCE/);}finally{fs.rmSync(f.root,{recursive:true,force:true});}});

for(const scenario of ['matching concat','non-ancestor','different concat','invalid source format','missing commit'])test(`ancestor evidence: ${scenario}`,()=>{
 const f=fixture({ancestor:true});
 try{
  if(scenario==='non-ancestor')f.old.sourceCommit=f.git('commit-tree',f.git('rev-parse','HEAD^{tree}'),'-m','unrelated root');
  if(scenario==='different concat')f.old.rawTextConcat='舊原';
  if(scenario==='invalid source format')f.old.sourceCommit='HEAD';
  if(scenario==='missing commit')f.old.sourceCommit='0'.repeat(40);
  f.previous.evidenceSha256=hash(JSON.stringify(f.old));
  const result=rawTextIntegrity(f.base,f.current,'structural',f.file,f.save());
  if(scenario==='matching concat')assert.deepEqual(result.violations,[]);
  else assert.match(result.violations.join('\n'),/RAW_TRACK_PREVIOUS_TEXT/);
 }finally{fs.rmSync(f.root,{recursive:true,force:true});}
});
