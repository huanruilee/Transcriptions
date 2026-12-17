// Six milliseconds leaves room for paint and unrelated work inside a 50 ms task.
// Measure the Vue patch AND synchronous layout before choosing the next slice.
export async function renderSlices<T>(rows:T[], runtime:{
 active:()=>boolean; append:(rows:T[])=>void; flush:()=>Promise<unknown>;
 measure:()=>unknown; now?:()=>number; yieldTask?:()=>Promise<void>;
}){
 const now=runtime.now ?? (()=>performance.now());
 const yieldTask=runtime.yieldTask ?? yieldRenderTask;
 let offset=0,size=2;
 while(offset<rows.length && runtime.active()){
  const batch=rows.slice(offset,offset+size),start=now();
  runtime.append(batch);await runtime.flush();
  if(!runtime.active())return;
  runtime.measure();
  const elapsed=Math.max(0.1,now()-start);
  offset+=batch.length;
  size=Math.max(1,Math.min(32,size*2,Math.floor(batch.length*6/elapsed)));
  if(offset<rows.length)await yieldTask();
 }
}
function yieldRenderTask():Promise<void>{
 // A posted message starts a fresh task without waiting a display frame or
 // incurring the nested-timer clamp. Layout is already paid by this slice.
 return new Promise(resolve=>{
  const channel=new MessageChannel();
  channel.port1.onmessage=()=>{channel.port1.close();channel.port2.close();resolve();};
  channel.port2.postMessage(null);
 });
}
