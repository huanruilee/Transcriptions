import {computed,nextTick,onMounted,onBeforeUnmount,ref,shallowRef,watch} from 'vue';
import type {ComputedRef,ShallowRef,Ref} from 'vue';
import {renderSlices,yieldRenderTask} from '../utils/searchRenderBudget';
import {isUnlistedCourse} from '../utils/courseVisibility.js';
import {COPYRIGHT_LINE} from '../utils/citation';
export function useCrossSearch(measureLayout:()=>unknown=()=>{},measureFilters:()=>unknown=()=>{},defaultCourseId:()=>string|undefined=()=>undefined){
 const baseUrl=import.meta.env.BASE_URL || '/';
 const query=ref(''),courseFilter=ref(''),sessionFilter=ref(''),nodeFilter=ref(''),fieldFilter=ref('body');
 const courses=shallowRef<any[]>([]),loading=ref(false),error=ref(''),searched=ref(false),lastQuery=ref(''),results=shallowRef<any[]>([]),total=ref(0),composing=ref(false),complete=ref(true),diagnostics=ref<any>(null);
 // 批次進度：自動續搜時顯示 x/y 批，未搜完不得宣稱「沒有找到」。
 const batchesDone=ref(0),batchesTotal=ref(0);
 const MAX_AUTO_BATCHES=40;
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
 let worker:Worker|null=null,id=0,next=0,resultStart=0,targets:any[]=[],manifestPromise:Promise<any>|null=null;
 function reset(){id++;worker?.postMessage({id,cancel:true});loading.value=false;results.value=[];total.value=0;searched.value=false;complete.value=true;next=0;batchesDone.value=0;batchesTotal.value=0;}
 watch(courseFilter,()=>{sessionFilter.value='';nodeFilter.value='';reset();});
 watch(sessionFilter,()=>{nodeFilter.value='';reset();});
 watch([nodeFilter,fieldFilter,query],reset);
 function clearFilters(){courseFilter.value='';sessionFilter.value='';nodeFilter.value='';fieldFilter.value='body';reset();}
 async function loadManifest(){
  if(!manifestPromise){manifestPromise=fetch(`${baseUrl}search-index/manifest.json`,{cache:'no-cache'}).then(r=>{if(!r.ok)throw new Error('manifest 載入失敗');return r.json();}).then(m=>{if(m.version!==2)throw new Error('索引版本不符');const visible={...m,courses:m.courses.filter((c:any)=>!isUnlistedCourse(c.courseId))};courses.value=visible.courses;return visible;});manifestPromise.catch(()=>{manifestPromise=null;});}
  return manifestPromise;
 }
 // 預設搜尋範圍＝目前課程（只有在該課程存在於索引時才套用）。
 async function applyDefaultScope(){
  if(courseFilter.value)return;
  const wanted=defaultCourseId?.();
  if(!wanted)return;
  try{const manifest=await loadManifest();if(disposed)return;if(courses.value.some((c:any)=>c.courseId===wanted))courseFilter.value=wanted;}
  catch{/* 索引不可用時退回全部課程，不干預搜尋。 */}
 }
 function batchCount(shards:any[]){return Math.max(1,Math.ceil(shards.length/2));}
 async function runSearch(continuation=false){
  const term=query.value.trim();if(composing.value||!term||loading.value)return;
  const request=++id;loading.value=true;error.value='';
  try{
   const manifest=await loadManifest();if(request!==id)return;
   if(!continuation){total.value=0;next=0;batchesDone.value=0;targets=manifest.courses.filter((c:any)=>!courseFilter.value||c.courseId===courseFilter.value).flatMap((c:any)=>c.shards.filter((s:any)=>(!sessionFilter.value||s.sessionIds.includes(sessionFilter.value))&&(!nodeFilter.value||s.nodeIds.includes(nodeFilter.value))).map((s:any)=>({...s,sessionList:c.sessionList})));batchesTotal.value=batchCount(targets);}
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
    // 自動續搜：一批未完就接著搜下一批，直到完整範圍搜完或達批次上限。
    if(!data.complete && !disposed && data.id===id && batchesDone.value<MAX_AUTO_BATCHES && next<targets.length){
     await yieldRenderTask();
     if(data.id===id && !disposed && !composing.value)void runSearch(true);
    }
   };worker.onerror=()=>{loading.value=false;error.value='搜尋 Worker 執行失敗，請重試。';worker?.terminate();worker=null;};}
   resultStart=continuation?results.value.length:0;
   worker.postMessage({id:request,targets,start:next,term,filters:{sessionId:sessionFilter.value,nodeId:nodeFilter.value,field:fieldFilter.value},baseUrl});
  }catch(e:any){if(request!==id)return;error.value=`搜尋索引載入失敗，請重試。（${e.message}）`;loading.value=false;}
 }
 onMounted(async()=>{try{await loadManifest();}catch{/* 索引不可用：保持全部範圍 */}await applyDefaultScope();});onBeforeUnmount(()=>{disposed=true;id++;worker?.terminate();});
 return {diagnostics,query,courseFilter,sessionFilter,nodeFilter,fieldFilter,courses,sessions,nodes,sessionsLoading,nodesLoading,sessionsKey,nodesKey,loading,error,searched,lastQuery,results,total,complete,composing,batchesDone,batchesTotal,runSearch,clearFilters,COPYRIGHT_LINE};
}