import {computed,nextTick,onMounted,onBeforeUnmount,ref,shallowRef,watch} from 'vue';
import type {ComputedRef,ShallowRef,Ref} from 'vue';
import {renderSlices,yieldRenderTask} from '../utils/searchRenderBudget';
import {planBatch} from '../utils/searchBudget.js';
import {isUnlistedCourse} from '../utils/courseVisibility.js';
import {useSecretEntryStore} from '../stores/secretEntry';
import {COPYRIGHT_LINE} from '../utils/citation';
// 自動續搜上限：一次搜尋最多連續跑這麼多批（每批至多 2 片、4 MiB）。
// 現行公開索引 8 課 18 片＝9 批可一次跑完；上限是安全閘，超過就停下來交還使用者按「繼續搜尋下一批」。
export const MAX_AUTO_BATCHES=12;
// 測試／除錯可用 ?crossSearchMaxBatches=N 覆寫自動續批上限（測「未搜完」路徑時用；N=1 表示只跑一批就停）。
function resolveMaxBatches():number{
 try{
  const raw=new URLSearchParams(globalThis.location?.search||'').get('crossSearchMaxBatches');
  const parsed=raw===null?NaN:Number.parseInt(raw,10);
  if(Number.isFinite(parsed)&&parsed>=1)return Math.min(parsed,MAX_AUTO_BATCHES);
 }catch{/* 無 location（SSR/測試）時用預設 */}
 return MAX_AUTO_BATCHES;
}
export function useCrossSearch(measureLayout:()=>unknown=()=>{},measureFilters:()=>unknown=()=>{},defaultCourseId:()=>string|undefined=()=>undefined){
 const secretEntry=useSecretEntryStore();
 const publicCourses=shallowRef<any[]>([]),hiddenManifest=shallowRef<any>(null),hiddenError=ref('');
 const hiddenIndexActive=computed(()=>secretEntry.unlocked&&hiddenManifest.value!==null);
 const courses=computed(()=>[...publicCourses.value,...(hiddenIndexActive.value?hiddenManifest.value.courses:[])]);
 let hiddenPromise:Promise<any>|null=null,hiddenGeneration=0;
 const baseUrl=import.meta.env.BASE_URL || '/';
 const query=ref(''),courseFilter=ref(''),sessionFilter=ref(''),nodeFilter=ref(''),fieldFilter=ref('body');
 const loading=ref(false),error=ref(''),searched=ref(false),lastQuery=ref(''),results=shallowRef<any[]>([]),total=ref(0),composing=ref(false),complete=ref(true),diagnostics=ref<any>(null);
 // 批次進度：每批至多 2 個分片（searchBudget.planBatch）；未搜完不得宣稱「沒有找到」。
 // 收到 complete=false 就自動續抓下一批，直到全部分片搜完或達 MAX_AUTO_BATCHES 上限。
 const batchesDone=ref(0),batchesTotal=ref(0);
 // 覆蓋計數：已搜分片／目標分片、已覆蓋講次／目標講次（以 manifest 宣告為準）。
 const shardsSearched=ref(0),shardsTotal=ref(0),sessionsCovered=ref(0),sessionsTotal=ref(0);
 // 講次覆蓋以「課程＋講次」計，避免不同課程共用 sessionId 時互相覆蓋而少算。
 const sessionKey=(courseId:string,sessionId:string)=>`${courseId}::${sessionId}`;
 const selectedCourse=computed(()=>courses.value.find(c=>c.courseId===courseFilter.value));
 const sessionSource=computed(()=>selectedCourse.value?.sessionList || []);
 const nodeSource=computed(()=>(selectedCourse.value?.nodeList || []).filter((n:any)=>!sessionFilter.value||n.id.startsWith(`${sessionFilter.value}:`)));
 // Native select options can also exceed the task budget on large courses.
 const sessions=shallowRef<any[]>([]),nodes=shallowRef<any[]>([]);
 const sessionsLoading=ref(false),nodesLoading=ref(false),sessionsKey=ref(0),nodesKey=ref(0);
 let disposed=false;
 function sliceOptions(source:ComputedRef<any[]>,visible:ShallowRef<any[]>,busy:Ref<boolean>,key:Ref<number>){
  let version=0;
  watch(source,async rows=>{
   const current=++version;busy.value=rows.length>0 || visible.value.length>0;
   // Retire each native select in its own task, rather than both in one patch.
   await nextTick();await yieldRenderTask();
   if(disposed || current!==version)return;
   visible.value=[];key.value++;
   await renderSlices(rows,{
    active:()=>!disposed && current===version,
    append:batch=>{visible.value=[...visible.value,...batch];},
    flush:nextTick,measure:measureFilters,
   });
   if(!disposed && current===version)busy.value=false;
  },{immediate:true});
 }
 sliceOptions(sessionSource,sessions,sessionsLoading,sessionsKey);sliceOptions(nodeSource,nodes,nodesLoading,nodesKey);
 let worker:Worker|null=null,id=0,next=0,resultStart=0,pendingStart=0,autoBudget=0,targets:any[]=[],manifestPromise:Promise<any>|null=null;
 let coveredSessions=new Set<string>();
 // 依實際流量預算切出的批數（每批至多 2 片、4 MiB），不是單純除以 2。
 function countBatches(rows:any[]){
  if(!rows.length)return 1;
  try{
   let count=0,start=0;
   while(start<rows.length){const batch=planBatch(rows,start);if(!batch.targets.length)break;count+=1;start=batch.next;if(batch.complete)break;}
   return Math.max(1,count);
  }catch{return Math.max(1,Math.ceil(rows.length/2));}
 }
 function reset(){id++;worker?.postMessage({id,cancel:true});loading.value=false;results.value=[];total.value=0;searched.value=false;complete.value=true;next=0;batchesDone.value=0;batchesTotal.value=0;shardsSearched.value=0;shardsTotal.value=0;sessionsCovered.value=0;sessionsTotal.value=0;autoBudget=0;coveredSessions=new Set();}
 watch(courseFilter,()=>{sessionFilter.value='';nodeFilter.value='';reset();});
 watch(sessionFilter,()=>{nodeFilter.value='';reset();});
 watch([nodeFilter,fieldFilter,query],reset);
 function clearFilters(){courseFilter.value='';sessionFilter.value='';nodeFilter.value='';fieldFilter.value='body';reset();}
 async function loadManifest(){
  if(!manifestPromise){manifestPromise=fetch(`${baseUrl}search-index/manifest.json`,{cache:'no-cache'}).then(r=>{if(!r.ok)throw new Error('manifest 載入失敗');return r.json();}).then(m=>{if(m.version!==2)throw new Error('索引版本不符');const visible={...m,courses:m.courses.filter((c:any)=>!isUnlistedCourse(c.courseId))};publicCourses.value=visible.courses;return visible;});manifestPromise.catch(()=>{manifestPromise=null;});}
  return manifestPromise;
 }
 // 載入結果綁定解鎖世代；鎖回或卸載後，舊請求不得恢復隱藏範圍。
 async function loadHiddenManifest(){
  if(!secretEntry.unlocked||disposed)return null;
  if(!hiddenPromise){
   const generation=hiddenGeneration;
   hiddenPromise=fetch(`${baseUrl}search-index/hidden/manifest.json`,{cache:'no-cache'})
    .then(r=>{if(!r.ok)throw new Error('隱藏索引載入失敗');return r.json();})
    .then(m=>{if(m.version!==2||m.scope!=='hidden'||!Array.isArray(m.courses))throw new Error('隱藏索引版本不符');
     if(!disposed&&secretEntry.unlocked&&generation===hiddenGeneration){hiddenManifest.value=m;hiddenError.value='';}return m;})
    .catch(e=>{if(generation===hiddenGeneration){if(!disposed&&secretEntry.unlocked)hiddenError.value=String(e.message);hiddenPromise=null;}return null;});
  }
  return hiddenPromise;
 }
 watch(()=>secretEntry.unlocked,async unlocked=>{
  const generation=++hiddenGeneration;
  reset();
  if(unlocked){await loadHiddenManifest();if(!disposed&&secretEntry.unlocked&&generation===hiddenGeneration)reset();}
  else{
   worker?.terminate();worker=null;hiddenPromise=null;hiddenManifest.value=null;hiddenError.value='';
   if(isUnlistedCourse(courseFilter.value))courseFilter.value='';
  }
 },{flush:'sync'});
 // 預設搜尋範圍＝目前課程（只有在該課程存在於索引時才套用）。
 async function applyDefaultScope(){
  if(courseFilter.value)return;
  const wanted=defaultCourseId?.();
  if(!wanted)return;
  try{const manifest=await loadManifest();if(disposed)return;
   // 使用者已經動手（輸了詞、已送搜、或已有結果）時不再套用預設範圍：
   // late resolve 的 courseFilter 會 bump id，讓 requestBatch 進行中的 continuations 被丟棄、面板凍住。
   if(query.value.trim()||searched.value||loading.value||results.value.length)return;
   // await 期間使用者可能已自己選了課程範圍 → 不覆寫。
   if(courseFilter.value)return;
   if(courses.value.some((c:any)=>c.courseId===wanted))courseFilter.value=wanted;}
  catch{/* 索引不可用時退回全部課程，不干預搜尋。 */}
 }
 function requestBatch(continuation:boolean){
  const term=query.value.trim();
  const request=++id;loading.value=true;error.value='';
  // 續批沿用首次搜尋已定案的 targets；只在非續批時取隱藏索引，
  // 避免隱藏索引持續失敗時每批重發請求（重試風暴）或中途翻轉 hidden 範圍。
  const hiddenLoad=continuation?Promise.resolve(null):loadHiddenManifest();
  return Promise.all([loadManifest(),hiddenLoad]).then(([manifest])=>{
   if(request!==id)return;
   if(!continuation){
    total.value=0;next=0;batchesDone.value=0;shardsSearched.value=0;sessionsCovered.value=0;coveredSessions=new Set();
    // 科判節點 id 形如 `<sessionId>:<path>`，只屬於該講；只選節點（未選講次）時
    // 覆蓋分母也只算該講，否則會把同分片其他講算進「已覆蓋」（Worker 只搜該節點）。
    const nodeColon=String(nodeFilter.value||'').indexOf(':');
    const nodeSessionId=nodeColon>0?String(nodeFilter.value).slice(0,nodeColon):'';
    targets=[...manifest.courses,...(hiddenIndexActive.value?hiddenManifest.value.courses:[])].filter((c:any)=>!courseFilter.value||c.courseId===courseFilter.value).flatMap((c:any)=>c.shards.filter((s:any)=>(!sessionFilter.value||s.sessionIds.includes(sessionFilter.value))&&(!nodeFilter.value||s.nodeIds.includes(nodeFilter.value))).map((s:any)=>({...s,courseId:c.courseId,sessionList:c.sessionList,scopeSessionIds:(s.sessionIds||[]).filter((sid:any)=>(!sessionFilter.value||String(sid)===String(sessionFilter.value))&&(!nodeSessionId||String(sid)===nodeSessionId))})));
    batchesTotal.value=countBatches(targets);
    shardsTotal.value=targets.length;
    // 覆蓋分母只用「實際會搜的講次」：講次篩選時不算同分片的其他講（Worker 也照這個範圍搜）。
    sessionsTotal.value=new Set<string>(targets.flatMap((t:any)=>(t.scopeSessionIds||[]).map((sid:any)=>sessionKey(t.courseId,String(sid))))).size;
   }
   if(!worker){worker=new Worker(new URL('../utils/searchWorker.ts',import.meta.url),{type:'module'});worker.onmessage=async ({data})=>{
    if(data.id!==id)return;
    if(data.error){loading.value=false;error.value=`搜尋索引載入失敗，請重試。（${data.error}）`;return;}
    diagnostics.value={cacheBytes:data.cacheBytes,cacheSize:data.cacheSize};
    let rendered=resultStart;
    const incoming=data.results.slice(0,100-rendered);
    await renderSlices(incoming,{
     active:()=>data.id===id,
     append:batch=>{results.value=[...results.value.slice(0,rendered),...batch,...results.value.slice(rendered+batch.length)];rendered+=batch.length;},
     flush:nextTick,measure:measureLayout,
    });
    if(data.id!==id)return;
    results.value=results.value.slice(0,rendered);
    loading.value=false;total.value+=data.total;next=data.next;complete.value=data.complete;lastQuery.value=query.value.trim();searched.value=true;
    batchesDone.value+=1;
    // 本批實際搜到的分片（依 worker 回報的 next 界定），用於覆蓋計數。
    const batchTargets=targets.slice(pendingStart,Math.max(pendingStart,Math.min(targets.length,data.next??pendingStart)));
    shardsSearched.value+=batchTargets.length;
    for(const target of batchTargets)for(const sessionId of target.scopeSessionIds||[])coveredSessions.add(sessionKey(target.courseId,String(sessionId)));
    sessionsCovered.value=coveredSessions.size;
    // 自動續搜：未搜完且還有分片就接著抓下一批，直到全部搜完或預算用完。
    if(!data.complete&&next<targets.length&&autoBudget>0){autoBudget-=1;requestBatch(true);}
   };worker.onerror=()=>{loading.value=false;error.value='搜尋 Worker 執行失敗，請重試。';worker?.terminate();worker=null;};}
   resultStart=continuation?results.value.length:0;
   pendingStart=next;
   worker.postMessage({id:request,targets,start:next,term,filters:{sessionId:sessionFilter.value,nodeId:nodeFilter.value,field:fieldFilter.value},baseUrl});
  }).catch((e:any)=>{if(request!==id)return;error.value=`搜尋索引載入失敗，請重試。（${e.message}）`;loading.value=false;});
 }
 async function runSearch(continuation=false){
  const term=query.value.trim();if(composing.value||!term||loading.value)return;
  // 首次搜尋受 resolveMaxBatches() 限制（?crossSearchMaxBatches=N 只在這裡生效）；使用者按「繼續」給完整一輪預算。
  autoBudget=(continuation?MAX_AUTO_BATCHES:resolveMaxBatches())-1;
  await requestBatch(continuation);
 }
 onMounted(async()=>{try{await Promise.all([loadManifest(),loadHiddenManifest()]);}catch{/* 索引不可用：保持全部範圍 */}await applyDefaultScope();});onBeforeUnmount(()=>{disposed=true;id++;worker?.terminate();});
 return {hiddenIndexActive,hiddenError,diagnostics,query,courseFilter,sessionFilter,nodeFilter,fieldFilter,courses,sessions,nodes,sessionsLoading,nodesLoading,sessionsKey,nodesKey,loading,error,searched,lastQuery,results,total,complete,composing,batchesDone,batchesTotal,shardsSearched,shardsTotal,sessionsCovered,sessionsTotal,runSearch,clearFilters,COPYRIGHT_LINE};
}
