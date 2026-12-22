#!/usr/bin/env node
/**
 * Generate pending-review AI outlines; never publish or promote review status.
 *   node scripts/generate_ai_toc.mjs [--course <directory>] [--sessions 01,18] [--force]
 *   node scripts/generate_ai_toc.mjs --apply-candidates <directory> [--sessions 05]
 *   node scripts/generate_ai_toc.mjs --check [--course <directory>]
 * Passing checkpoints live outside Git in ~/kepan-chaosheng-20261215/checkpoints.
 * Source fingerprints exclude headings and derived review metadata so a completed
 * session can resume without another provider call. A failed attempt never writes
 * the session or its TOC section. Writes use atomic rename per file; resuming repairs
 * a session/TOC interruption using the checkpoint saved before either file changed.
 */
import fs from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {computeSourceDigest} from './content_overview_pipeline.mjs';
const DEFAULT='courses/20261129-朝聖正行開示';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const flags={outlineSource:'ai-generated',reviewStatus:'pending-review'};
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
export function serializeJson(data,format){return JSON.stringify(data,null,format.indent)+format.newline;}
export function detectJsonFormat(original,data=JSON.parse(original)){
 for(const indent of [1,2,4,0])for(const newline of ['\n','']){
  const format={indent,newline,fallback:false};if(serializeJson(data,format)===original)return format;
 }
 return {indent:2,newline:'\n',fallback:true};
}
// Parse token boundaries recursively; JSON.parse validates grammar and escaped strings.
function jsonTokens(text){
 JSON.parse(text);
 let i=0;const spans=new Map(),objects=new Map(),key=p=>JSON.stringify(p);
 const ws=()=>{while(/\s/.test(text[i]||'')&&i<text.length)i++;};
 function string(){const start=i++;while(i<text.length){const c=text[i++];if(c==='\\'){i++;continue;}if(c==='"')return {start,end:i};}throw Error('unterminated JSON string');}
 function value(p){
  ws();const start=i;
  if(text[i]==='{'){
   i++;ws();const members=[];
   if(text[i]!=='}')while(true){ws();const token=string(),name=JSON.parse(text.slice(token.start,token.end));ws();i++;value([...p,name]);members.push({name,start:token.start});ws();if(text[i]!==',')break;i++;}
   const close=i++;objects.set(key(p),{members,close});
  }else if(text[i]==='['){i++;ws();let n=0;if(text[i]!==']')while(true){value([...p,n++]);ws();if(text[i]!==',')break;i++;}i++;
  }else if(text[i]==='"')string();
  else {while(i<text.length&&!/[\s,}\]]/.test(text[i]))i++;}
  spans.set(key(p),{start,end:i});
 }
 value([]);return {spans,objects};
}
const mutablePath=p=>(p.length===1&&p[0]==='lastUpdated')||(p.length===3&&p[0]==='paragraphs'&&Number.isInteger(p[1])&&p[2]==='heading')||
 JSON.stringify(p)===JSON.stringify(['contentOverview','sourceDigest'])||
 JSON.stringify(p)===JSON.stringify(['contentOverview','review','sourceDigest'])||
 JSON.stringify(p)===JSON.stringify(['qualityReview','tocProjection','sourceDigest']);
