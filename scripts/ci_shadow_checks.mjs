#!/usr/bin/env node
// Shadow local light checks only; unsupported generators fail closed to full.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import {classifyChanges,parseNameStatus} from './ci_change_classifier.mjs';
import {loadSnapshot,runPipeline} from './transcript_pipeline.mjs';
import {build,COURSE} from './build_derived_artifacts.mjs';
const start=performance.now();let result;
try{
 const {values:v}=parseArgs({options:{base:{type:'string'},head:{type:'string'},files:{type:'string'}}});
 const input=v.files?JSON.parse(fs.readFileSync(v.files)):parseNameStatus(execFileSync('git',['diff','--no-renames','--name-status','-z',v.base,v.head],{encoding:'utf8'}));
 const classification=classifyChanges(input);
 result={classification,effectiveTier:'full',reason:classification.reason,checks:[],pass:true};
 if(classification.tier==='light'){
  const m=classification.sessions[0].match(/^courses\/(.+)\/session_(.+)$/u);
  if(m[1]!==COURSE||!['01','02'].includes(m[2])||input.some(f=>!f.path.endsWith('.json'))){result.reason='unsupported-shadow-generator-run-full';}
  else{
   const a=loadSnapshot(v.base,COURSE),b=loadSnapshot(v.head,COURSE);
   const summary=runPipeline({mode:'batch',course:b.course,sessions:b.sessions,baselines:a.sessions,selected:[m[2]]});
   result.effectiveTier='light';result.checks.push({name:'batch',pass:summary.pass,summary});
   const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'ci-light-'));
   try{const manifest=build({outDir:scratch,sourceRef:b.sha,baselineRef:b.sha});result.checks.push({name:'generator-consistency',pass:manifest.outputs.every(o=>o.baseline.equal),manifest});}finally{fs.rmSync(scratch,{recursive:true,force:true});}
   // Retain existing changed-session reading/strict checks too; no ffmpeg or browser.
   let preflight;
   try{preflight=execFileSync(process.execPath,['scripts/transcript-publish-preflight.mjs','--base',a.sha,'--head',b.sha,'--strict-sessions'],{encoding:'utf8'});}catch(e){if(e.status===1)preflight=e.stdout;else throw e;}
   const parsed=JSON.parse(preflight);result.checks.push({name:'preflight',pass:parsed.status==='pass',summary:parsed});
   result.pass=result.checks.every(c=>c.pass);
  }
 }
}catch(e){result={effectiveTier:'full',reason:'unavailable-comparison-or-invalid-input',pass:false,checks:[],errors:[e.message]};}
result.durationMs=performance.now()-start;console.log(JSON.stringify(result));process.exitCode=result.pass?0:1;
