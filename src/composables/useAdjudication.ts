import {computed,onMounted,onUnmounted,ref,watch,type Ref} from 'vue';
import {candidateKey,handleTransitionCopy,type Candidate} from '../utils/adjudication';
import {createAuditionController,type YoutubeAuditionPlayer} from '../utils/adjudicationAudition';
const HIDDEN_KEY='transcriptions-reader:v1:transition-notes-hidden';
export function useAdjudication(input:{courseId:()=>string;sessionId:Ref<string>;sentences:()=>{id:string;text?:string}[];mediaType:()=>string;audioUrl:()=>string;youtube:()=>YoutubeAuditionPlayer|null;loadSession:(id:string)=>Promise<void>}){
 const candidates=ref<Candidate[]>([]);const error=ref('');const hidden=ref(false);const auditionStatus=ref('');
 const enabled=new URLSearchParams(location.search).get('adjudicate')==='1';
 try{hidden.value=localStorage.getItem(HIDDEN_KEY)==='true';}catch{}
 function toggleHidden(){hidden.value=!hidden.value;try{localStorage.setItem(HIDDEN_KEY,String(hidden.value));}catch{}}
 let generation=0;
 let auditionRequest=0;
 let auditionTarget:{courseId:string;sessionId:string}|null=null;
 watch(input.courseId,async id=>{
  const token=++generation;candidates.value=[];error.value='';
  // Only seeded courses have a sidecar; do not invent a new lexicon for others.
  if(id!=='20261129-chaosheng-zhengxing')return;
  try{
   const response=await fetch(`${import.meta.env.BASE_URL}adjudication/${encodeURIComponent(id)}.json`,{cache:'no-store'});
   if(!response.ok)throw new Error('sidecar unavailable');
   const data=await response.json();
   if(token===generation){if(data.courseId!==id||data.version!==1||!Array.isArray(data.candidates))throw new Error('Invalid sidecar');candidates.value=data.candidates;}
  }catch{if(token===generation)error.value='候選詞清單無法載入，請稍後重試。';}
 },{immediate:true});
 const sessionCandidates=computed(()=>{
  const texts=new Map(input.sentences().map(s=>[s.id,s.text]));
  return candidates.value.filter(c=>c.courseId===input.courseId()&&c.sessionId===input.sessionId.value&&texts.get(c.sentenceId)===c.text);
 });
 const sentenceMap=computed(()=>{
  const map=new Map<string,Candidate[]>();
  for(const c of sessionCandidates.value){const rows=map.get(c.sentenceId)||[];rows.push(c);map.set(c.sentenceId,rows);}
  return map;
 });
 const audition=createAuditionController(message=>auditionStatus.value=message);
 async function playCandidate(c:Candidate){
  const request=++auditionRequest;
  audition.stop();
  if(c.courseId!==input.courseId())return;
  auditionTarget={courseId:c.courseId,sessionId:c.sessionId};
  if(c.sessionId!==input.sessionId.value){
   auditionStatus.value='正在載入試聽講次…';
   try{await input.loadSession(c.sessionId);}catch{if(request===auditionRequest){auditionTarget=null;auditionStatus.value='講次載入失敗，無法試聽。';}return;}
  }
  if(request!==auditionRequest)return;
  auditionTarget=null;
  if(!sessionCandidates.value.some(row=>candidateKey(row)===candidateKey(c))){auditionStatus.value='候選已過期，請重新載入。';return;}
  const audio=input.mediaType()==='audio/mp3'&&input.audioUrl()?document.getElementById('audio-element') as HTMLAudioElement:null;
  audition.start({start:c.start,audio,youtube:input.mediaType()==='video/youtube'?input.youtube():null});
 }
 function stopAudition(){const pending=auditionTarget!==null;auditionRequest++;auditionTarget=null;const active=audition.stop();auditionStatus.value='試聽已停止。';return pending||active;}
 watch([input.courseId,input.sessionId],()=>{
  if(auditionTarget && (auditionTarget.courseId!==input.courseId() || auditionTarget.sessionId!==input.sessionId.value)){auditionRequest++;auditionTarget=null;}
  audition.stop();auditionStatus.value='';
 });
 onMounted(()=>document.addEventListener('copy',handleTransitionCopy));
 onUnmounted(()=>{generation++;auditionRequest++;audition.stop();document.removeEventListener('copy',handleTransitionCopy);});
 return {candidates,sessionCandidates,sentenceMap,hidden,toggleHidden,enabled,error,auditionStatus,playCandidate,stopAudition};
}
