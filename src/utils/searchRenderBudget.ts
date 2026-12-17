// Two milliseconds leaves headroom for paint, GC and concurrent option slices.
// Measure the Vue patch AND synchronous layout before choosing the next slice.
export async function renderSlices<T>(rows:T[], runtime:{
 active:()=>boolean; append:(rows:T[])=>void; flush:()=>Promise<unknown>;
 measure:()=>unknown; now?:()=>number; yieldTask?:()=>Promise<void>;
}){
 const now=runtime.now ?? (()=>performance.now());
 const yieldTask=runtime.yieldTask ?? yieldRenderTask;
 let offset=0,size=1;
 while(offset<rows.length && runtime.active()){
  const batch=rows.slice(offset,offset+size),start=now();
  runtime.append(batch);await runtime.flush();
  if(!runtime.active())return;
  runtime.measure();
  const elapsed=Math.max(0.1,now()-start);
  offset+=batch.length;
  size=Math.max(1,Math.min(16,size*2,Math.floor(batch.length*2/elapsed)));
  if(offset<rows.length)await yieldTask();
 }
}
export function yieldRenderTask():Promise<void>{
 // Avoid port allocation and boosted yield continuations that can starve GC.
 const scheduler=(globalThis as typeof globalThis & {scheduler?:{postTask:(callback:()=>void,options:{priority:'background'})=>Promise<void>}}).scheduler;
 if(scheduler?.postTask)return scheduler.postTask(()=>{},{priority:'background'});
 // A posted message starts a fresh task without waiting a display frame or
 // incurring the nested-timer clamp. Layout is already paid by this slice.
 return new Promise(resolve=>{
  const channel=new MessageChannel();
  channel.port1.onmessage=()=>{channel.port1.close();channel.port2.close();resolve();};
  channel.port2.postMessage(null);
 });
}
