#!/usr/bin/env node
import fs from 'node:fs';import os from 'node:os';
import {loadSnapshot,runPipeline,validateSession} from './transcript_pipeline.mjs';
import {build,COURSE} from './build_derived_artifacts.mjs';import path from 'node:path';import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';import {parseArgs} from 'node:util';
import {classifyChanges,parseNameStatus} from './ci_change_classifier.mjs';
import {stats,generate,DEFAULT_COURSE} from './disclosure_sync.mjs';
import {auditContentOverviews} from './content_overview_pipeline.mjs';
import {timelineReport} from './check_sentence_timeline.mjs';
import {buildRows,renderCorrectionDates} from './course_correction_dates.mjs';
import {checkCourse} from './generate_ai_toc.mjs';
export function auditLightSnapshot({course,sessions,toc,read,baselines=sessions}){
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'light-audit-'));
 try {
 fs.mkdirSync(path.join(scratch,'sessions'));
 fs.writeFileSync(path.join(scratch,'course.json'),JSON.stringify(course));
 fs.writeFileSync(path.join(scratch,'toc.json'),JSON.stringify(toc??JSON.parse(read('toc.json'))));
 const targets=Object.entries(sessions).map(([id,s])=>{const file=path.join(scratch,'sessions',`session_${id}.json`);fs.writeFileSync(file,JSON.stringify(s));
 const disclosure=validateSession(s,null,`session_${id}`).errors.filter(e=>e.check==='disclosure');
 if(disclosure.length)throw Error(`disclosure honesty ${id}: ${JSON.stringify(disclosure)}`);
 for(const obj of [s,s._meta,s.qualityReview,course,course.qualityReview,...(course.sessions??[])])if(obj && (obj.humanListened===true||[obj.publicationState,obj.transcriptPublicationState].some(v=>v&&!['candidate-review-required','candidate-hidden'].includes(v))))throw Error(`candidate honesty ${id}`);
 if(!timelineReport(s).pass)throw Error(`timeline reachability ${id}`);
 if(baselines[id]?.contentOverview?.review?.sourceDigest===baselines[id]?.contentOverview?.sourceDigest&&s.contentOverview?.review?.sourceDigest!==s.contentOverview?.sourceDigest)throw Error(`heading/digest mismatch ${id}: review sourceDigest`);
 const reviewPage=s.qualityReview?.reviewPage;
 if(typeof reviewPage!=='string'||!reviewPage.trim()||path.basename(reviewPage)!==reviewPage)throw Error(`reviewPage invalid ${id}`);
 try{read(`publications/${reviewPage}`);}catch{throw Error(`reviewPage missing ${id}: ${reviewPage}`);}
 return {absolutePath:file,sourceTranscriptId:`${course.courseId}/session_${id}`};});
 const audit=auditContentOverviews(targets);if(!audit.complete)throw Error(`summaries audit failed: ${JSON.stringify(audit)}`);
 let errors;try{errors=checkCourse(scratch);}catch(e){throw Error(`toc contract: ${e.message}`);}if(errors.length)throw Error(`toc contract: ${errors.join('; ')}`);
 const expected=renderCorrectionDates(course,buildRows(course,scratch));if(read('correction-dates.html')!==expected)throw Error('correction-dates drift or non-derived changes');
 return audit;
 }finally{fs.rmSync(scratch,{recursive:true,force:true});}
}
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
 const snapshot=loadSnapshot(head,COURSE);
 auditLightSnapshot({...snapshot,baselines:loadSnapshot(base,COURSE).sessions,read:f=>read(head,`${course}/${f}`)});
 checks.push(...['summaries:audit','correction-dates-exact','timeline-reachability','candidate-honesty','aiTocGeneration','reviewPage-exists'].map(name=>({name,pass:true})));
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

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const start = performance.now();
  try {
    const {values:v} = parseArgs({options:{
      base:{type:'string'}, head:{type:'string'}, files:{type:'string'}, 'require-light':{type:'boolean'},
    }});
    const result = checkLight({base:v.base, head:v.head, files:v.files ? JSON.parse(fs.readFileSync(v.files)) : undefined});
    if (v['require-light'] && (v.files || result.effectiveTier !== 'light' || !result.pass)) {
      throw Error('expected light proof from the actual Git diff');
    }
    console.log(JSON.stringify({...result, durationMs:performance.now()-start}));
  } catch(e) {
    console.log(JSON.stringify({pass:false, error:e.message, ...(e.stdout ? {stdout:String(e.stdout)} : {}), durationMs:performance.now()-start}));
    process.exitCode=1;
  }
}
