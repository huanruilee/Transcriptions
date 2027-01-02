// 朝聖正行（cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770）讀者頁「狀態凍結」fixture。
//
// 為什麼需要：段級 tier 來自 course.json 的 sessions metadata，句級待核徽章來自 session JSON 的
// reviewNeeded／uncertainty／text 標記。repo 一翻 tier（候選→已發布）或重算旗標，借用真實講次
// 當 fixture 的 spec 就會紅，而產品行為其實沒變（判準見 references/reader-test-suite-rebuild.md）。
//
// 凍結什麼（不隨 repo 漂移）
//   • 段級 tier：resolveTrustTier 的欄位優先序是 trustTier → qualityTier → transcriptStatus →
//     reviewStatus → status → transcriptPublicationState → publicationState（src/utils/trustStatus.ts）。
//     所以 fixture 先把 trustTier／qualityTier／reviewStatus 清掉，再把 transcriptStatus／status／
//     publicationState／transcriptPublicationState 全部寫成所要求狀態，避免殘留欄位把狀態翻回去。
//   • 課程層 publicationState／transcriptPublicationState 同步寫成同一狀態。
//   • sessions 清單（26 講的數量、標題、jsonUrl、媒體型別、disclosure 數字）取自
//     readerCourseSnapshot.json 的凍結快照，不讀當下 repo 的 course.json 內容。
//   • 句級旗標與被釘住的句 id／時間戳由快照的 frozenSessions 決定；快照要的句 id 在實際回應裡
//     不存在時，fixture 直接丟明確的 drift 錯誤（不靜默放行）。
//
// 不凍結什麼：session 正文（text／rawText）仍由 server 提供 — rawText 唯讀，page.route 只在
// 瀏覽器端改回應，repo 檔案一個字都不動。
//
// URL predicate 一律收窄到目標課程（#836 修復輪教訓：`**/courses/*/course.json` 會攔到別的課程）：
// 只命中 decodeURI 後 pathname 含課程 slug 的 /course.json 與 /sessions/session_NN.json，
// 其他課程與其他路徑原樣透傳。
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {expect,type Page} from '@playwright/test';

const repoRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const snapshot=JSON.parse(fs.readFileSync(path.join(repoRoot,'tests/browser/fixtures/readerCourseSnapshot.json'),'utf8'));

export const READER_COURSE_ID:string=snapshot.courseId;
export const READER_COURSE_SLUG:string=snapshot.slug;
export const READER_COURSE_QUERY=`?course=${READER_COURSE_ID}`;
export const READER_SESSION_COUNT:number=snapshot.sessions.length;

// candidate＝待閱校版（過渡旁註、切換鈕、引用註記「文字未定稿」都在）；
// published＝已發布（沒有過渡旁註，但句級待核徽章照樣顯示）。
// confirmed／unknown 只為了保留既有「非候選態永不顯示旁註」的三態迴圈（定稿／初稿 fail-closed）。
export type ReaderCourseState='candidate'|'published'|'confirmed'|'unknown';

const STATE_FIELDS:Record<ReaderCourseState,Record<string,string>>={
 candidate:{transcriptStatus:'candidate-review-required',status:'candidate',publicationState:'candidate-review-required',transcriptPublicationState:'candidate-review-required'},
 published:{transcriptStatus:'published',status:'published',publicationState:'published',transcriptPublicationState:'published'},
 confirmed:{transcriptStatus:'confirmed',status:'confirmed',publicationState:'confirmed',transcriptPublicationState:'confirmed'},
 unknown:{transcriptStatus:'unknown',status:'unknown',publicationState:'unknown',transcriptPublicationState:'unknown'},
};

export const TIER_LABEL:Record<ReaderCourseState,string>={
 candidate:'待閱校版',published:'已發布',confirmed:'定稿',unknown:'初稿',
};

const HIGHER_PRIORITY_TIER_FIELDS=['trustTier','qualityTier','reviewStatus'] as const;

function applyState(target:any,state:ReaderCourseState){
 for(const field of HIGHER_PRIORITY_TIER_FIELDS)delete target[field];
 Object.assign(target,STATE_FIELDS[state]);
}

function decodedPathname(url:URL){
 try{return decodeURIComponent(url.pathname);}catch{return url.pathname;}
}

function isTargetCourseFile(url:URL,file:string){
 const pathname=decodedPathname(url);
 return pathname.endsWith(file)&&pathname.includes(READER_COURSE_SLUG);
}

export interface ReaderCourseFixtureOptions{
 state:ReaderCourseState;
 // 需要額外改 metadata 的 spec（例如整課切成 YouTube）用；狀態欄位已在之前寫定。
 mutate?:(course:any)=>void;
}

export async function installReaderCourseFixture(page:Page,options:ReaderCourseFixtureOptions){
 await page.route(url=>isTargetCourseFile(url,'/course.json'),async route=>{
  const response=await route.fetch();
  const data=await response.json();
  data.publicationState=STATE_FIELDS[options.state].publicationState;
  data.transcriptPublicationState=STATE_FIELDS[options.state].transcriptPublicationState;
  data.sessions=snapshot.sessions.map((session:any)=>{
   const copy=JSON.parse(JSON.stringify(session));
   applyState(copy,options.state);
   return copy;
  });
  options.mutate?.(data);
  await route.fulfill({response,json:data});
 });
}

function sentencesOf(doc:any):any[]{
 return doc.paragraphs?doc.paragraphs.flatMap((p:any)=>p.sentences||[]):(doc.sentences||[]);
}