function withoutMutable(data){
 const copy=structuredClone(data);delete copy.lastUpdated;
 for(const p of copy.paragraphs||[])delete p.heading;
 if(copy.contentOverview){delete copy.contentOverview.sourceDigest;if(copy.contentOverview.review)delete copy.contentOverview.review.sourceDigest;}
 if(copy.qualityReview?.tocProjection)delete copy.qualityReview.tocProjection.sourceDigest;
 return copy;
}
export function serializeSession(original,updated){
 const before=JSON.parse(original);
 if(!isDeepStrictEqual(withoutMutable(before),withoutMutable(updated)))throw Error('unauthorized session change; refusing write');
 const format=detectJsonFormat(original,before);
 if(!format.fallback)return serializeJson(updated,format);
 const {spans,objects}=jsonTokens(original),edits=[];
 function walk(a,b,p=[]){
  if(isDeepStrictEqual(a,b))return;
  if(mutablePath(p)){
   const span=spans.get(JSON.stringify(p));
   if(span){edits.push({...span,text:JSON.stringify(b)});return;}
   if(p[0]!=='paragraphs'||p[2]!=='heading'||b===undefined)throw Error('unsupported missing/deleted digest token; refusing write');
   const obj=objects.get(JSON.stringify(p.slice(0,-1)));
   const example=before.paragraphs.find(x=>Object.hasOwn(x,'heading'));
   const order=example?Object.keys(example):['heading','sentences'];
   const after=order.slice(order.indexOf('heading')+1);
   const next=after.map(name=>obj.members.find(m=>m.name===name)).find(Boolean);
   if(next)edits.push({start:next.start,end:next.start,text:'"heading": '+JSON.stringify(b)+','});
   else edits.push({start:obj.close,end:obj.close,text:(obj.members.length?',':'')+'"heading": '+JSON.stringify(b)});
   return;
  }
  for(const k of new Set([...Object.keys(a||{}),...Object.keys(b||{})]))walk(a?.[k],b?.[k],[...p,Array.isArray(b)?Number(k):k]);
 }
 walk(before,updated);
 let result=original;for(const e of edits.sort((a,b)=>b.start-a.start))result=result.slice(0,e.start)+e.text+result.slice(e.end);
 if(!isDeepStrictEqual(JSON.parse(result),updated))throw Error('token-preserving verification failed; refusing write');
 return result;
}
function writeSession(file,original,updated){
 const text=serializeSession(original,updated);
 fs.writeFileSync(`${file}.tmp`,text);fs.renameSync(`${file}.tmp`,file);
}
export function orderedSessions(sessions){return [...sessions].sort((a,b)=>(a.displayOrder??parseInt(a.sessionId,10))-(b.displayOrder??parseInt(b.sessionId,10)));}
// Keep full candidate histories in external checkpoints, not the review summary.
export function compactReport(report){
 function compact(value){
  if(Array.isArray(value))return value.map(compact);
  if(!value||typeof value!=='object')return value;
  return Object.fromEntries(Object.entries(value).map(([key,v])=>[key,key==='history'&&Array.isArray(v)?v.map(({nodes,...summary})=>compact(summary)):compact(v)]));
 }
 return compact(report);
}
export function serializeReport(report){
 const compact=compactReport(report);
 function render(value,p=[],depth=0){
  // One line per attempt and archived session; preserve every remaining field.
  if(p.at(-2)==='history'||(p.includes('previousFailedRuns')&&p.at(-2)==='sessions'))return JSON.stringify(value);
  if(!value||typeof value!=='object')return JSON.stringify(value);
  const array=Array.isArray(value),entries=Object.entries(value);
  if(!entries.length)return array?'[]':'{}';
  const indent='  '.repeat(depth+1),close='  '.repeat(depth);
  return (array?'[':'{')+'\n'+entries.map(([k,v])=>indent+(array?'':JSON.stringify(k)+': ')+render(v,[...p,k],depth+1)).join(',\n')+'\n'+close+(array?']':'}');
 }
 return render(compact)+'\n';
}
function writeReport(file,report){
 fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(`${file}.tmp`,serializeReport(report));fs.renameSync(`${file}.tmp`,file);
}
export function aggregateGeneratedBy(sections){return [...new Set(sections.map(s=>s.generatedBy))].join('; ');}
function write(p,data,format={indent:2,newline:'\n'}){fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(`${p}.tmp`,serializeJson(data,format));fs.renameSync(`${p}.tmp`,p);}
const round=x=>Math.round(x*100)/100;
// Conservative basic simplified-only character check; not a full linguistic conversion.
const simplified=/[这学习说为无与国发经观实应从时问见听体觉对归开关门众圣义师讲论书转处来过还让认种现爱乐气万东会觉难层数术证识断灭愿]/u;
export function validateNodes(nodes,session,meta){
 const errors=[],warnings=['Traditional Chinese: basic common simplified-only character list; not a complete dictionary.'];
 const d=meta.durationSec,short=d<900,max=meta.title.includes('問答')?15:14;
 if(!Number.isFinite(d)||d<=0)errors.push('invalid duration');
 if(!Array.isArray(nodes))return {passed:false,errors:['nodes must be an array'],warnings};
 if(short ? nodes.length<1||nodes.length>2 : nodes.length<3||nodes.length>max)errors.push(`count must be ${short?'1..2':`3..${max}`}`);
 // Lee's six-rule authorization: preserve independent questions; a QA-majority
 // session may average 6..7 minutes. Keep the ordinary range for lectures and
 // sparse QA, and retain all count/spacing/title/coverage protections below.
 const density=d/nodes.length;
 const qaDensityException=!short&&meta.title.includes('問答')&&nodes.length>=3&&
  nodes.filter(n=>n.kind==='qa').length/nodes.length>=2/3&&density>=360&&density<420;
 if(!short&&(density<420||density>780)&&!qaDensityException)errors.push(`density duration/count=${density} must be 420..780`);
 if(qaDensityException)warnings.push('QA density exception: independent questions, >=2/3 QA nodes, average >=360 seconds');
 const paragraphs=new Map(session.paragraphs.map(p=>[p.id,p])),seen=new Set(),starts=[];
 for(const [i,n] of nodes.entries()){
  const p=paragraphs.get(n.paragraphId);
  if(!p){errors.push(`unknown paragraphId ${n.paragraphId}`);continue;}
  if(seen.has(p.id))errors.push(`duplicate paragraphId ${p.id}`);seen.add(p.id);
  const t=round(p.start);starts.push(t);
  if(!Number.isFinite(t)||t<0||t>d)errors.push(`invalid start ${p.id}`);
  if('start_time' in n&&n.start_time!==t)errors.push(`start_time mismatch ${p.id}`);
  if(i>0&&[...(p.sentences||[]).map(s=>s.text||'').join('')].length<40&&p.end-p.start<20)errors.push(`short transition ${p.id}`);
  const title=typeof n.title==='string'?n.title:'';
  if(!title.trim()||[...title].length>18)errors.push(`title length ${p.id}: 1..18`);
  if(simplified.test(title))errors.push(`simplified title ${p.id}: ${title}`);
  if(!['qa','lecture'].includes(n.kind))errors.push(`invalid kind ${p.id}`);
  if(n.kind==='qa'&&(!title.startsWith('問答：')||[...title.slice(3)].length<1||[...title.slice(3)].length>12))errors.push(`qa title format ${p.id}: ${JSON.stringify(title)}; core length ${[...title.slice(3)].length}, requires prefix 問答： and 1..12 code points`);
  if(n.kind==='lecture'&&title.startsWith('問答：'))errors.push(`lecture title uses qa prefix ${p.id}`);
  if('end_time' in n)errors.push('end_time forbidden');
 }
 if(starts[0]>d*.1)errors.push(`first start ${starts[0]} exceeds 10% (${d*.1})`);
 const gaps=starts.slice(1).map((t,i)=>t-starts[i]);
 for(const [i,g] of gaps.entries()){
  // Lee's six-rule authorization: preserve distinct short student questions.
  // Require a recorded invitation at the NEXT paragraph's opening; a QA label
  // alone cannot exempt a continuing answer or teacher's own follow-up.
  const opening=paragraphs.get(nodes[i+1].paragraphId)?.sentences?.[0]?.text||'';
  const qaSpacingException=meta.title.includes('問答')&&nodes[i].kind==='qa'&&nodes[i+1].kind==='qa'&&
   g>=60&&g<90&&/^(?:還有嗎[？?]|來[，、].{0,12}請說[。！!？?]?)/u.test(opening);
  if(qaSpacingException)warnings.push(`QA spacing exception: explicit next-question invitation, gap ${g}`);
  else if(g<90||g>1500)errors.push(`gap ${g} must be 90..1500 (strictly increasing)`);
 }
 const tail=d-starts.at(-1);
 if(tail>1500)errors.push(`tail gap ${tail} exceeds 1500`);
 if(!short&&tail<60)errors.push('last start must be <= duration-60');
 const sentences=new Map(session.paragraphs.flatMap(p=>p.sentences||[]).map(s=>[s.id,s]));
 for(const [i,mp] of (session.contentOverview?.mainPoints||[]).entries()){
  const matches=[];
  for(const e of mp.evidence||[]){const s=sentences.get(e.sentenceId);if(s)matches.push(s);else warnings.push(`mainPoint ${i+1} evidence missing: ${e.sentenceId}`);}
  if(!matches.length)warnings.push(`mainPoint ${i+1} has no alignable evidence`);
  else if(!matches.some(s=>Number.isFinite(s.start)&&s.start>=starts[0]&&s.start<=d))errors.push(`mainPoint ${i+1} coverage before first node or outside duration`);
 }
 return {passed:errors.length===0,errors,warnings,firstNodePercent:starts[0]/d*100,maxGap:Math.max(0,...gaps,tail),nodeCount:nodes.length};
}
export function makeSection(nodes,session,meta,generatedBy='MiniMax-M3'){
 const children=nodes.map((n,i)=>({id:`s${meta.sessionId}-k${i+1}`,title:n.title,sessionId:meta.sessionId,paragraphId:n.paragraphId,start_time:round(session.paragraphs.find(p=>p.id===n.paragraphId).start),kind:n.kind,...flags}));
 return {id:`s${meta.sessionId}`,title:meta.title,sessionId:meta.sessionId,start_time:children[0].start_time,...flags,generatedBy,children};
}
export function taipeiTimestamp(now=new Date()){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
 return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}
