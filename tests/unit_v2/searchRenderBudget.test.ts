import {it,expect,vi} from 'vitest';
import {renderSlices} from '../../src/utils/searchRenderBudget';
it('posts background tasks without allocating MessageChannel ports when available',async()=>{
 const yieldTask=vi.fn(async()=>{}),channel=vi.fn();
 vi.stubGlobal('scheduler',{postTask:yieldTask});vi.stubGlobal('MessageChannel',channel);
 try{
  const seen:number[]=[];
  await renderSlices([1,2,3,4],{active:()=>true,append:batch=>seen.push(...batch),flush:async()=>{},measure:()=>{},now:()=>0});
  expect(seen).toEqual([1,2,3,4]);expect(yieldTask).toHaveBeenCalledTimes(2);expect(channel).not.toHaveBeenCalled();
  expect(yieldTask).toHaveBeenCalledWith(expect.any(Function),{priority:'background'});
 }finally{vi.unstubAllGlobals();}
});
it('budgets two milliseconds for the combined patch and layout cost',async()=>{
 let time=0;const batches:number[]=[];
 await renderSlices(Array.from({length:20},(_,i)=>i),{active:()=>true,append:batch=>{batches.push(batch.length);},flush:async()=>{time+=batches.at(-1)!*0.5;},measure:()=>{time+=batches.at(-1)!*0.5;},now:()=>time,yieldTask:async()=>{}});
 expect(batches).toEqual([1,2,2,2,2,2,2,2,2,2,1]);
});
it('caps fast result and option slices at sixteen while preserving every row',async()=>{
 for(const count of [92,219,557]){
  const rows=Array.from({length:count},(_,i)=>i),seen:number[]=[],batches:number[]=[];
  await renderSlices(rows,{active:()=>true,append:batch=>{batches.push(batch.length);seen.push(...batch);},flush:async()=>{},measure:()=>{},now:()=>0,yieldTask:async()=>{}});
  expect(batches.slice(0,6)).toEqual([1,2,4,8,16,16]);
  expect(Math.max(...batches)).toBe(16);expect(seen).toEqual(rows);
 }
});
it('adapts to measured patch plus layout, bounds growth and yields real tasks',async()=>{
 let time=0;const batches:number[]=[],yieldTask=vi.fn(async()=>{});
 await renderSlices(Array.from({length:92},(_,i)=>i),{
  active:()=>true,append:rows=>{batches.push(rows.length);},
  flush:async()=>{time+=batches.at(-1)!*0.5;},measure:()=>{time+=batches.at(-1)!*0.5;},now:()=>time,yieldTask,
 });
 expect(batches[0]).toBe(1);expect(Math.max(...batches)).toBeLessThanOrEqual(2);
 expect(batches.reduce((a,b)=>a+b,0)).toBe(92);expect(yieldTask).toHaveBeenCalledTimes(batches.length-1);
});
it('grows on fast devices, shrinks immediately on slow devices and preserves order',async()=>{
 let time=0,cost=0.1;const batches:number[]=[],seen:number[]=[];
 await renderSlices(Array.from({length:92},(_,i)=>i),{active:()=>true,append:r=>{batches.push(r.length);seen.push(...r);},flush:async()=>{time+=batches.at(-1)!*cost;if(batches.length===4)cost=10;},measure:()=>{},now:()=>time,yieldTask:async()=>{}});
 expect(batches.slice(0,4)).toEqual([1,2,4,8]);expect(batches[5]).toBe(1);expect(seen).toEqual(Array.from({length:92},(_,i)=>i));
});
it('stops after cancellation during a pending yield without another append',async()=>{
 let active=true;const append=vi.fn();
 await renderSlices([1,2,3,4],{active:()=>active,append,flush:async()=>{},measure:()=>{},now:()=>0,yieldTask:async()=>{active=false;}});
 expect(append).toHaveBeenCalledExactlyOnceWith([1]);
});
it('does not measure or resume after cancellation while Vue is flushing',async()=>{
 let active=true;const measure=vi.fn(),yieldTask=vi.fn();
 await renderSlices([1,2,3],{active:()=>active,append:()=>{},flush:async()=>{active=false;},measure,yieldTask});
 expect(measure).not.toHaveBeenCalled();expect(yieldTask).not.toHaveBeenCalled();
});
