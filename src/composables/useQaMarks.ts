import {computed,ref,watch,onScopeDispose,type Ref} from 'vue';
import {matchingMarks} from '../utils/qaMarks.js';
export function useQaMarks(course:()=>string,session:()=>string,paragraphs:Ref<any[]>,loading:Ref<boolean>,toc?:()=>any[]) {
 const data=ref<any>(null);let controller:AbortController|null=null;
 watch([course,session,()=>paragraphs.value,()=>loading.value,()=>toc?.()],async([courseId,sessionId])=>{
  controller?.abort();controller=new AbortController();const current=controller;data.value=null;
  if(loading.value||!paragraphs.value.length)return;
  if(!/^[a-z0-9-]+$/.test(courseId)||!/^\d+[AB]?$/.test(sessionId))return;
  try{const response=await fetch(`${import.meta.env.BASE_URL}qa-marks/${courseId}/${sessionId}.json`,{signal:current.signal});
   if(!response.ok)return;const value=await response.json();
   if(!current.signal.aborted&&value.courseId===courseId&&value.sessionId===sessionId)data.value=value;
  }catch{/* Missing, aborted or invalid data means unmarked; body remains readable. */}
 },{immediate:true});
 onScopeDispose(()=>controller?.abort());
 const rows=computed(()=>loading.value?[]:matchingMarks(data.value,paragraphs.value,toc?{nodes:toc()}:undefined,session()));
 const enabled=computed(()=>rows.value.some((m:any)=>m.kind!=='unknown'));
 const byId=computed(()=>new Map(rows.value.map((m:any)=>[m.paragraphId,m])));
 const mark=(id:string)=>byId.value.get(id) as any;
 return {rows,enabled,mark};
}
