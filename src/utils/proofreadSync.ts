import {proofreadKey,type ProofreadCorrection,type ProofreadSentence} from './proofread';

export type SyncState='unsaved'|'local'|'queued'|'syncing'|'synced'|'failed';
export type SyncEvent='change'|'stored'|'offline'|'retry'|'error';
// There is no authenticated write endpoint. No event can transition to synced.
export function transitionSync(_state:SyncState,event:SyncEvent):SyncState {
  return ({change:'unsaved',stored:'local',offline:'queued',retry:'syncing',error:'failed'} as const)[event];
}
export const syncLabel=(state:SyncState)=>({unsaved:'✎ 未儲存',local:'✓ 本機已存（尚未回寫 GitHub）',queued:'☷ 離線：已排入本機佇列',syncing:'⟳ 同步中（重試本機儲存）',synced:'✓ 已存雲端',failed:'⚠ 失敗：本機儲存未完成'}[state]);
export const QUEUE_KEY='reader-proofread-queue:v1';
export const draftKey=(course:string,session:string)=>`reader-proofread-draft:v1:${course}:${session}`;
export const altKey=(course:string,session:string,id:string)=>'reader-proofread-alt:v1:'+JSON.stringify([course,session,id]);
export function validCorrection(value:any):value is ProofreadCorrection {
  return !!value && ['course','session','segId','originalText','correctedText','time'].every(k=>typeof value[k]==='string') &&
    !!value.correctedText.trim() && ['accept','edit','awaiting'].includes(value.action) && Number.isFinite(Date.parse(value.time));
}
export function readQueue(storage:Storage):ProofreadCorrection[] {
  const raw=storage.getItem(QUEUE_KEY);
  if(!raw)return [];
  const data=JSON.parse(raw);
  if(data?.version!==1 || !Array.isArray(data.corrections) || !data.corrections.every(validCorrection))throw new Error('本機佇列格式錯誤，請保留原資料。');
  return data.corrections;
}
export function upsertQueue(queue:ProofreadCorrection[],correction:ProofreadCorrection):ProofreadCorrection[] {
  const key=proofreadKey(correction.course,correction.session,correction.segId);
  return [...queue.filter(c=>proofreadKey(c.course,c.session,c.segId)!==key),correction].sort((a,b)=>a.session.localeCompare(b.session)||a.segId.localeCompare(b.segId));
}
export function parseCorrections(value:any,course:string,session:string,sentences:ProofreadSentence[]):ProofreadCorrection[] {
  if(value?.version!==1 || !Array.isArray(value.corrections) || !value.corrections.length)throw new Error('需要 version:1 與非空 corrections 陣列。');
  const seen=new Set<string>();
  return value.corrections.map((c:any)=>{
    const source=sentences.find(s=>s.id===c?.segId);
    if(!validCorrection(c) || c.course!==course || c.session!==session || !source || c.originalText!==source.text || seen.has(c.segId))
      throw new Error('修正格式、講次、句 ID 或來源正文不符；未匯入任何句子。');
    seen.add(c.segId);
    // Pick existing export fields only; imported rawText is never applied.
    const {segId,originalText,correctedText,action,time}=c;
    return {course,session,segId,originalText,correctedText,action,time};
  });
}
export function previewImport(incoming:ProofreadCorrection[],current:Record<string,ProofreadCorrection>){
  return {total:incoming.length,overwrites:incoming.filter(c=>current[c.segId]).length,
    conflicts:incoming.filter(c=>current[c.segId] && current[c.segId].correctedText!==c.correctedText).length};
}
export function retainVersions(current:ProofreadCorrection|undefined,incoming:ProofreadCorrection){
  return {current:incoming,alternate:current};
}
/** Persisted drafts are unsaved only when they differ from the latest saved text.
 * Durable corrections and delivery queues remain export reminders, never navigation blockers.
 */
export function hasPendingProofread(storage:Storage,course?:string,session?:string):boolean {
  const prefix='reader-proofread-draft:v1:';
  try {
    for(let i=0;i<storage.length;i++){
      const key=storage.key(i)!;
      if(!key.startsWith(prefix))continue;
      const scope=key.slice(prefix.length),separator=scope.lastIndexOf(':');
      if(separator<1)continue;
      const draftCourse=scope.slice(0,separator),draftSession=scope.slice(separator+1);
      if((course && draftCourse!==course) || (session && draftSession!==session))continue;
      try{
        const draft=JSON.parse(storage.getItem(key) || 'null');
        if(draft?.version!==1 || typeof draft.id!=='string' || typeof draft.text!=='string' || typeof draft.originalText!=='string')continue;
        const saved=JSON.parse(storage.getItem(proofreadKey(draftCourse,draftSession,draft.id)) || 'null');
        const baseline=validCorrection(saved) && saved.course===draftCourse && saved.session===draftSession && saved.segId===draft.id && saved.originalText===draft.originalText
          ? saved.correctedText : draft.originalText;
        if(draft.text!==baseline)return true;
      }catch{/* An unreadable record alone is not evidence of unsaved content. */}
    }
  }catch{/* Active write failures are tracked by the panel's pending event. */}
  return false;
}
