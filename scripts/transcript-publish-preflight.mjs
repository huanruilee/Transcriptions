#!/usr/bin/env node
// Changed-lecture presentation gate. It measures visible text, not ASR truth or semantic coherence.
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { computeSessionMetrics, evaluateLastUpdatedBump, evaluateStrictSession, legacyStrictQualityKeys } from './check_session.mjs';
import {generate,DEFAULT_COURSE} from './disclosure_sync.mjs';
import {isCourseIdOnlyMigration} from './lib/course_id_migration.mjs';
import { projectApprovedRebuild } from '../src/utils/approvedRebuildReader.js';

const CANONICAL = /^courses\/[^/]+\/sessions\/session_[0-9]+[A-Z]?\.json$/u;
const COURSE = /^(courses\/[^/]+)\/course\.json$/u;
const PUBLICATION = /^(courses\/[^/]+)\/publications\/lecture_([0-9]+[A-Z]?)(?:[_.-]|$)/u;
const LIMIT = 350;
const SPACE = /[\s\u200B\uFEFF]/gu;
// Deliberately narrow: punctuation-bounded, non-interrogative hesitation sounds.
// Never strip text; flag it for editing. A question like 「嗯？」/「啊？」 may be an actual response.
const HESITATION = /(?:^|[，、；：])([呃嗯欸喔哦]+)(?=[，、；：])/gu;
const stateKeys = ['publicationState','transcriptPublicationState','readerNotice','qualityReview'];
const length = text => [...text.replace(SPACE,'')].length;
const stableId = id => typeof id==='string'&&id.length>0;
const git = (...args) => execFileSync('git',args,{encoding:'utf8',maxBuffer:40*1024*1024,stdio:['ignore','pipe','pipe']});

function commit(ref) {
  if (!ref || /^0+$/u.test(ref)) throw new Error('missing usable baseline or target Git commit');
  return git('rev-parse','--verify','--end-of-options',`${ref}^{commit}`).trim();
}

function view(ref) {
  const index=ref==='INDEX';
  const list=()=>new Set(git(...(index?['ls-files','-z','--','courses/']:['ls-tree','-r','--name-only','-z',ref,'--','courses/'])).split('\0').filter(Boolean));
  const files=list();
  const text=path=>files.has(path)?git('show',`${index?'':ref}:${path}`):null;
  return {files,text,read:path=>JSON.parse(text(path))};
}

async function effective(view,path) {
  const text=view.text(path);
  if(text===null)return {doc:null};
  const doc=JSON.parse(text);
  const [,course,id]=path.match(/^(courses\/[^/]+)\/sessions\/session_(.+)\.json$/u);
  const entry=view.read(`${course}/course.json`)?.sessions?.find(s=>String(s.sessionId??s.id)===id);
  const page=`lecture_${id}_verbatim_rebuild.html`;
  if(!entry?.sourceRebuildInReader||entry.sourceRebuildPage!==page)return {doc};
  try {
    const rebuild=view.read(`${course}/publications/${page.replace(/\.html$/u,'.json')}`);
    return {doc:await projectApprovedRebuild(text,rebuild)};
  } catch {
    return {doc,invalidRebuild:true};
  }
}

function select(base,head,changes) {
  const picked=new Map();
  function add(path,reason){
    if(!CANONICAL.test(path)||!head.files.has(path))return;
    if(!picked.has(path))picked.set(path,new Set());
    picked.get(path).add(reason);
  }
  function entries(meta){
    const m=new Map((meta?.sessions??[]).map(s=>[String(s.sessionId??s.id??''),s]));
    return m;
  }
  function addId(course,id,reason,entry) {
    const declared=entry?.jsonUrl;
    if(typeof declared==='string'&&declared.startsWith(`${course}/sessions/`))add(declared,reason);
    add(`${course}/sessions/session_${id}.json`,reason);
  }
  for(const f of changes){
    add(f,'canonical-session');
    const publication=f.match(PUBLICATION);
    if(publication)addId(publication[1],publication[2],'reader-publication');
    const course=f.match(COURSE)?.[1];
    if(!course||!head.files.has(f))continue;
    const before=base.read(f),after=head.read(f),old=entries(before),now=entries(after);
    for(const [id,entry] of now)if(!isDeepStrictEqual(entry,old.get(id)))addId(course,id,'session-metadata',entry);
    if(!isDeepStrictEqual(stateKeys.map(k=>before?.[k]),stateKeys.map(k=>after?.[k]))) {
      for(const path of head.files)if(path.startsWith(`${course}/sessions/`))add(path,'course-publication-metadata');
    }
  }
  return [...picked].sort(([a],[b])=>a.localeCompare(b,'zh-Hant')).map(([path,reasons])=>({path,reasons:[...reasons].sort()}));
}

