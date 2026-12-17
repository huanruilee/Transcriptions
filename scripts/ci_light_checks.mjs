#!/usr/bin/env node
import fs from 'node:fs';import os from 'node:os';
import {loadSnapshot,runPipeline} from './transcript_pipeline.mjs';
import {build,COURSE} from './build_derived_artifacts.mjs';import path from 'node:path';import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';import {parseArgs} from 'node:util';
import {classifyChanges,parseNameStatus} from './ci_change_classifier.mjs';
import {stats,generate,DEFAULT_COURSE} from './disclosure_sync.mjs';
export function invariant(before,after){
 stats(after);if(before===null)return;const a=before.paragraphs.flatMap(p=>p.sentences),b=after.paragraphs.flatMap(p=>p.sentences),byId=new Map(a.map(s=>[s.id,s.rawText]));
 for(const s of b)if(byId.has(s.id)&&byId.get(s.id)!==s.rawText)throw Error(`rawText changed for ${s.id}`);
 if(a.map(s=>s.rawText).join('')!==b.map(s=>s.rawText).join(''))throw Error('rawText concatenation changed');
}
export function checkLight({base,head,files}){
 const read=(ref,file)=>execFileSync('git',['show',`${ref}:${file}`],{encoding:'utf8',maxBuffer:32*1024*1024});
 const input=files??parseNameStatus(execFileSync('git',['diff','--name-status','-z',base,head],{encoding:'utf8'}));
 const classification=classifyChanges(input),checks=[];
 if(classification.tier!=='light')return {classification,effectiveTier:'full',pass:true,checks};
 const m=classification.sessions[0].match(/^(courses\/.+)\/session_(.+)$/u),course=m[1],id=m[2],file=`${course}/sessions/session_${id}.json`;
 const after=JSON.parse(read(head,file));let before;try{before=JSON.parse(read(base,file));}catch{if(!input.some(f=>f.path===file&&f.status==='A'))throw Error('missing baseline');before=null;}
 invariant(before,after);checks.push({name:'rawText-invariants',pass:true});
 if(course===DEFAULT_COURSE){
 const expected=generate(f=>read(head,f),course);for(const [f,text] of expected)if(text!==read(head,f))throw Error(`disclosure drift: ${f}`);
 checks.push({name:'disclosure',pass:true});
 const allowed=generate(f=>read(f.includes('/sessions/')?head:base,f),course);
 for(const f of input.filter(f=>f.path===`${course}/course.json`||f.path===`${course}/PENDING_REVIEW.md`)){
 if(allowed.get(f.path)!==read(head,f.path))throw Error(`${f.path} contains non-disclosure changes`);
 }checks.push({name:'derived-diff-boundary',pass:true});
 }else if(input.some(f=>!f.path.includes('/sessions/')))throw Error('derived disclosures unsupported for this course; require full');
 const preflight=JSON.parse(execFileSync(process.execPath,['scripts/transcript-publish-preflight.mjs','--base',base,'--head',head,'--strict-sessions'],{encoding:'utf8',maxBuffer:32*1024*1024}));
 if(preflight.status!=='pass')throw Error('strict preflight failed');checks.push({name:'preflight',pass:true});
 // Keep the existing 01/02 batch and exact derived-generator baseline checks.
 if(course===DEFAULT_COURSE&&['01','02'].includes(id)){
 const a=loadSnapshot(base,COURSE),b=loadSnapshot(head,COURSE),summary=runPipeline({mode:'batch',course:b.course,sessions:b.sessions,baselines:a.sessions,selected:[id]});
 if(!summary.pass)throw Error('batch failed');checks.push({name:'batch',pass:true});
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'ci-light-'));try{const manifest=build({outDir:scratch,sourceRef:b.sha,baselineRef:b.sha});if(!manifest.outputs.every(o=>o.baseline.equal))throw Error('generator consistency failed');checks.push({name:'generator-consistency',pass:true});}finally{fs.rmSync(scratch,{recursive:true,force:true});}
 }
 return {classification,effectiveTier:'light',pass:true,checks};
}

if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){const start=performance.now();try{const {values:v}=parseArgs({options:{base:{type:'string'},head:{type:'string'},files:{type:'string'}}});const result=checkLight({base:v.base,head:v.head,files:v.files?JSON.parse(fs.readFileSync(v.files)):undefined});console.log(JSON.stringify({...result,durationMs:performance.now()-start}));}catch(e){console.log(JSON.stringify({pass:false,error:e.message,durationMs:performance.now()-start}));process.exitCode=1;}}