export function syncHeadings(session,section,lastUpdated=taipeiTimestamp()){
 const out=structuredClone(session),titles=new Map(section.children.map(n=>[n.paragraphId,n.title]));
 out.lastUpdated=lastUpdated;
 const old=session.contentOverview?.sourceDigest;
 for(const p of out.paragraphs){if(Object.hasOwn(p,'heading'))p.heading=null;if(titles.has(p.id))p.heading=titles.get(p.id);}
 if(out.contentOverview){const next=computeSourceDigest(out);out.contentOverview.sourceDigest=next;
  if(old!==undefined&&out.contentOverview.review?.sourceDigest===old)out.contentOverview.review.sourceDigest=next;
  if(old!==undefined&&out.qualityReview?.tocProjection?.sourceDigest===old)out.qualityReview.tocProjection.sourceDigest=next;
 }
 if(JSON.stringify(out.paragraphs.map(p=>p.sentences))!==JSON.stringify(session.paragraphs.map(p=>p.sentences)))throw Error('text/rawText/sentences changed; refusing write');
 return out;
}
function rejectCanonical(toc){if(toc.outlineSource==='canonical')throw Error('canonical toc is protected');}
export function checkCourse(dir){
 const course=read(path.join(dir,'course.json')),toc=read(path.join(dir,'toc.json')),errors=[];
 rejectCanonical(toc);
 if(toc.courseId!==course.courseId||toc.courseTitle!==course.title||toc.generatedBy!==aggregateGeneratedBy(toc.sections)||toc.outlineSource!==flags.outlineSource||toc.reviewStatus!==flags.reviewStatus)errors.push('root contract mismatch');
 function noEnd(v){if(v&&typeof v==='object'){if(Object.hasOwn(v,'end_time'))errors.push('end_time forbidden');for(const x of Object.values(v))noEnd(x);}}noEnd(toc);
 if(toc.sections.length!==course.sessions.length)errors.push('sections count mismatch');
 if(JSON.stringify(toc.sections.map(s=>s.sessionId))!==JSON.stringify(orderedSessions(course.sessions).map(s=>s.sessionId)))errors.push('sections order/membership mismatch');
 for(const meta of course.sessions){
  const section=toc.sections.find(s=>s.sessionId===meta.sessionId),s=read(path.join(dir,'sessions',`session_${meta.sessionId}.json`));
  if(!section||section.sessionId!==meta.sessionId){errors.push(`missing session ${meta.sessionId}`);continue;}
  if(typeof section.generatedBy!=='string'||!section.generatedBy.trim())errors.push(`${meta.sessionId}: missing generatedBy`);
  const gate=validateNodes(section.children,s,meta);errors.push(...gate.errors.map(e=>`${meta.sessionId}: ${e}`));
  if(JSON.stringify(section)!==JSON.stringify(makeSection(section.children,s,meta,section.generatedBy)))errors.push(`${meta.sessionId}: section contract mismatch`);
  if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s.lastUpdated||''))errors.push(`${meta.sessionId}: invalid lastUpdated`);
  if(meta.lastUpdated!==undefined&&meta.lastUpdated!==s.lastUpdated)errors.push(`${meta.sessionId}: course lastUpdated mismatch`);
  const expected=syncHeadings(s,section,s.lastUpdated);
  if(JSON.stringify(s)!==JSON.stringify(expected))errors.push(`${meta.sessionId}: heading/digest mismatch`);
  if(s.contentOverview?.sourceDigest!==computeSourceDigest(s))errors.push(`${meta.sessionId}: digest missing/stale`);
 }
 return errors;
}
export function buildPrompt(session,meta){
 const target=meta.durationSec<900?2:Math.max(3,Math.min(meta.title.includes('問答')?15:14,Math.round(meta.durationSec/(meta.title.includes('問答')?540:600))));
 return {title:meta.title,durationSec:meta.durationSec,targetNodeCount:target,mainPoints:(session.contentOverview?.mainPoints||[]).map(p=>p.text),paragraphs:session.paragraphs.map(p=>{const text=(p.sentences||[]).map(s=>s.text).join('');return {id:p.id,start:round(p.start),end:p.end,speaker:p.speaker,text:[...text].slice(0,800).join('')+([...text].length>800?'【本段超過800字，已截斷】':'')};})};
}
const instructions=`你是繁體中文佛法講記科判編輯。只輸出 JSON：{"nodes":[{"paragraphId":"p-001","title":"...","kind":"lecture"}]}，不要 markdown fence。
標題繁體中文 ≤18 字，忠實於該段起的新話題，不編造逐字稿沒有的內容；邊界選新話題／新提問的起點段。僅學員獨立提問標 qa，每個獨立提問一條「問答：<核心問題>」，核心問題1..12字（例如「問答：如何依止師長」，請用短詞組，不能整句照搬長問題），同題追問合併；法師自問、追問與延伸開示用 lecture；心得分享一人一節，僅相鄰且皆約2–3分鐘內可合併；不為湊上限合併不同主題或不同人分享，13–14節須有全文驗證理由；kind 僅 lecture 或 qa。開場稱念／集合等儀式行政可併入第一節或獨立一節但不要多節；結尾迴向／行政通知可獨立一節。
硬閘門：短講 duration<900 時1..2節（目標2，純儀式允許1）；其餘3..14節（標題含問答上限15），duration/節數須420..780秒；標題含問答且至少三分之二節點是學員獨立提問時，為保留不同提問允許平均360..420秒，須記錄逐條全文證據，不得把法師設問改qa來湊比例。首節點start<=duration*0.10，且每條mainPoint至少一個evidence須在首節點之後，所以優先從首段開始。節點時間取paragraph.start四捨五入2位，依時間嚴格遞增，相鄰間距90..1500秒；僅問答場連續兩個學員獨立qa且下一錨點段首明有「還有嗎？」或「來，…請說」邀下一人時，允許60..90秒並記WARN及全文證據，同題追問仍須合併。尾距<=1500秒，長講末節點<=duration-60（短講豁免）。不得重複paragraphId。除首節點外，邊界段文字至少40字或段時長>=20秒。請自行檢查並符合所有硬閘門。`;
function legacyFingerprint(s,meta){const source=structuredClone(s);for(const p of source.paragraphs)delete p.heading;delete source.contentOverview;delete source.qualityReview;return createHash('sha256').update(JSON.stringify({source,meta,mainPoints:s.contentOverview?.mainPoints})).digest('hex');}
export function fingerprint(s,meta){
 const source=structuredClone(s),metadata={...meta};delete source.lastUpdated;delete metadata.lastUpdated;
 return legacyFingerprint(source,metadata);
}
// Replace existing scalar tokens without changing whitespace, key order or number spellings.
export function serializeCourse(original,updated){
 const before=JSON.parse(original),{spans}=jsonTokens(original),edits=[];
 const allowed=p=>(p.length===1&&['updatedAt','lastCorrectionDate'].includes(p[0]))||
  (p.length===3&&p[0]==='sessions'&&Number.isInteger(p[1])&&p[2]==='lastUpdated');
 function walk(a,b,p=[]){
  if(isDeepStrictEqual(a,b))return;
  if(allowed(p)){
   const span=spans.get(JSON.stringify(p));if(!span)throw Error('missing course timestamp token; refusing write');
   edits.push({...span,text:JSON.stringify(b)});return;
  }
  if(!a||!b||typeof a!=='object'||typeof b!=='object')throw Error('unauthorized course change; refusing write');
  for(const k of new Set([...Object.keys(a),...Object.keys(b)]))walk(a[k],b[k],[...p,Array.isArray(b)?Number(k):k]);
 }
 walk(before,updated);let result=original;
 for(const e of edits.sort((a,b)=>b.start-a.start))result=result.slice(0,e.start)+e.text+result.slice(e.end);
 if(!isDeepStrictEqual(JSON.parse(result),updated))throw Error('course token-preserving verification failed');
 return result;
}
function backup(dir,reportDir){
 const p=path.join(reportDir,'old-headings-backup.json');
 if(fs.existsSync(p)){const rows=read(p);if(!Array.isArray(rows)||!rows.length||rows.some(r=>!['18','19','20'].includes(r.sessionId)||!r.paragraphId||typeof r.heading!=='string'||!Number.isFinite(r.start)))throw Error('invalid original heading backup; refusing overwrite');return;} // immutable original backup
 const rows=['18','19','20'].flatMap(sessionId=>read(path.join(dir,'sessions',`session_${sessionId}.json`)).paragraphs.filter(p=>p.heading).map(p=>({sessionId,paragraphId:p.id,start:p.start,heading:p.heading})));
 write(p,rows);
}
async function main(){
 const args=process.argv.slice(2);const value=k=>{const i=args.indexOf(k);if(i<0)return undefined;if(!args[i+1]||args[i+1].startsWith('--'))throw Error(`missing value ${k}`);return args[i+1];};
 const dir=path.resolve(value('--course')||DEFAULT),tocPath=path.join(dir,'toc.json'),course=read(path.join(dir,'course.json'));let toc=read(tocPath);rejectCanonical(toc);
 if(args.includes('--check')){const errors=checkCourse(dir);console.log(JSON.stringify({passed:!errors.length,errors},null,2));if(errors.length)process.exitCode=1;return;}
 const locked=read(path.join(ROOT,'config/locked-sessions.json')).locked;
 if(course.sessions.some(s=>locked.some(l=>path.resolve(ROOT,l.relativePath)===path.join(dir,'sessions',`session_${s.sessionId}.json`))))throw Error('course contains protected locked session');
 let selected=value('--sessions')?.split(',');
 const candidateDir=value('--apply-candidates'),candidates=new Map();
 if(candidateDir){
  for(const meta of course.sessions){
   if(selected&&!selected.includes(meta.sessionId))continue;
   const source=path.resolve(candidateDir,`session_${meta.sessionId}.candidate.json`);
   if(!fs.existsSync(source)){if(selected)throw Error(`missing candidate ${source}`);continue;}
   const c=read(source),session=read(path.join(dir,'sessions',`session_${meta.sessionId}.json`)),gate=validateNodes(c.nodes,session,meta);
   if(typeof c.generatedBy!=='string'||!c.generatedBy.trim())gate.errors.push('candidate generatedBy required');
   if(gate.errors.length)throw Error(`${source}: ${JSON.stringify(gate.errors)}`);
   candidates.set(meta.sessionId,{...c,source});
  }
  if(!candidates.size)throw Error('no candidates found');
  selected=[...candidates.keys()];
 }if(selected?.some(id=>!course.sessions.some(s=>s.sessionId===id)))throw Error('unknown --sessions');
 const reportDir=path.join(ROOT,'reviews/kepan-chaosheng-20261215'),checkpointDir=path.join(os.homedir(),'kepan-chaosheng-20261215/checkpoints');
 const reportPath=path.join(reportDir,'generation-report.json');const report=fs.existsSync(reportPath)?read(reportPath):{generatedBy:'MiniMax-M3',sessions:{}};
 const priorFailures=Object.fromEntries(Object.entries(report.sessions).filter(([,s])=>s.status==='failed'));
 if(Object.keys(priorFailures).length){report.previousFailedRuns??=[];report.previousFailedRuns.push({recordedAt:new Date().toISOString(),sessions:priorFailures});}
 if(course.courseId==='cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770')backup(dir,reportDir);
 const sections=new Map((toc.sections||[]).map(s=>[s.sessionId,s]));let failed=false;
 const timestamp=taipeiTimestamp(),coursePath=path.join(dir,'course.json');
 for(const meta of course.sessions){
  if(selected&&!selected.includes(meta.sessionId))continue;
  const file=path.join(dir,'sessions',`session_${meta.sessionId}.json`),original=fs.readFileSync(file,'utf8'),session=JSON.parse(original);
  const format=detectJsonFormat(original,session),originalFormat=`${format.indent?format.indent+'-space':'compact'}${format.newline?' + final newline':' without final newline'}${format.fallback?' (token-preserving)':''}`;
  const digest=fingerprint(session,meta),cp=path.join(checkpointDir,`session_${meta.sessionId}.json`);let checkpoint;
  if(!args.includes('--force')&&fs.existsSync(cp)){const c=read(cp);if(c.passed&&(c.sourceFingerprint===digest||c.sourceFingerprint===legacyFingerprint(session,meta))&&validateNodes(c.nodes,session,meta).passed)checkpoint=c;}
  if(candidateDir){const c=candidates.get(meta.sessionId);checkpoint={passed:true,sourceFingerprint:digest,nodes:c.nodes,attempts:1,generatedBy:c.generatedBy,history:[{attempt:1,source:c.source,generatedBy:c.generatedBy,...validateNodes(c.nodes,session,meta)}]};write(cp,checkpoint);}
  if(!checkpoint&&args.includes('--checkpoint-only'))throw Error(`session ${meta.sessionId}: valid checkpoint required; provider calls disabled`);
  const history=[];
  if(!checkpoint)for(let attempt=1;attempt<=3;attempt++){
   console.log(`session ${meta.sessionId} attempt ${attempt}`);
   let gate;
   try{
    const request={model:'MiniMax-M3',instructions,input:JSON.stringify({...buildPrompt(session,meta),retryErrors:history.at(-1)?.errors||[],previousCandidate:history.at(-1)?.nodes}),max_output_tokens:6000,temperature:.1,top_p:.9,tool_choice:'none',prompt_cache_key:`ai-toc-${course.courseId}-${meta.sessionId}`};
    const result=spawnSync(process.execPath,[path.join(ROOT,'scripts/minimax_responses_call.mjs')],{input:JSON.stringify(request),encoding:'utf8',maxBuffer:8*1024*1024,timeout:360000});
    if(result.error)throw result.error;if(result.status!==0)throw Error(result.stderr.trim()||`helper exited ${result.status}`);
    const response=JSON.parse(result.stdout);if(response.model&&!response.model.startsWith('MiniMax-M3'))throw Error(`unexpected provider model ${response.model}`);
    const {nodes}=JSON.parse(response.outputText);gate=validateNodes(nodes,session,meta);history.push({attempt,...gate,nodes,model:response.model,usage:response.usage});
    if(gate.passed){checkpoint={passed:true,sourceFingerprint:digest,nodes,attempts:attempt,history,generatedBy:'MiniMax-M3'};write(cp,checkpoint);break;}
   }catch(e){gate={passed:false,errors:[e.message],warnings:[]};history.push({attempt,...gate});}
   console.log(JSON.stringify(gate));
   report.sessions[meta.sessionId]={status:'retrying',attempts:attempt,history};writeReport(reportPath,report);
   if(attempt<3)await new Promise(resolve=>setTimeout(resolve,attempt*2000));
  }
  if(!checkpoint){failed=true;report.sessions[meta.sessionId]={status:'failed',attempts:history.length,nodeCount:history.at(-1)?.nodeCount??0,passed:false,errors:history.at(-1)?.errors??[],warnings:history.at(-1)?.warnings??[],history};writeReport(reportPath,report);continue;}
  checkpoint.sourceFingerprint=digest;write(cp,checkpoint);
  const generatedBy=checkpoint.generatedBy??'MiniMax-M3';
  const gate=validateNodes(checkpoint.nodes,session,meta),section=makeSection(checkpoint.nodes,session,meta,generatedBy),updated=syncHeadings(session,section,timestamp);
  writeSession(file,original,updated);
  meta.lastUpdated=updated.lastUpdated;course.updatedAt=timestamp;course.lastCorrectionDate=timestamp.slice(0,10);
  const courseText=serializeCourse(fs.readFileSync(coursePath,'utf8'),course);
  fs.writeFileSync(`${coursePath}.tmp`,courseText);fs.renameSync(`${coursePath}.tmp`,coursePath);
  sections.set(meta.sessionId,section);
  toc={courseId:course.courseId,courseTitle:course.title,...flags,generatedBy:aggregateGeneratedBy(orderedSessions(course.sessions).map(s=>sections.get(s.sessionId)).filter(Boolean)),sections:orderedSessions(course.sessions).map(s=>sections.get(s.sessionId)).filter(Boolean)};write(tocPath,toc);
  report.sessions[meta.sessionId]={status:'passed',generatedBy,originalFormat,attempts:checkpoint.attempts,checkpoint:cp,history:checkpoint.history,...gate};report.generatedBy=aggregateGeneratedBy(toc.sections);
  if(toc.sections.some(s=>s.generatedBy?.includes('quota fallback')))report.note??='MiniMax Token Plan quota exhausted: HTTP 500 / 2056: 已达到 Token Plan 用量上限：请升级 Token Plan 套餐或购买积分补充用量。 (2056) (original provider error; see previousFailedRuns). Remaining candidates generated by Codex under the same validateNodes gate; pending independent review.';
  writeReport(reportPath,report);
  console.log(`session ${meta.sessionId} PASS (${gate.nodeCount} nodes)`);
 }
 if(failed)process.exitCode=1;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(e.stack);process.exitCode=1;});