function scan(doc) {
  const issues=[],warnings=[],widths=new Map();
  const paragraphs=Array.isArray(doc?.paragraphs)?doc.paragraphs:[];
  // Flat transcripts have no paragraph layout to measure, but visible text still gets scanned.
  const rows=[...(Array.isArray(doc?.sentences)?doc.sentences:[]),...paragraphs.flatMap(p=>Array.isArray(p?.sentences)?p.sentences:[])];
  for(const [i,p] of paragraphs.entries()){
    const s=Array.isArray(p?.sentences)?p.sentences:[];
    if(!s.length)continue;
    const chars=s.reduce((n,row)=>n+length(typeof row?.text==='string'?row.text:''),0);
    const anchor=JSON.stringify([s[0]?.id??i,s.at(-1)?.id??i]);
    if(chars>LIMIT)issues.push({code:'PARAGRAPH_TOO_LONG',anchor,paragraph:p.id??i+1,amount:chars,limit:LIMIT,
      ids:s.map(row=>row?.id),unchangedKey:JSON.stringify([stableId(p.id)?['id',p.id]:['position',i],s.map(row=>row?.text)])});
    widths.set(s.length,(widths.get(s.length)??0)+1);
  }
  for(const [i,row] of rows.entries()){
    if(typeof row?.text!=='string')continue;
    const clean=row.text.replace(SPACE,'');
    const matched=[...clean.matchAll(HESITATION)].map(m=>m[1]);
    if(matched.length)issues.push({code:'CLEAR_INLINE_FILLER',anchor:JSON.stringify(stableId(row.id)?['id',row.id]:['position',i]),
      sentence:row.id??i+1,amount:matched.length,tokens:matched,unchangedKey:stableId(row.id)?null:clean});
  }
  const n=[...widths.values()].reduce((a,b)=>a+b,0);
  for(const width of [7,8]){
    const count=widths.get(width)??0;
    if(n>=6&&count>=5&&count/n>=.8)warnings.push({code:'FIXED_WIDTH_REVIEW_REQUIRED',count,total:n,width,note:'Human or independent editorial review must check topic/clause boundaries.'});
  }
  return {issues,warnings};
}

function compare(before,after) {
  if(before.code!==after.code||after.amount>before.amount)return false;
  if(after.code==='PARAGRAPH_TOO_LONG'){
    if(!before.ids.every(stableId)||!after.ids.every(stableId))return after.unchangedKey===before.unchangedKey;
    return before.ids.some((_,i)=>after.ids.every((id,j)=>id===before.ids[i+j]));
  }
  if(before.anchor!==after.anchor)return false;
  if(after.code!=='CLEAR_INLINE_FILLER')return true;
  if(after.unchangedKey!==before.unchangedKey)return false;
  const available=new Map();
  for(const token of before.tokens)available.set(token,(available.get(token)??0)+1);
  return after.tokens.every(token=>{
    const count=available.get(token)??0;
    if(!count)return false;
    available.set(token,count-1);
    return true;
  });
}

