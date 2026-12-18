import {sanitizeQuoteText} from './quoteSanitizer.js';
// A drift fingerprint, not a cryptographic authenticity claim. No source text in sidecars.
export function paragraphSignature(paragraphs) {
 return fingerprint(JSON.stringify(paragraphs.map(p=>[p.id,p.start,p.end,(p.sentences||[]).map(s=>[s.id,sanitizeQuoteText(s.text||'')])])));
}
function fingerprint(text) {
 let hash=2166136261;for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619);
 return `${text.length}:${hash>>>0}`;
}
function evidenceNodes(toc,sessionId) {
 const nodes=[];
 function walk(list,path='') {for(const [i,n] of (list||[]).entries()) {
  const sourcePath=`${path}/${i}`;
  if(n.sessionId===sessionId&&['qa','lecture'].includes(n.kind)&&Number.isFinite(n.start_time))nodes.push({...n,sourcePath});
  walk(n.children,sourcePath);
 }}
 walk(toc.nodes||toc.sections||[]);return nodes.sort((a,b)=>a.start_time-b.start_time);
}
export function tocKindSignature(toc,sessionId) {return fingerprint(JSON.stringify(evidenceNodes(toc,sessionId).map(n=>[n.id,n.sourcePath,n.paragraphId,n.start_time,n.end_time,n.kind,n.outlineSource,n.reviewStatus])));}
export function deriveQaMarks(toc,paragraphs,sessionId) {
 const nodes=evidenceNodes(toc,sessionId);
 const marks=paragraphs.map(p=>{
  const mark={paragraphId:p.id,start:p.start,end:p.end,kind:'unknown',confidence:'unknown',reviewStatus:'unmarked',reason:'no-structural-evidence',source:null};
  if(!Number.isFinite(p.start)||!Number.isFinite(p.end)||p.end<=p.start)return mark;
  const eligible=nodes.filter(n=>n.start_time<=p.start+0.005);const n=eligible.at(-1);
  if(!n)return mark;
  const duplicates=nodes.filter(x=>Math.abs(x.start_time-n.start_time)<0.01);
  const anchor=paragraphs.find(x=>x.id===n.paragraphId);
  if(duplicates.length!==1||!anchor||Math.abs(anchor.start-n.start_time)>0.005){mark.reason='invalid-source-anchor';return mark;}
  const next=nodes.find(x=>x.start_time>n.start_time+0.005);
  const end=Math.min(Number.isFinite(n.end_time)?n.end_time:Infinity,next?.start_time??Infinity);
  if(p.end>end+0.005){mark.reason='crosses-source-boundary';return mark;}
  return {...mark,kind:n.kind==='qa'?'QA':'MAIN',confidence:'structural',reviewStatus:n.reviewStatus==='confirmed'&&n.outlineSource!=='ai-generated'?'source-confirmed':'pending-review',reason:'existing-toc-kind',source:{sourceId:typeof n.id==='string'&&/^[a-zA-Z0-9_-]+$/.test(n.id)?n.id:null,sourcePath:n.sourcePath,paragraphId:n.paragraphId,start:n.start_time,end:Number.isFinite(end)?end:null,kind:n.kind,outlineSource:['ai-generated','official','human'].includes(n.outlineSource)?n.outlineSource:'unspecified',reviewStatus:['confirmed','pending-review'].includes(n.reviewStatus)?n.reviewStatus:'unspecified'}};
 });
 return {version:1,sessionId,tocSignature:tocKindSignature(toc,sessionId),signature:paragraphSignature(paragraphs),marks};
}
export function matchingMarks(data,paragraphs,toc,sessionId) {
 if(toc&&data?.tocSignature!==tocKindSignature(toc,sessionId))return [];
 if(data?.version!==1||data.signature!==paragraphSignature(paragraphs)||!Array.isArray(data.marks)||data.marks.length!==paragraphs.length)return [];
 return data.marks.every((m,i)=>m&&typeof m==='object'&&m.paragraphId===paragraphs[i].id&&m.start===paragraphs[i].start&&m.end===paragraphs[i].end&&['QA','MAIN','unknown'].includes(m.kind))?data.marks:[];
}
export function qaBlocks(marks) {return marks.filter((m,i)=>m.kind==='QA'&&(i===0||marks[i-1].kind!=='QA'||marks[i-1].source?.sourcePath!==m.source?.sourcePath||marks[i-1].source?.sourceId!==m.source?.sourceId));}
export function nextQa(marks,time) {const blocks=qaBlocks(marks);return blocks.find(m=>m.start>time+0.01)||blocks[0]||null;}