function badgeEligible(s:any){
 return Boolean(s.reviewNeeded||s.uncertainty||(s.text||'').includes('【存疑】')||(s.text||'').includes('【待定】'));
}

function applyFrozenSession(doc:any,sessionId:string,frozen:any){
 const before=sentencesOf(doc);
 const byId=new Map<string,any>(before.map((s:any)=>[s.id,s]));
 if(frozen.sentenceIds){
  const missing=(frozen.sentenceIds as string[]).filter(id=>!byId.has(id));
  if(missing.length)throw new Error(`readerCourseFixture drift: session_${sessionId} 缺凍結句 id（前 5 個：${missing.slice(0,5).join(',')}，共 ${missing.length}）`);
  const keep=new Set(frozen.sentenceIds as string[]);
  if(doc.paragraphs){
   doc.paragraphs=doc.paragraphs
    .map((p:any)=>({...p,sentences:(p.sentences||[]).filter((s:any)=>keep.has(s.id))}))
    .filter((p:any)=>p.sentences.length);
  }
  if(doc.sentences)doc.sentences=doc.sentences.filter((s:any)=>keep.has(s.id));
 }
 const review=new Set<string>(frozen.reviewNeededIds||[]);
 const uncertain=new Set<string>(frozen.uncertaintyIds||[]);
 for(const s of sentencesOf(doc)){
  if(frozen.reviewNeededIds)s.reviewNeeded=review.has(s.id);
  if(frozen.uncertaintyIds)s.uncertainty=uncertain.has(s.id);
 }
 for(const [id,timing] of Object.entries(frozen.pinnedTimings||{})){
  const sentence=byId.get(id);
  if(!sentence)throw new Error(`readerCourseFixture drift: session_${sessionId} 缺釘住的句 ${id}`);
  Object.assign(sentence,timing as Record<string,number>);
 }
 const expected=frozen.expectedBadgeCount;
 if(typeof expected==='number'){
  const actual=sentencesOf(doc).filter(badgeEligible).length;
  if(actual!==expected)throw new Error(`readerCourseFixture drift: session_${sessionId} 待核徽章 ${actual} 句 != 凍結值 ${expected}（正文出現【存疑】／【待定】或旗標未清？）`);
 }
}

export interface ReaderSessionFixtureOptions{
 sessionId:string;
 state?:ReaderCourseState;
 // 需要自己準備文件（例如 adjudicationFixture 的凍結 baseline 正文）時給，改為不 fetch。
 base?:any;
 // 預設套用快照的 frozenSessions[sessionId]（有才套）；false 表示只改狀態／跑 mutate。
 freeze?:boolean;
 mutate?:(doc:any)=>void;
}

export async function installReaderSessionFixture(page:Page,options:ReaderSessionFixtureOptions){
 const frozen=snapshot.frozenSessions?.[options.sessionId];
 await page.route(url=>isTargetCourseFile(url,`/sessions/session_${options.sessionId}.json`),async route=>{
  const response=options.base?null:await route.fetch();
  const data=options.base?JSON.parse(JSON.stringify(options.base)):await response!.json();
  if(options.state)applyState(data,options.state);
  if(options.freeze!==false&&frozen)applyFrozenSession(data,options.sessionId,frozen);
  options.mutate?.(data);
  await route.fulfill(response?{response,json:data}:{json:data});
 });
}

// 凍結值查詢（spec 的期望值一律來自這裡，不從被測輸出反推）。
export function frozenBadgeCount(sessionId:string):number{
 const frozen=snapshot.frozenSessions?.[sessionId];
 if(!frozen)throw new Error(`readerCourseFixture: 沒有 session_${sessionId} 的凍結資料`);
 const review=new Set<string>(frozen.reviewNeededIds||[]);
 const uncertain=new Set<string>(frozen.uncertaintyIds||[]);
 return new Set<string>([...review,...uncertain]).size;
}

export function frozenSentenceCount(sessionId:string):number{
 const frozen=snapshot.frozenSessions?.[sessionId];
 if(!frozen?.sentenceIds)throw new Error(`readerCourseFixture: session_${sessionId} 沒有凍結句數`);
 return (frozen.sentenceIds as string[]).length;
}

export function frozenTiming(sessionId:string,sentenceId:string):{start:number;end:number}{
 const timing=snapshot.frozenSessions?.[sessionId]?.pinnedTimings?.[sentenceId];
 if(!timing)throw new Error(`readerCourseFixture: session_${sessionId} 沒有釘住 ${sentenceId} 的時間戳`);
 return timing;
}

// 雙態斷言：段級 tier 標籤（.session-article-meta 內的 TrustStatusLabel）＋非候選態不得有過渡旁註。
export async function expectReaderTierState(page:Page,state:ReaderCourseState){
 const tier=TIER_LABEL[state];
 const label=page.locator('.session-article-meta .trust-status-label');
 await expect(label).toHaveAttribute('data-trust-tier',tier);
 await expect(label).toContainText(tier);
 if(state!=='candidate'){
  await expect(page.locator('.transition-note-toggle')).toHaveCount(0);
  await expect(page.locator('[data-note]')).toHaveCount(0);
 }
}

// 句級待核徽章與段級 tier 無關：已發布態也必須照樣顯示，且數量等於凍結值。
export async function expectFrozenReviewBadges(page:Page,sessionId:string){
 const expected=frozenBadgeCount(sessionId);
 const badges=page.locator('.sentence-review-badge');
 await expect(badges.first()).toBeVisible();
 await expect(badges).toHaveCount(expected);
 return expected;
}
