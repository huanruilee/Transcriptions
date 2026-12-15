import {probeSyncHealth} from '../composables/useSyncBackend';
import type {CorrectionEvent} from './adjudication';
export interface EventResult {eventId: string; status:'applied'|'skipped-duplicate'|'rejected';reason?:string}
export interface SubmissionResult {success:boolean;results:EventResult[];error?:string;recomputeRequired?:string[]}
export async function submitAdjudicationEvents(events:CorrectionEvent[]):Promise<SubmissionResult> {
 if(!await probeSyncHealth())throw new Error('本機事件後端不在線；請保留並下載 JSON。');
 const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),10000);
 try {
  const response=await fetch('http://127.0.0.1:9091/api/adjudication-events',{
   method:'POST',headers:{'Content-Type':'application/json','X-Adjudication-Events':'1'},
   body:JSON.stringify(events),signal:controller.signal,
  });
  const result=await response.json();
  if(result?.success===false && typeof result.error==='string' && !Array.isArray(result.results))result.results=[];
  if(!result || typeof result.success!=='boolean' || !Array.isArray(result.results))throw new Error('後端回應無效');
  if(!response.ok && result.success)throw new Error('後端回應狀態不一致');
  return result;
 }catch {
  throw new Error('送交失敗，回寫狀態未知；請保留 JSON、檢視 git diff，並以相同事件重送確認。');
 }finally{clearTimeout(timeout);}
}
export function submissionMessage(result:SubmissionResult):string {
 const count=(status:EventResult['status'])=>result.results.filter(r=>r.status===status).length;
 const summary=`applied ${count('applied')} · skipped ${count('skipped-duplicate')} · rejected ${count('rejected')}`;
 const reasons=result.results.filter(r=>r.status==='rejected').map(r=>`${r.eventId}: ${r.reason || '拒絕'}`).join('；');
 const state=result.success?(count('applied')===0?'無新寫入；事件已處理，請檢視 git diff。':'已寫入本機工作區，尚未 commit/push，需檢視 git diff。'):'整批未回寫；請保留並下載 JSON。';
 return [state,summary,reasons,result.error,...(result.recomputeRequired || []).map(task=>`待重算：${task}`)].filter(Boolean).join('\n');
}
