#!/usr/bin/env node
// Shadow build only. Reads pinned Git blobs; never writes into the source tree.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {renderQualityReview} from './lib/derived/quality_01_02.mjs';
import {renderCorrectionDates,correctionDate} from './course_correction_dates.mjs';
export const BASELINE = '3fb3e47ca7f3d4abff96a1ca02453924aaea9d58';
export const COURSE = '20261129-朝聖正行開示';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (...args) => execFileSync('git',args,{maxBuffer:40*1024*1024});
const compareId = (a,b) => Number.parseInt(a)-Number.parseInt(b) || (a<b?-1:a>b?1:0);
export function renderArtifacts(course,sessions) {
  const rows=[...new Map([...(course.sessions??[]),...(course.pendingSessions??[])].map(s=>[s.sessionId,s]))]
    .sort(([a],[b])=>compareId(a,b)).filter(([id])=>sessions[id]).map(([id,s])=>({id,title:s.title||sessions[id].title||`第 ${id} 講`,date:correctionDate(sessions[id])}));
  return Object.fromEntries([
    ...['01','02'].map(id=>[`publications/lecture_${id}_quality_review.html`,renderQualityReview(id,course,sessions[id])]),
    ['correction-dates.html',renderCorrectionDates(course,rows)],
  ]);
}
export function build({course=COURSE,outDir,sourceRef='HEAD',baselineRef=null,manifestPath}) {
  if(![COURSE,'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770'].includes(course))throw Error('Unsupported shadow course');
  const root=fs.realpathSync(git('rev-parse','--show-toplevel').toString().trim());
  function canonical(target) {
    let ancestor=path.resolve(target),tail=[];
    while(!fs.existsSync(ancestor)) {tail.unshift(path.basename(ancestor));const parent=path.dirname(ancestor);if(parent===ancestor)throw Error('Invalid output path');ancestor=parent;}
    return path.join(fs.realpathSync(ancestor),...tail);
  }
  const out=canonical(outDir||'');
  if(!outDir||out===root||out.startsWith(root+path.sep))throw Error('OUT_DIR_UNSAFE：請指定 repo 外的 scratch 目錄；禁止覆寫來源樹。');
  const sourceSha=git('rev-parse','--verify',`${sourceRef}^{commit}`).toString().trim();
  const baselineSha=baselineRef?git('rev-parse','--verify',`${baselineRef}^{commit}`).toString().trim():null;
  const prefix=`courses/${COURSE}/`;
  const files=git('ls-tree','-r','--name-only','-z',sourceSha,'--',prefix).toString().split('\0').filter(Boolean);
  const inputs=files.filter(f=>f===prefix+'course.json'||/^sessions\/session_\d+[AB]?\.json$/.test(f.slice(prefix.length))).sort();
  const blobs=new Map(inputs.map(f=>[f,git('show',`${sourceSha}:${f}`)]));
  const sessions=Object.fromEntries(inputs.filter(f=>f.includes('/sessions/')).map(f=>[path.basename(f).slice(8,-5),JSON.parse(blobs.get(f))]));
  const outputs=renderArtifacts(JSON.parse(blobs.get(prefix+'course.json')),sessions);
  const inputRecords=[...blobs].map(([file,bytes])=>({path:file,bytes:bytes.length,sha256:sha(bytes)}));
  const manifest={sourceSha,baselineSha,rendererVersion:'shadow-v1',inputDigest:sha(JSON.stringify(inputRecords)),inputs:inputRecords,outputs:[]};
  const destination=canonical(manifestPath||path.join(out,'manifest.json'));
  if(destination===root||destination.startsWith(root+path.sep))throw Error('OUT_DIR_UNSAFE：manifest 不可寫入來源樹。');
  if(!destination.startsWith(out+path.sep))throw Error('manifest must be inside out-dir');
  // Reject existing nested symlinks as well as aliases in the out-dir itself.
  for(const relative of Object.keys(outputs)) {
    const target=canonical(path.join(out,prefix,relative));
    if(!target.startsWith(out+path.sep)||target===root||target.startsWith(root+path.sep))throw Error('OUT_DIR_UNSAFE：輸出子路徑不可透過 symlink 寫入來源樹。');
  }
  fs.mkdirSync(out,{recursive:true});
  for(const [relative,html] of Object.entries(outputs)) {
    const bytes=Buffer.from(html,'utf8'),file=prefix+relative,target=path.join(out,file);
    fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes);
    const item={path:file,bytes:bytes.length,sha256:sha(bytes)};
    if(baselineSha){
      const old=git('show',`${baselineSha}:${file}`);
      let first=0;while(first<Math.min(bytes.length,old.length)&&bytes[first]===old[first])first++;
      item.baseline={bytes:old.length,sha256:sha(old),equal:bytes.equals(old),firstDifferentByte:bytes.equals(old)?null:first};
      if(!item.baseline.equal)item.classification={status:'needs-review',categories:['template-format','source-field-missing','baseline-stale','renderer-error'],repair:'保留現版及 golden；比較來源與模板後分類，現版錯誤交 Lee 裁決。'};
    }
    manifest.outputs.push(item);
  }
  fs.writeFileSync(destination,JSON.stringify(manifest,null,2)+'\n');
  return manifest;
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{
    const {values:v}=parseArgs({options:{course:{type:'string'},'out-dir':{type:'string'},'source-ref':{type:'string'},'check-baseline':{type:'string'},manifest:{type:'string'}}});
    const m=build({course:v.course,outDir:v['out-dir'],sourceRef:v['source-ref'],baselineRef:v['check-baseline'],manifestPath:v.manifest});
    console.log(JSON.stringify(m,null,2));
    if(m.outputs.some(o=>o.baseline&&!o.baseline.equal))process.exitCode=1;
  }catch(e){console.error(`DERIVED_BUILD_FAILED：${e.message}`);process.exitCode=2;}
}
