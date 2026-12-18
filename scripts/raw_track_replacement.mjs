// Evidence is read from pinned Git objects, never trusted from a working-tree path.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
const hash=value=>createHash('sha256').update(value).digest('hex');
const rows=doc=>[...(doc?.sentences??[]),...(doc?.paragraphs??[]).flatMap(p=>p.sentences??[])];
const concat=doc=>rows(doc).map(s=>s.rawText??'').join('');
export function validateRawTrackReplacement(base,current,ssotPath,{rootDir=process.cwd(),baseRef,headRef}={}){
 const errors=[];
 const fail=(item,detail)=>errors.push(`RAW_TRACK_${item}: ${detail}`);
 const contract=current?._meta?.rawTrackReplacement,p=contract?.previous,r=contract?.replacement;
 const git=(...args)=>execFileSync('git',args,{cwd:rootDir,encoding:'utf8',maxBuffer:40*1024*1024,stdio:['ignore','pipe','ignore']});
 try{
  if(!baseRef||!headRef)throw Error('pinned base/head required');
  const baseSha=git('rev-parse','--verify','--end-of-options',`${baseRef}^{commit}`).trim();
  const headSha=headRef==='INDEX'?'':git('rev-parse','--verify','--end-of-options',`${headRef}^{commit}`).trim();
  if(!p||!r||p.sourceCommit!==baseSha||p.ssotPath!==ssotPath)throw Error('previous source commit/path must match pinned baseline');
  const snapshot=JSON.parse(git('show',`${baseSha}:${ssotPath}`));
  const target=JSON.parse(git('show',`${headSha}:${ssotPath}`));
  if(!isDeepStrictEqual(snapshot,base)||!isDeepStrictEqual(target,current))throw Error('session differs from pinned Git snapshot');
  const read=(part,label)=>{
   try{
    if(typeof part.evidencePath!=='string'||!/^reviews\/evidence\//.test(part.evidencePath)||part.evidencePath.split('/').some(x=>!x||x==='.'||x==='..')||/[\0:\\]/.test(part.evidencePath))throw Error('invalid evidence path');
    const bytes=git('show',`${headSha}:${part.evidencePath}`);
    if(hash(bytes)!==part.evidenceSha256)fail(`${label}_DIGEST`,'evidence SHA256 differs');
    return JSON.parse(bytes);
   }catch(e){fail(`${label}_EVIDENCE`,e.message);return null;}
  };
  const old=read(p,'PREVIOUS'),fresh=read(r,'REPLACEMENT');
  const isBaselineAncestor=source=>{
   if(typeof source!=='string'||!/^[a-fA-F0-9]{40}$/.test(source))return false;
   try{return source===baseSha||git('merge-base','--is-ancestor',source,baseSha)==='';}catch{return false;}
  };
  if(old&&(!isBaselineAncestor(old.sourceCommit)||old.ssotPath!==ssotPath||old.rawTextConcat!==concat(base)||hash(old.rawTextConcat??'')!==p.rawTextConcatSha256))fail('PREVIOUS_TEXT','old evidence must preserve exact baseline concat and source');
  if(fresh&&(!Array.isArray(fresh.segments)||fresh.segments.some(s=>typeof s.text!=='string'||!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.end<s.start)||fresh.segments.map(s=>s.text).join('')!==concat(current)||fresh.rawTextConcat!==concat(current)||hash(fresh.rawTextConcat??'')!==r.rawTextConcatSha256))fail('REPLACEMENT_TEXT','new ASR segments/concat must equal target rawText');
  if(!/^[a-f0-9]{64}$/.test(r.audioSha256??'')||r.audioSha256!==base?._meta?.audioSource?.sha256)fail('AUDIO_SHA','audio must match baseline audioSource.sha256');
  if(r.humanProofread!==false||current.qualityReview?.humanProofread===true||current.qualityReview?.humanListened===true)fail('HUMAN_PROOFREAD','replacement must explicitly remain false');
  if(r.scope!=='full-lecture-re-asr'||!['engine','model','computeType','reason'].every(k=>typeof r[k]==='string'&&r[k].trim())||!Number.isInteger(r.beam)||r.beam<1||!r.vad||typeof r.vad!=='object'||!Number.isFinite(Date.parse(r.generatedAt))||!/^[a-f0-9]{64}$/.test(r.promptDigest??''))fail('METADATA','incomplete replacement provenance');
  const ss=rows(current),n=ss.length,paras=current.paragraphs?.length??0,review=ss.filter(s=>s.reviewNeeded===true).length;
  const notice=current.qualityReview?.readerNotice??'';
  const counts=notice.match(/新軌共\s*(\d+)\s*句[、，,]\s*(\d+)\s*段/);
  const fraction=notice.match(/本版\s*(\d+)\s*[／/]\s*(\d+)\s*句待聽核/);
  if(!/全講重新辨識/.test(notice)||!/117\s*處/.test(notice)||!/817\.6\s*秒/.test(notice)||!/未經人工逐句聽核/.test(notice)||!counts||+counts[1]!==n||+counts[2]!==paras||!fraction||+fraction[1]!==review||+fraction[2]!==n)fail('NOTICE','missing replacement disclosure or sentence/paragraph/review counts differ');
 }catch(e){fail('SOURCE',e.message);}
 return errors;
}
