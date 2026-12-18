// Partial additions only: all source bytes come from the pinned Git snapshot.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
const rows=d=>[...(d?.sentences??[]),...(d?.paragraphs??[]).flatMap(p=>p.sentences??[])];
export function validatePartialGapfill(base,current,ssotPath,{rootDir=process.cwd(),baseRef,headRef}={}){
 const errors=[],fail=message=>errors.push(`PARTIAL_GAPFILL: ${message}`);
 const git=(...args)=>execFileSync('git',args,{cwd:rootDir,encoding:'utf8',maxBuffer:40*1024*1024,stdio:['ignore','pipe','ignore']});
 try{
  if(!baseRef||!headRef)throw Error('pinned base/head required');
  const a=git('rev-parse','--verify','--end-of-options',`${baseRef}^{commit}`).trim();
  const b=headRef==='INDEX'?'':git('rev-parse','--verify','--end-of-options',`${headRef}^{commit}`).trim();
  if(!isDeepStrictEqual(JSON.parse(git('show',`${a}:${ssotPath}`)),base)||!isDeepStrictEqual(JSON.parse(git('show',`${b}:${ssotPath}`)),current))throw Error('session differs from pinned Git snapshot');
  const old=rows(base),now=rows(current),oldMap=new Map(old.map(s=>[s.id,s])),ids=new Set(now.map(s=>s.id));
  if(oldMap.size!==old.length||ids.size!==now.length||now.some(s=>typeof s.id!=='string'||!s.id))throw Error('missing or duplicate ID');
  for(const s of old){const fresh=now.find(n=>n.id===s.id);if(!fresh||fresh.rawText!==s.rawText)fail(`existing rawText changed or removed: ${s.id}`);}
  const added=now.filter(s=>!oldMap.has(s.id)),g=current._meta.gapfill,w=g.window;
  if(!w||!Number.isFinite(w.start)||!Number.isFinite(w.end)||w.start>=w.end||!(base._meta?.untranscribedGaps??[]).some(x=>x.start<=w.start&&x.end>=w.end))throw Error('window must be within a baseline declared gap');
  if(!added.length||g.sentences!==added.length||g.pending!==added.filter(s=>s.reviewNeeded===true).length)fail('declared counts differ');
  const evidence=new Map();
  if(!Array.isArray(g.evidence)||!Array.isArray(g.sources))throw Error('missing evidence/source declaration');
  for(const item of g.evidence){
   if(typeof item.path!=='string'||!item.path.startsWith('reviews/evidence/')||item.path.split('/').some(x=>!x||x==='.'||x==='..')||/[\0:\\]/.test(item.path)||evidence.has(item.path))throw Error('invalid/duplicate evidence path');
   const bytes=git('show',`${b}:${item.path}`);
   if(createHash('sha256').update(bytes).digest('hex')!==item.sha256)throw Error(`evidence digest differs: ${item.path}`);
   evidence.set(item.path,bytes);
  }
  if(g.sources.length!==added.length||new Set(g.sources.map(x=>x.sentenceId)).size!==added.length)fail('source mapping count/IDs differ');
  const used=new Set();
  for(const s of added){
   if(!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start>=s.end||s.start<w.start||s.end>w.end)fail(`outside window: ${s.id}`);
   const m=g.sources.find(x=>x.sentenceId===s.id);
   if(!m||!evidence.has(m.evidencePath)||!Number.isFinite(m.offset)||!Array.isArray(m.segmentIds)||!m.segmentIds.length)throw Error(`missing source: ${s.id}`);
   const segments=JSON.parse(evidence.get(m.evidencePath)).segments;
   if(!Array.isArray(segments)||new Set(segments.map(x=>x.id)).size!==segments.length)throw Error('invalid ASR segments');
   const selected=m.segmentIds.map(id=>{
    const key=`${m.evidencePath}:${id}`;
    if(used.has(key))throw Error('reused source segment');used.add(key);
    const segment=segments.find(x=>x.id===id);
    if(!segment||typeof segment.text!=='string'||!Number.isFinite(segment.start)||!Number.isFinite(segment.end)||segment.start>=segment.end)throw Error('invalid source segment');
    return segment;
   });
   if(selected.some((x,i)=>i&&x.start<selected[i-1].end))fail(`unordered source: ${s.id}`);
   const round=x=>Math.round(x*1000)/1000;
   if(s.rawText!==selected.map(x=>x.text).join(''))fail(`source rawText differs: ${s.id}`);
   if(s.start!==Math.max(w.start,round(selected[0].start+m.offset))||s.end!==Math.min(w.end,round(selected.at(-1).end+m.offset)))fail(`source time differs: ${s.id}`);
  }
  if(g.sources.some(x=>!added.some(s=>s.id===x.sentenceId)))fail('mapping references non-new ID');
 }catch(e){fail(e.message);}
 return errors;
}
