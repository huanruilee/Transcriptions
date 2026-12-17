import {computed,onMounted,onBeforeUnmount,ref,shallowRef,watch} from 'vue';
import {COPYRIGHT_LINE} from '../utils/citation';
export function useCrossSearch(){
 const baseUrl=import.meta.env.BASE_URL || '/';
 const query=ref(''),courseFilter=ref(''),sessionFilter=ref(''),nodeFilter=ref(''),fieldFilter=ref('body');
 const courses=ref<any[]>([]),loading=ref(false),error=ref(''),searched=ref(false),lastQuery=ref(''),results=shallowRef<any[]>([]),total=ref(0),composing=ref(false),complete=ref(true),diagnostics=ref<any>(null);
 const selectedCourse=computed(()=>courses.value.find(c=>c.courseId===courseFilter.value));
 const sessions=computed(()=>selectedCourse.value?.sessionList || []);
 const nodes=computed(()=>(selectedCourse.value?.nodeList || []).filter((n:any)=>!sessionFilter.value||n.id.startsWith(`${sessionFilter.value}:`)));
 let worker:Worker|null=null,id=0,next=0,targets:any[]=[],manifestPromise:Promise<any>|null=null;
 function reset(){id++;worker?.postMessage({id,cancel:true});loading.value=false;results.value=[];total.value=0;searched.value=false;complete.value=true;next=0;}
 watch(courseFilter,()=>{sessionFilter.value='';nodeFilter.value='';reset();});
 watch(sessionFilter,()=>{nodeFilter.value='';reset();});
 watch([nodeFilter,fieldFilter,query],reset);
 function clearFilters(){courseFilter.value='';sessionFilter.value='';nodeFilter.value='';fieldFilter.value='body';reset();}
 async function loadManifest(){
  if(!manifestPromise){manifestPromise=fetch(`${baseUrl}search-index/manifest.json`,{cache:'no-cache'}).then(r=>{if(!r.ok)throw new Error('manifest 載入失敗');return r.json();}).then(m=>{if(m.version!==2)throw new Error('索引版本不符');courses.value=m.courses;return m;});manifestPromise.catch(()=>{manifestPromise=null;});}
  return manifestPromise;
 }
 async function runSearch(continuation=false){
  const term=query.value.trim();if(composing.value||!term||loading.value)return;
  const request=++id;loading.value=true;error.value='';
  try{
   const manifest=await loadManifest();if(request!==id)return;
   if(!continuation){results.value=[];total.value=0;next=0;targets=manifest.courses.filter((c:any)=>!courseFilter.value||c.courseId===courseFilter.value).flatMap((c:any)=>c.shards.filter((s:any)=>(!sessionFilter.value||s.sessionIds.includes(sessionFilter.value))&&(!nodeFilter.value||s.nodeIds.includes(nodeFilter.value))).map((s:any)=>({...s,sessionList:c.sessionList})));}
   if(!worker){worker=new Worker(new URL('../utils/searchWorker.ts',import.meta.url),{type:'module'});worker.onmessage=async ({data})=>{
    if(data.id!==id)return;
    if(data.error){loading.value=false;error.value=`搜尋索引載入失敗，請重試。（${data.error}）`;return;}
    diagnostics.value={cacheBytes:data.cacheBytes,cacheSize:data.cacheSize};
    // Bound each Vue patch and yield through a frame before adding more rows.
    const incoming=data.results.slice(0,100-results.value.length);
    for(let offset=0;offset<incoming.length;){
     if(data.id!==id)return;
     // Keep the first layout small on a cold search.
     const end=offset===0?2:offset+12;
     results.value=[...results.value,...incoming.slice(offset,end)];
     offset=end;
     if(offset<incoming.length)await new Promise<void>(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
    }
    if(data.id!==id)return;
    loading.value=false;total.value+=data.total;next=data.next;complete.value=data.complete;lastQuery.value=query.value.trim();searched.value=true;
   };worker.onerror=()=>{loading.value=false;error.value='搜尋 Worker 執行失敗，請重試。';worker?.terminate();worker=null;};}
   worker.postMessage({id:request,targets,start:next,term,filters:{sessionId:sessionFilter.value,nodeId:nodeFilter.value,field:fieldFilter.value},baseUrl});
  }catch(e:any){if(request!==id)return;error.value=`搜尋索引載入失敗，請重試。（${e.message}）`;loading.value=false;}
 }
 onMounted(()=>{loadManifest().catch(()=>{});});onBeforeUnmount(()=>{id++;worker?.terminate();});
 return {diagnostics,query,courseFilter,sessionFilter,nodeFilter,fieldFilter,courses,sessions,nodes,loading,error,searched,lastQuery,results,total,complete,composing,runSearch,clearFilters,COPYRIGHT_LINE};
}
