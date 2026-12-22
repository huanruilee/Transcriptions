#!/usr/bin/env node
// Opt-in shadow entry: pinned Git inputs, external atomic output only.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {rawTextIntegrity} from './check_session.mjs';
import {renderArtifacts,COURSE} from './build_derived_artifacts.mjs';
const rows=s=>s?.paragraphs?.flatMap(p=>p.sentences??[])??[];
export function validateSession(session,baseline,file,snapshotContext={}){
 const errors=[],checks=[];
 const check=(name,issues)=>{checks.push({name,pass:issues.length===0});errors.push(...issues.map(reason=>({file,check:name,reason})));};
 const ss=rows(session),ids=new Map(ss.map(s=>[s.id,s]));
 check('structure',!Array.isArray(session?.paragraphs)||!session.paragraphs.length||session.paragraphs.some(p=>!p.id||!Array.isArray(p.sentences)||!p.sentences.length)||ss.some(s=>typeof s.text!=='string'||!s.text.trim()||typeof s.reviewNeeded!=='boolean'||!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.end<s.start)?['Invalid paragraphs/sentences, text, reviewNeeded or time bounds']:[]);
 check('rawText',rawTextIntegrity(baseline,session,'structural',snapshotContext.ssotPrefix ? snapshotContext.ssotPrefix+file : file,snapshotContext).violations);
 const binding=[];
 if(ids.size!==ss.length||ss.some(s=>typeof s.id!=='string'||!s.id))binding.push('Missing or duplicate sentenceId');
 function visit(v){if(!v||typeof v!=='object')return;if('sentenceId' in v){const s=ids.get(v.sentenceId);if(!s)binding.push(`Unknown sentenceId: ${v.sentenceId}`);else if(v.quote!==undefined&&v.quote!==s.text)binding.push(`Quote differs: ${v.sentenceId}`);}for(const child of Object.values(v))if(child&&typeof child==='object')visit(child);}
 visit(session?.contentOverview);check('sentenceId',binding);
 const n=ss.filter(s=>s.reviewNeeded===true).length,disclosure=[];
 const qr=session?.qualityReview;
 if(!qr||typeof qr.readerNotice!=='string'||!qr.readerNotice.trim())disclosure.push('Missing readerNotice');
 if(n&&(!/待|候選/.test(qr?.readerNotice??'')||qr?.humanListened===true))disclosure.push('Unresolved review requires candidate disclosure without claimed listening approval');
 for(const match of (qr?.readerNotice??'').matchAll(/(?:其中|仍有|有)\s*(\d+)\s*句(?:標記|明示|待)/g))if(Number(match[1])!==n)disclosure.push('readerNotice sentence count differs from unresolved sentences');
 for(const match of (qr?.readerNotice??'').matchAll(/本版\s*(\d+)\s*[／/]\s*(\d+)\s*句待/g))if(Number(match[1])!==n||Number(match[2])!==ss.length)disclosure.push('readerNotice review fraction differs from current sentences');
 for(const match of (qr?.readerNotice??'').matchAll(/待聽核句[（(]\s*(\d+)\s*句[）)]/g))if(Number(match[1])!==n)disclosure.push('readerNotice review list count differs from unresolved sentences');
 const mark=session?._meta?.speakerMarking;
 if(mark?.untranscribedGapCount!=null&&mark.untranscribedGapCount!==(mark.untranscribedGaps??[]).length)disclosure.push('untranscribedGapCount differs from intervals');
 check('disclosure',disclosure);
 return {checks,counts:{sentences:ss.length,reviewNeeded:n,reviewRatio:ss.length?n/ss.length:0},errors};
}
export function runPipeline({mode,course,sessions,baselines,selected=Object.keys(sessions),outDir,clock=()=>performance.now(),preflight=null,snapshotContext={}}){
 const started=clock(),errors=[],checks=[],counts={sessions:0,sentences:0,reviewNeeded:0},results=[];
 if(!['batch','finalize'].includes(mode))throw Error('mode must be batch or finalize');
 const ids=mode==='finalize'?Object.keys(sessions).sort():[...new Set(selected)].sort();
 if(!ids.length)checks.push({name:'selection',pass:false});
 if(!ids.length)errors.push({file:'sessions',check:'selection',reason:'Empty selection'});
 for(const id of ids){const file=`sessions/session_${id}.json`;if(!sessions[id]){checks.push({name:'selection',pass:false});errors.push({file,check:'selection',reason:'Missing session'});continue;}
 const r=validateSession(sessions[id],baselines[id]??null,file,snapshotContext);results.push({session:id,...r});errors.push(...r.errors);checks.push(...r.checks.map(c=>({session:id,...c})));counts.sessions++;counts.sentences+=r.counts.sentences;counts.reviewNeeded+=r.counts.reviewNeeded;}
 if(preflight){const failures=preflight.sessions.filter(s=>ids.some(id=>s.path.endsWith(`/session_${id}.json`))).flatMap(s=>s.blocking.map(i=>({file:s.path,check:'preflight',reason:JSON.stringify(i)})));errors.push(...failures);checks.push({name:'preflight',pass:!failures.length});}
 let outputs=[];
 if(mode==='finalize'&&!errors.length){
  let stage;
  try{
   if(!outDir)throw Error('finalize requires external --out-dir');
   const destination=path.resolve(outDir),root=fs.realpathSync(process.cwd());
   let ancestor=path.dirname(destination);while(!fs.existsSync(ancestor))ancestor=path.dirname(ancestor);
   const real=fs.realpathSync(ancestor);
   if(real===root||real.startsWith(root+path.sep)||destination===root||destination.startsWith(root+path.sep))throw Error('OUT_DIR_UNSAFE');
   if(fs.existsSync(destination))throw Error('Output destination already exists; use a fresh directory');
   const artifacts=renderArtifacts(course,sessions); // pure existing templates, includes full-course aggregate
   fs.mkdirSync(path.dirname(destination),{recursive:true});stage=fs.mkdtempSync(path.join(path.dirname(destination),'.pipeline-'));
   for(const [file,bytes] of Object.entries(artifacts)){const target=path.join(stage,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes);outputs.push(file);}
   fs.renameSync(stage,destination);checks.push({name:'generation',pass:true});
  }catch(e){if(stage)fs.rmSync(stage,{recursive:true,force:true});errors.push({file:outDir??'',check:'generation',reason:e.message});checks.push({name:'generation',pass:false});outputs=[];}
 }
 return {schemaVersion:1,mode,course:course.courseId??null,sessions:ids,pass:!errors.length,checks,counts,errors,results,outputs,durationMs:Math.max(0,clock()-started)};
}
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:40*1024*1024,stdio:['ignore','pipe','pipe']});
export function loadSnapshot(ref,course,selected=null,root=process.cwd()){
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:40*1024*1024,stdio:['ignore','pipe','pipe']});
 const sha=git('rev-parse','--verify','--end-of-options',`${ref}^{commit}`).trim(),prefix=`courses/${course}/`;
 const files=git('ls-tree','-r','--name-only','-z',sha,'--',prefix).split('\0').filter(Boolean);
 const read=f=>JSON.parse(git('show',`${sha}:${f}`));
 const sessions=Object.fromEntries(files.filter(f=>/^sessions\/session_\d+[A-Z]?\.json$/.test(f.slice(prefix.length))&&(!selected||selected.includes(path.basename(f).slice(8,-5)))).map(f=>[path.basename(f).slice(8,-5),read(f)]));
 return {sha,course:read(prefix+'course.json'),sessions};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 let summary;const started=performance.now();
 try{
 const {values:v}=parseArgs({options:{batch:{type:'boolean'},finalize:{type:'boolean'},course:{type:'string'},session:{type:'string'},range:{type:'string'},base:{type:'string',default:'HEAD'},head:{type:'string',default:'HEAD'},'out-dir':{type:'string'},json:{type:'string'}}});
 if(Boolean(v.batch)===Boolean(v.finalize))throw Error('Choose exactly one of --batch / --finalize');
 if(![COURSE,'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770'].includes(v.course))throw Error('Only the existing foundation shadow course is supported');
 let selected=v.session?.split(',');
 if(v.range){if(selected)throw Error('Choose session or range');const bounds=v.range.split(':');if(bounds.length!==2||bounds.some(x=>!/^\d+[A-Z]?$/.test(x)))throw Error('Invalid range');selected=git('ls-tree','-r','--name-only','-z',v.head,'--',`courses/${COURSE}/sessions/`).split('\0').map(f=>path.basename(f).match(/^session_(\d+[A-Z]?)\.json$/)?.[1]).filter(Boolean).sort().filter(id=>id>=bounds[0]&&id<=bounds[1]);}
 if(v.batch&&!selected)throw Error('batch requires --session or --range');
 const a=loadSnapshot(v.base,COURSE,v.batch?selected:null),b=loadSnapshot(v.head,COURSE,v.batch?selected:null);
 let preflight;
 if(v.finalize)try{preflight=JSON.parse(execFileSync(process.execPath,['scripts/transcript-publish-preflight.mjs','--base',a.sha,'--head',b.sha,'--strict-sessions'],{encoding:'utf8',maxBuffer:40*1024*1024}));}catch(e){if(e.status===1)preflight=JSON.parse(e.stdout);else throw e;}
 summary=runPipeline({mode:v.batch?'batch':'finalize',course:b.course,sessions:b.sessions,baselines:a.sessions,selected,outDir:v['out-dir'],preflight,snapshotContext:{baseRef:a.sha,headRef:b.sha,ssotPrefix:`courses/${COURSE}/`}});summary.sourceSha=b.sha;summary.baseSha=a.sha;
 if(v.json){
 const parent=fs.realpathSync(path.dirname(path.resolve(v.json))),root=fs.realpathSync(process.cwd());
 if(parent===root||parent.startsWith(root+path.sep)||fs.existsSync(v.json))throw Error('JSON output must be a fresh external file');
 fs.writeFileSync(v.json,JSON.stringify(summary,null,2)+'\n',{flag:'wx'});
 }
 }catch(e){summary={schemaVersion:1,mode:null,course:null,sessions:[],pass:false,checks:[{name:'invocation',pass:false}],counts:{sessions:0,sentences:0,reviewNeeded:0},errors:[{file:'',check:'invocation',reason:e.message}],results:[],outputs:[],durationMs:performance.now()-started};}
 console.log(JSON.stringify(summary));process.exitCode=summary.pass?0:1;
}
