import {it,expect,vi} from 'vitest';
import {renderSlices} from '../../src/utils/searchRenderBudget';
it('adapts to measured patch plus layout, bounds growth and yields real tasks',async()=>{
 let time=0;const batches:number[]=[],yieldTask=vi.fn(async()=>{});
 await renderSlices(Array.from({length:92},(_,i)=>i),{
  active:()=>true,append:rows=>{batches.push(rows.length);},
  flush:async()=>{time+=batches.at(-1)!*0.5;},measure:()=>{time+=batches.at(-1)!*0.5;},now:()=>time,yieldTask,
 });
 expect(batches[0]).toBe(2);expect(Math.max(...batches)).toBeLessThanOrEqual(6);
 expect(batches.reduce((a,b)=>a+b,0)).toBe(92);expect(yieldTask).toHaveBeenCalledTimes(batches.length-1);
});
it('grows on fast devices, shrinks immediately on slow devices and preserves order',async()=>{
 let time=0,cost=0.1;const batches:number[]=[],seen:number[]=[];
 await renderSlices(Array.from({length:92},(_,i)=>i),{active:()=>true,append:r=>{batches.push(r.length);seen.push(...r);},flush:async()=>{time+=batches.at(-1)!*cost;if(batches.length===4)cost=10;},measure:()=>{},now:()=>time,yieldTask:async()=>{}});
 expect(batches.slice(0,4)).toEqual([2,4,8,16]);expect(batches[5]).toBe(1);expect(seen).toEqual(Array.from({length:92},(_,i)=>i));
});
it('stops after cancellation during a pending yield without another append',async()=>{
 let active=true;const append=vi.fn();
 await renderSlices([1,2,3,4],{active:()=>active,append,flush:async()=>{},measure:()=>{},now:()=>0,yieldTask:async()=>{active=false;}});
 expect(append).toHaveBeenCalledExactlyOnceWith([1,2]);
});
it('does not measure or resume after cancellation while Vue is flushing',async()=>{
 let active=true;const measure=vi.fn(),yieldTask=vi.fn();
 await renderSlices([1,2,3],{active:()=>active,append:()=>{},flush:async()=>{active=false;},measure,yieldTask});
 expect(measure).not.toHaveBeenCalled();expect(yieldTask).not.toHaveBeenCalled();
});