async function main() {
  const {values}=parseArgs({options:{base:{type:'string'},head:{type:'string'},'strict-sessions':{type:'boolean'},'edit-mode':{type:'string',default:'structural'}}});
  if (!['structural','finalized-correction'].includes(values['edit-mode'])) throw Error('Invalid edit-mode');
  const base=commit(values.base),head=values.head==='INDEX'?'INDEX':commit(values.head);
  const target = head === 'INDEX' ? ['--cached',base] : [base,head];
  const changedPaths = (...pathspec) => git('diff','--name-only','--no-renames','-z',...target,...pathspec).split('\0').filter(Boolean);
  const a=view(base),b=view(head);
  const selected = select(a,b,changedPaths('--','courses/'));
  const strictPaths = new Set(values['strict-sessions']
    ? changedPaths('--diff-filter=AM','--','courses/*/sessions/session_*.json') : []);
  for (const path of strictPaths) {
    if (!CANONICAL.test(path)) selected.push({path,reasons:['strict-session']});
  }
  // A generated metadata-only refresh must not pretend the transcript was edited.
  // Exact byte equality to the base-derived generator output is required; quality
  // scans and strict session gates still run, and all body edits still need dates.
  let generatedBase;
  const disclosureOnly=path=>{
    if(!path.startsWith(DEFAULT_COURSE+'/sessions/'))return false;
    try{generatedBase??=generate(f=>a.text(f),DEFAULT_COURSE);return generatedBase.get(path)===b.text(path);}catch{return false;}
  };
  const sessions=await Promise.all(selected.map(async row=>{
    const blocking=[],legacy=[];
    let warnings=[];
    if (CANONICAL.test(row.path)) {
      const [before,after]=await Promise.all([effective(a,row.path),effective(b,row.path)]);
      const prev=scan(before.doc).issues;
      const curr=scan(after.doc);
      warnings=curr.warnings;
      if(before.invalidRebuild)prev.push({code:'INVALID_APPROVED_REBUILD',anchor:'reader',amount:1});
      if(after.invalidRebuild)curr.issues.push({code:'INVALID_APPROVED_REBUILD',anchor:'reader',amount:1});
      for(const issue of curr.issues){
        const {ids,unchangedKey,...finding}=issue;
        (prev.some(i=>compare(i,issue))?legacy:blocking).push(finding);
      }
    }
    if (strictPaths.has(row.path)) {
      // Inspect the canonical JSON, as check_session --strict does. Reader projections
      // are checked separately above. Both reads come from the pinned snapshots.
      const source = b.read(row.path);
      const baseline = a.read(row.path);
      const quality = evaluateStrictSession(computeSessionMetrics(source, process.cwd(), row.path, base, baseline, values['edit-mode'], {headRef:head}));
      const date = evaluateLastUpdatedBump(source.lastUpdated, baseline?.lastUpdated);
      const coursePath=row.path.split('/sessions/')[0];
      let idOnly=false;
      try{idOnly=isCourseIdOnlyMigration(baseline,source,a.read(coursePath+'/course.json'),b.read(coursePath+'/course.json'),a.read('courses/catalog.json'),b.read('courses/catalog.json'),coursePath);}catch{/* No complete mapping: require the normal date gate. */}
      const dateViolations=date.violations.filter(message=>!(idOnly&&message.startsWith('lastUpdated unchanged from base')));
      // Baseline/no-regression: a strict-quality violation already present in the base
      // snapshot and not worsened in the head is legacy debt, not a regression.
      const legacyKeys = legacyStrictQualityKeys(source, baseline);
      for (const message of quality.violations) {
        const key = message.match(/^([A-Za-z][A-Za-z0-9]*)=/u)?.[1];
        (key && legacyKeys.has(key) ? legacy : blocking).push({code:'STRICT_SESSION_QUALITY',message});
      }
      blocking.push(
        ...(disclosureOnly(row.path)?[]:dateViolations).map(message => ({code:'LAST_UPDATED',message})),
      );
    }
    return {...row,blocking,legacy,warnings};
  }));
  const good=sessions.every(s=>!s.blocking.length);
  console.log(JSON.stringify({base,head,status:good?'pass':'blocked',sessions},null,2));
  process.exitCode=good?0:1;
}

main().catch(e=>{
  console.error(`Transcript publish preflight failed: ${e.stderr?.trim()||e.message}`);
  process.exitCode=2;
});
