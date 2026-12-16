import {buildBookmarkExcerpt, sanitizeQuoteText, formatSafeQuote, quoteTimestampUrl, COPYRIGHT_LINE} from './citation';
import type {TrustTier} from './trustStatus';
export const BOOKMARK_KEY='reader.bookmarks.v1';
export interface Bookmark {
 schemaVersion:1; id:string; courseId:string; sessionId:string; sentenceId:string;
 tStart:number; tEnd:number; quoteSnapshot:string; transcriptVersionHash:string;
 textStatusAtSave:string; createdAt:string; note?:string; courseTitle?:string; sessionTitle?:string;
}
export interface BookmarkSentence {id:string; text:string; start?:number; start_time?:number; end?:number; end_time?:number}
// A deterministic content fingerprint; exact snapshot comparison also guards collisions.
export function textHash(text:string):string {
 let h=2166136261;for(const c of text){h=Math.imul(h^c.codePointAt(0)!,16777619);}
 return 'fnv1a-'+(h>>>0).toString(16).padStart(8,'0');
}
export function createBookmark(input:{courseId:string;sessionId:string;sentence:BookmarkSentence;textStatus:string;courseTitle?:string;sessionTitle?:string}):Bookmark {
 const s=input.sentence,quoteSnapshot=buildBookmarkExcerpt(s.text);
 const start=Number(s.start_time??s.start??0);
 return cleanBookmark({schemaVersion:1,id:crypto.randomUUID(),courseId:input.courseId,sessionId:input.sessionId,sentenceId:s.id,tStart:start,tEnd:Number(s.end_time??s.end??start),quoteSnapshot,transcriptVersionHash:textHash(quoteSnapshot),textStatusAtSave:input.textStatus,createdAt:new Date().toISOString(),courseTitle:input.courseTitle,sessionTitle:input.sessionTitle});
}
const fail=()=>{throw new Error('書籤檔案格式無效，未匯入。');};
function cleanBookmark(value:any):Bookmark {
 if(!value||value.schemaVersion!==1) return fail();
 for(const key of ['id','courseId','sessionId','sentenceId','quoteSnapshot','transcriptVersionHash','textStatusAtSave','createdAt'])if(typeof value[key]!=='string'||!value[key])return fail();
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.id)||!/^[a-zA-Z0-9_:.-]+$/.test(value.sentenceId)||!/^fnv1a-[0-9a-f]{8}$/.test(value.transcriptVersionHash))return fail();
 if(!/^[a-zA-Z0-9_-]+$/.test(value.courseId)||!/^[a-zA-Z0-9_-]+$/.test(value.sessionId)||!Number.isFinite(value.tStart)||value.tStart<0||!Number.isFinite(value.tEnd)||value.tEnd<value.tStart||!Number.isFinite(Date.parse(value.createdAt)))return fail();
 for(const key of ['note','courseTitle','sessionTitle'])if(value[key]!==undefined&&typeof value[key]!=='string')return fail();
 const b:Bookmark={schemaVersion:1,id:value.id,courseId:value.courseId,sessionId:value.sessionId,sentenceId:value.sentenceId,tStart:value.tStart,tEnd:value.tEnd,quoteSnapshot:buildBookmarkExcerpt(value.quoteSnapshot),transcriptVersionHash:value.transcriptVersionHash,textStatusAtSave:sanitizeQuoteText(value.textStatusAtSave),createdAt:new Date(value.createdAt).toISOString()};
 if(!b.quoteSnapshot.trim()||!b.textStatusAtSave.trim())return fail();
 for(const key of ['note','courseTitle','sessionTitle'] as const)if(value[key]!==undefined)b[key]=sanitizeQuoteText(value[key]);
 return b;
}
export function bookmarkUrl(b:Bookmark,base:string):string {
 const url=new URL(base);url.search='';url.searchParams.set('course',b.courseId);url.hash='session-'+b.sessionId;
 return quoteTimestampUrl(url.toString(),b.tStart);
}
export function bookmarkDrift(b:Bookmark,sentences:BookmarkSentence[]):string {
 const s=sentences.find(s=>s.id===b.sentenceId);
 if(!s)return '句子識別碼不存在，改以時間錨點定位。';
 const text=buildBookmarkExcerpt(s.text);
 return textHash(text)!==b.transcriptVersionHash||text!==b.quoteSnapshot||Number(s.start_time??s.start??0)!==b.tStart?'原文已修訂，依儲存時的時間錨點定位。':'';
}
export function parseBackup(raw:string):Bookmark[] {
 const data=JSON.parse(raw);
 if(!data||data.schemaVersion!==1||!Array.isArray(data.bookmarks))return fail();
 const items=data.bookmarks.map(cleanBookmark);if(new Set(items.map((b:Bookmark)=>b.id)).size!==items.length)return fail();return items;
}
interface StorageLike {getItem(key:string):string|null;setItem(key:string,value:string):void}
interface Entry {id:string; clock:number; writer:string; bookmark:Bookmark|null}
// Per-ID Lamport register: deletion is a tombstone, an explicit restore a newer write.
// Unique writer IDs break simultaneous ties; the same entry always wins in every tab.
export class BookmarkStore {
 private entries=new Map<string,Entry>();
 private clock=0;
 private writer=crypto.randomUUID();
 private blocked=false;
 error='';
 constructor(private storage:StorageLike){this.read();}
 get items():Bookmark[]{return [...this.entries.values()].flatMap(e=>e.bookmark?[e.bookmark]:[]).sort((a,b)=>a.courseId.localeCompare(b.courseId)||a.sessionId.localeCompare(b.sessionId,undefined,{numeric:true})||a.tStart-b.tStart||a.id.localeCompare(b.id));}
 private corrupt(raw:string|null){
  this.blocked=true;
  this.error='書籤儲存資料損毀或無法讀取，請保留備份；原始資料不會覆寫。';
  try{if(raw!==null)this.storage.setItem(BOOKMARK_KEY+'.corrupt',raw);}catch{/* Original remains at the primary key if backup also fails. */}
 }
 private read(){
  let raw:string|null=null;
  try{raw=this.storage.getItem(BOOKMARK_KEY);if(raw!==null)this.merge(raw);}
  catch{this.corrupt(raw);}
 }
 private merge(raw:string){
  const data=JSON.parse(raw);
  if(!data||data.schemaVersion!==1||!Array.isArray(data.entries))return fail();
  // Validate the entire batch before accepting any entry.
  const entries:Entry[]=data.entries.map((e:any)=>{
   if(!e||typeof e.id!=='string'||!Number.isSafeInteger(e.clock)||e.clock<1||typeof e.writer!=='string'||!e.writer)return fail();
   const bookmark=e.bookmark===null?null:cleanBookmark(e.bookmark);
   if(bookmark&&bookmark.id!==e.id)return fail();
   return {id:e.id,clock:e.clock,writer:e.writer,bookmark};
  });
  for(const entry of entries){
   this.clock=Math.max(this.clock,entry.clock);
   const old=this.entries.get(entry.id);
   if(!old||entry.clock>old.clock||(entry.clock===old.clock&&(entry.writer>old.writer||(entry.writer===old.writer&&JSON.stringify(entry)>JSON.stringify(old)))))this.entries.set(entry.id,entry);
  }
 }
 private serialized(){return JSON.stringify({schemaVersion:1,entries:[...this.entries.values()].sort((a,b)=>a.id.localeCompare(b.id))});}
 private persist(){
  if(this.blocked)return;
  try{this.storage.setItem(BOOKMARK_KEY,this.serialized());this.error='';}
  catch{this.error='書籤未能儲存至本機，請立即匯出備份；聽讀可繼續。';}
 }
 private write(id:string,bookmark:Bookmark|null){this.entries.set(id,{id,clock:++this.clock,writer:this.writer,bookmark});}
 add(b:Bookmark){const clean=cleanBookmark(b);this.read();this.write(clean.id,clean);this.persist();}
 remove(id:string){this.read();this.write(id,null);this.persist();}
 receive(raw:string|null){
  if(raw===null){if(this.items.length)this.error='另一分頁移除了本機儲存資料；目前書籤仍可匯出備份。';return;}
  try{const before=this.serialized();this.merge(raw);if(this.serialized()!==before&&this.serialized()!==raw)this.persist();}
  catch{this.error='另一分頁的書籤資料無效，已保留目前書籤。';}
 }
 exportJSON(base='https://huanruilee.github.io/Transcriptions/'){return JSON.stringify({schemaVersion:1,bookmarks:this.items.map(cleanBookmark),copyright:COPYRIGHT_LINE,links:this.items.map(b=>bookmarkUrl(b,base))},null,2);}
 importJSON(raw:string){
  const items=parseBackup(raw);this.read();
  for(const b of items)this.write(b.id,b);
  this.persist();
  if(this.blocked)this.error='本機資料損毀，已載入備份供本次使用；原始儲存資料保留，請匯出備份。';
 }
}
// Escape Markdown only at export; annotation removal stays in the shared sanitizer.
const markdownText=(text:string)=>sanitizeQuoteText(text).replace(/[\r\n\u2028\u2029]+/g,' ').replace(/[\\`*_{}\[\]()<>!#|~-]/g,'\\$&');
export function markdownBookmarks(items:Bookmark[],base:string,date=new Date()):string {
 const blocks=items.map(cleanBookmark).map(b=>formatSafeQuote({course:markdownText(b.courseTitle||b.courseId),session:b.sessionId,title:b.sessionTitle?markdownText(b.sessionTitle):undefined,time:b.tStart,text:markdownText(b.quoteSnapshot),url:bookmarkUrl(b,base),trustTier:b.textStatusAtSave as TrustTier})+(b.note?'\n個人筆記：'+markdownText(b.note):''));
 return `---\ndate: ${date.toISOString().slice(0,10)}\nsource: ${JSON.stringify(new URL(base).origin+new URL(base).pathname)}\n---\n\n# 研讀書籤片段\n\n`+blocks.join('\n\n---\n\n')+'\n';
}
export function downloadBookmarkFile(name:string,body:string,type:string){const url=URL.createObjectURL(new Blob([body],{type}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
