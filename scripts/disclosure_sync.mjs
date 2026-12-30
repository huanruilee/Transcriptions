#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {pathToFileURL} from 'node:url';
export const DEFAULT_COURSE='courses/20261129-朝聖正行開示';
export const BEGIN='<!-- BEGIN GENERATED DISCLOSURE -->', END='<!-- END GENERATED DISCLOSURE -->';
export const PENDING_BEGIN='<!-- BEGIN GENERATED PENDING LISTS -->', PENDING_END='<!-- END GENERATED PENDING LISTS -->';
function oneLine(value){return (typeof value==='string'?value:'').replace(/\s+/gu,' ').trim();}
// Per-sentence detail for the generated §A list; order matches stats().pendingIds.
export function pendingDetails(session){
 const out=[];
 for(const p of session.paragraphs)for(const s of p.sentences)if(s.reviewNeeded===true){
  out.push({id:s.id,start:typeof s.start==='number'?s.start:null,end:typeof s.end==='number'?s.end:null,text:oneLine(s.text),reviewNote:oneLine(s.reviewNote),uncertainty:oneLine(s.uncertainty)});
 }
 return out;
}
function pendingItem(index,x){
 const span=x.start!==null&&x.end!==null?` ${x.start}–${x.end}秒`:'';
 const lines=[`${index}. \`${x.id}\`${span}：${x.reviewNote||'（無 reviewNote）'}`];
 if(x.text)lines.push(`   正文：${x.text}`);
 if(x.uncertainty)lines.push(`   - 待核依據：${x.uncertainty}`);
 return lines;
}
// §A is rebuilt from session JSON: one subsection per lecture, one item per
// reviewNeeded sentence, so heading count = item count = SSOT count.
export function pendingListsSection(all,details){
 const lines=[PENDING_BEGIN,'## A. 句級待人工聽核（全課程逐講逐筆清單；SSOT＝各 session JSON reviewNeeded，由 scripts/disclosure_sync.mjs 自動重產，勿手改）',''];
 for(const [id,d] of all){
  const list=details.get(id)??[];
  if(list.length!==d.pending)throw Error(`pending detail count differs from SSOT for session ${id}`);
  lines.push(`### session_${id}（${d.pending} 句）`,'');
  if(!list.length)lines.push('（現行無待聽核句）');
  else list.forEach((x,i)=>lines.push(...pendingItem(i+1,x)));
  lines.push('');
 }
 lines.push(PENDING_END);
 return lines.join('\n');
}
export function stats(session){
 if(!Array.isArray(session.paragraphs))throw Error('paragraphs must be an array');
 const sentences=session.paragraphs.flatMap(p=>{if(!Array.isArray(p.sentences))throw Error('sentences must be an array');return p.sentences;});
 const ids=new Set();for(const s of sentences){if(typeof s.id!=='string'||!s.id||ids.has(s.id)||typeof s.rawText!=='string')throw Error('invalid/duplicate sentence id or missing rawText');ids.add(s.id);}
 const pendingIds=sentences.filter(s=>s.reviewNeeded===true).map(s=>s.id);
 return {sentences:sentences.length,paragraphs:session.paragraphs.length,pending:pendingIds.length,pendingIds,generatedBy:'scripts/disclosure_sync.mjs'};
}
// Only present-tense whole-session claims. Historical transitions, subsets,
// source-segment counts and quoted evidence remain untouched.
export function rewriteNotice(text,d){
 const n=d.sentences,p=d.paragraphs,k=d.pending, pct=n?(100*k/n).toFixed(2):'0.00';
 return text
 .replace(/(讀者正文共\s*)\d+\s*句、\d+\s*段/gu,`$1${n} 句、${p} 段`)
 .replace(/(現行待聽核\s*)\d+\s*句（[\d.]+%）/gu,`$1${k} 句（${pct}%）`)
 .replace(/(\d+\s*句／\d+\s*段／\d+\s*句待核)（\d+\/\d+，約 [\d.]+%）/gu,`$1（${k}/${n}，約 ${pct}%）`)
 .replace(/(即上列\s*)\d+\s*句/gu,`$1${k} 句`)
 .replace(/(不在上述\s*)\d+\s*句待聽核內/gu,`$1${k} 句待聽核內`)
 .replace(/(另有 (\d+) 句低密度轉寫未列入待聽核[\s\S]*?合計 )\d+／\d+ 句（[\d.]+%）/gu,(_,prefix,extra)=>`${prefix}${k+Number(extra)}／${n} 句（${n?(100*(k+Number(extra))/n).toFixed(2):'0.00'}%）`)
 .replace(/(最終正文\s*)\d+\s*句/gu,`$1${n} 句`)
 .replace(/(自動重組（)\d+\s*段/gu,`$1${p} 段`)
 .replace(/\d+\s*句／\d+\s*段／(?:待核\s*\d+\s*句|\d+\s*句待核)/gu,`${n} 句／${p} 段／${k} 句待核`)
 .replace(/(全文\s*)\d+\s*段\s*\d+\s*句/gu,`$1${p} 段 ${n} 句`)
 .replace(/((?:本講正文|正文|整併後為|最終正文為|最終正文)\s*)\d+\s*句([、／])\d+\s*段/gu,`$1${n} 句$2${p} 段`)
 .replace(/((?:本版|全講|全稿|全文|因此本版為|全部)\s*)\d+\s*句/gu,`$1${n} 句`)
 .replace(/\d+\s*[／/]\s*\d+\s*句((?:標記)?待(?:人工)?聽核)(?:（[\d.]+%）)?/gu,`${k}／${n} 句$1（${pct}%）`)
 .replace(/(待聽核句數\s*)\d+\s*[／/]\s*\d+\s*句（[\d.]+%）/gu,`$1${k}／${n} 句（${pct}%）`)
 .replace(/(待聽核\s*)\d+\s*([／/])\s*\d+\s*句（[\d.]+%）/gu,`$1${k}$2${n} 句（${pct}%）`)
 .replace(/(待聽核句[（(])\d+\s*句([）)])/gu,`$1${k} 句$2`)
 .replace(/((?:全文仍有|本批仍有|目前待聽核|現行待聽核|現行|待聽核)\s*)\d+\s*句(?=[，。；（]|標記待人工聽核)/gu,`$1${k} 句`)
 .replace(/(?<![\d／/])\d+\s*句((?:明示待核|標記待聽核|標為待聽核))/gu,`${k} 句$1`)
 .replace(/\d+\s*句的\s*[\d.]+%/gu,`${n} 句的 ${pct}%`)
 .replace(/(佔全講\s*)\d+\s*句的\s*[\d.]+%/gu,`$1${n} 句的 ${pct}%`)
 .replace(/(全講\s*)\d+\s*句/gu,`$1${n} 句`)
 .replace(/(實列本批\s*)\d+\s*句待聽核/gu,`$1${k} 句待聽核`)
 .replace(/(## A\. 句級待(?:人工聽核|核)（)\d+\s*句/gu,`$1${k} 句`);
}
export function rewriteCourseNotice(text,all){
 const names=['一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四','十五','十六','十七','十八','十九','二十','二十一','二十二','二十三','二十四','二十五','二十六'];
 return text.replace(/第([一二三四五六七八九十]+)講([\s\S]*?)(?= 第[一二三四五六七八九十]+講|$)/gu,(whole,name,body)=>{
 const d=all.get(String(names.indexOf(name)+1).padStart(2,'0'));if(!d)return whole;
 const out=rewriteNotice(body,d);
 return `第${name}講${out.replace(/(待聽核句[（(]\d+\s*句[）)][:：])[^。\n]*/gu,(m,h)=>h+(d.pendingIds.length?d.pendingIds.join('、'):''))}`;
 });
}
export function rewritePending(text,all,details){
 const rewritten=text.split(/(?=^# session_\d+：)/mu).map((part,i)=>{
 const id=part.match(/^# session_(\d+)：/mu)?.[1]??(i===0?'01':null);
 return all.has(id)?rewriteNotice(part,all.get(id)):part;
 }).join('');
 if(!details)return rewritten;
 const block=pendingListsSection(all,details);
 const begins=rewritten.split(PENDING_BEGIN).length-1,ends=rewritten.split(PENDING_END).length-1;
 if(begins!==ends||begins>1)throw Error('invalid generated pending list markers');
 if(!begins)return block+'\n\n'+rewritten;
 const start=rewritten.indexOf(PENDING_BEGIN),end=rewritten.indexOf(PENDING_END);
 return rewritten.slice(0,start)+block+rewritten.slice(end+PENDING_END.length);
}
export function stripGenerated(text){const begins=text.split(BEGIN).length-1,ends=text.split(END).length-1;if(begins!==ends||begins>1)throw Error('invalid generated disclosure markers');return text.replace(new RegExp(`${BEGIN}[\\s\\S]*?${END}\\n?`,'u'),'');}
// Reject unknown JSON formatting rather than silently reformatting the file.
function jsonText(original,data){
 const indent=original.match(/\n([ \t]+)"/)?.[1]??2;
 const suffix=original.endsWith('\n')?'\n':'';
 const parsed=JSON.parse(original);
 if(JSON.stringify(parsed,null,indent)+suffix!==original)return patchJson(original,data);
 return JSON.stringify(data,null,indent)+suffix;
}
// Token spans let noncanonical JSON retain its original whitespace and key order.
export function patchJson(source,target){
 let pos=0;const edits=[],indent=source.match(/\n([ \t]+)"/)?.[1]??'  ';
 const ws=()=>{while(pos<source.length&&/\s/u.test(source[pos]))pos++;};
 function string(){pos++;while(pos<source.length){if(source[pos]==='\\'){pos+=2;continue;}if(source[pos++]==='"')break;}}
 function token(wanted){
 ws();const start=pos,c=source[pos],editStart=edits.length;
 if(c==='{'||c==='['){const object=c==='{',close=object?'}':']';pos++;ws();let index=0,lastValueEnd=pos;const seen=new Set();
 while(source[pos]!==close){let key=index++;if(object){const begin=pos;string();key=JSON.parse(source.slice(begin,pos));seen.add(key);ws();pos++;}
 token(wanted?.[key]);lastValueEnd=pos;ws();if(source[pos]===','){pos++;ws();}else break;}
 const end=++pos,actual=JSON.parse(source.slice(start,end));
 if(!object&&(!Array.isArray(wanted)||actual.length!==wanted.length)||object&&Object.keys(actual).some(k=>!Object.hasOwn(wanted??{},k))){edits.length=editStart;edits.push({start,end,text:JSON.stringify(wanted)});return;}
 if(object&&wanted){const added=Object.keys(wanted).filter(k=>!seen.has(k));if(added.length){const lineStart=source.lastIndexOf('\n',start)+1,base=source.slice(lineStart,start).match(/^[ \t]*/u)[0],child=base+indent;const value=added.map(k=>child+JSON.stringify(k)+': '+JSON.stringify(wanted[k],null,indent).replace(/\n/gu,'\n'+child)).join(',\n');edits.push({start:lastValueEnd,end:end-1,text:(seen.size?',':'')+'\n'+value+'\n'+base});}}
 return;}
 if(c==='"')string();else while(pos<source.length&&!/[\s,}\]]/u.test(source[pos]))pos++;
 const actual=JSON.parse(source.slice(start,pos));if(wanted!==undefined&&!isDeepStrictEqual(actual,wanted))edits.push({start,end:pos,text:JSON.stringify(wanted)});
 }
 token(target);for(const e of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,e.start)+e.text+source.slice(e.end);
 if(!isDeepStrictEqual(JSON.parse(source),target))throw Error('patchJson post-condition failed');return source;
}
export function assertPendingNarrative(text,d){
 for(const match of text.matchAll(/待聽核句[（(]\d+\s*句[）)][:：]([^。\n]*)/gu)){
 const ids=match[1].split('、').map(x=>x.trim());
 if(!isDeepStrictEqual(ids,d.pendingIds))throw Error('embedded pending id list differs from SSOT');
 }
}
export function generate(read,course=DEFAULT_COURSE){
 const output=new Map(),all=new Map(),details=new Map();const coursePath=`${course}/course.json`,orig=read(coursePath),catalog=JSON.parse(orig);
 for(const entry of catalog.sessions){
 const id=String(entry.sessionId).padStart(2,'0'),file=`${course}/sessions/session_${id}.json`,source=read(file),s=JSON.parse(source),d=stats(s);all.set(id,d);details.set(id,pendingDetails(s));
 s._meta??={};s._meta.disclosure=d;
 // Rewrite only current narrative fields; revision arrays are historical evidence.
 for(const key of ['pipeline','textNormalization'])if(typeof s._meta[key]==='string')s._meta[key]=rewriteNotice(s._meta[key],d);
 for(const key of ['method'])if(typeof s._meta.sentenceSplit?.[key]==='string')s._meta.sentenceSplit[key]=rewriteNotice(s._meta.sentenceSplit[key],d);
 for(const obj of [s._meta.sentenceSplit?.sourceTracks,s._meta.editorialChanges])if(obj)for(const [k,v] of Object.entries(obj))if(typeof v==='string')obj[k]=rewriteNotice(v,d);
 if(typeof s.qualityReview?.readerNotice==='string'){assertPendingNarrative(s.qualityReview.readerNotice,d);s.qualityReview.readerNotice=rewriteNotice(s.qualityReview.readerNotice,d);}
 if(s.lastUpdated!==undefined)entry.lastUpdated=s.lastUpdated;
 entry.disclosure={sentences:d.sentences,paragraphs:d.paragraphs,pending:d.pending,generatedBy:d.generatedBy};output.set(file,jsonText(source,s));
 }
 if(catalog.qualityReview?.readerNotice)catalog.qualityReview.readerNotice=rewriteCourseNotice(catalog.qualityReview.readerNotice,all);
 output.set(coursePath,jsonText(orig,catalog));
 const pendingPath=`${course}/PENDING_REVIEW.md`,pending=stripGenerated(read(pendingPath)).replace(/^\n+/u,'');
 const table=[BEGIN,'| 講次 | 句 | 段 | 待核 | 待核 sentence id |','| --- | ---: | ---: | ---: | --- |',...[...all].map(([id,d])=>`| ${id} | ${d.sentences} | ${d.paragraphs} | ${d.pending} | ${d.pendingIds.join('、')||'—'} |`),END].join('\n')+'\n';
 output.set(pendingPath,table+'\n'+rewritePending(pending,all,details));return output;
}
export function sync({root='.',course=DEFAULT_COURSE,write=false}={}){
 const read=f=>fs.readFileSync(path.join(root,f),'utf8'),output=generate(read,course),changed=[];
 for(const [file,expected] of output){const actual=read(file);if(actual!==expected){const a=actual.split('\n'),b=expected.split('\n');let line=0;while(a[line]===b[line])line++;changed.push({file,firstDifferentLine:line+1,oldBytes:Buffer.byteLength(actual),newBytes:Buffer.byteLength(expected)});if(write)fs.writeFileSync(path.join(root,file),expected);}}
 return changed;
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{const args=process.argv.slice(2);if(args.filter(a=>a==='--write'||a==='--check').length!==1||args.some((a,i)=>!['--write','--check','--course','--root'].includes(a)&&!['--course','--root'].includes(args[i-1])))throw Error('usage: --write|--check [--root DIR] [--course courses/NAME]');
 const changes=sync({root:args.includes('--root')?args[args.indexOf('--root')+1]:'.',course:args.includes('--course')?args[args.indexOf('--course')+1]:DEFAULT_COURSE,write:args.includes('--write')});console.log(JSON.stringify({pass:args.includes('--write')||!changes.length,changes},null,2));if(args.includes('--check')&&changes.length)process.exitCode=1;
 }catch(e){console.error(e.message);process.exitCode=1;}
}
