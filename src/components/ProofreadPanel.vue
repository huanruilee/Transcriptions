<script setup lang="ts">
import {computed, nextTick, onMounted, onBeforeUnmount, ref, watch} from 'vue';
import {isAwaiting, loadCorrection, proofreadKey, type ProofreadAction, type ProofreadCorrection, type ProofreadSentence} from '../utils/proofread';
import {READER_RATES} from '../utils/readerPersistence';
import {scrollToTarget} from '../utils/scrollToTarget';
import {markProgrammaticScroll} from '../utils/programmaticScroll';
import {QUEUE_KEY,draftKey,altKey,readQueue,upsertQueue,parseCorrections,previewImport,retainVersions,validCorrection,transitionSync,syncLabel,type SyncState} from '../utils/proofreadSync';
const props = defineProps<{course:string;session:string;sentences:ProofreadSentence[];activeId?:string|null;playbackRate?:number;currentTime?:number;playing?:boolean;audioError?:string}>();
const emit = defineEmits<{play:[sentence:ProofreadSentence];pending:[value:boolean];pause:[];rate:[value:number];mode:[value:{loop:boolean;continuous:boolean}]}>();
const onlyAwaiting = ref(false);
const corrections = ref<Record<string,ProofreadCorrection>>({});
const exportField = ref<HTMLTextAreaElement>();
const editor = ref<HTMLTextAreaElement>();
const filterInput = ref<HTMLInputElement>();
const canExport = computed(()=>Object.keys(corrections.value).length>0);
const message = ref('');
const exportJson = ref('');
const inlineEdit = ref<{id:string;text:string;invalid:boolean;composing:boolean;ended:number}|null>(null);
const positionKey='reader-proofread-position:v1';
const activeId=ref('');
const flashId=ref('');
const speed=ref(props.playbackRate ?? 1);
watch(()=>props.playbackRate,rate=>{speed.value=rate ?? 1;});
function changeSpeed(rate:number){
  speed.value=rate;
  emit('rate',rate);
  savePosition();
}
const positionWarning=ref('');
const draftWarning=ref('');
// A filtered neighbour is visible only until we leave it or decide on it.
const revealedId=ref('');
const loop=ref(false);
const continuous=ref(false);
const exportedAt=ref('');
const resume=ref<{course:string;session:string;segId:string;onlyAwaiting:boolean;scrollY:number;speed:number;exportedAt:string;continueRequested?:boolean}|null>(null);
const keyboardOffset=ref(0);
function updateViewport(){const v=window.visualViewport;keyboardOffset.value=inlineEdit.value && v?Math.max(0,window.innerHeight-v.height-v.offsetTop):0;}
watch(inlineEdit,()=>nextTick(updateViewport));
const undoEntry=ref<{id:string;previous?:ProofreadCorrection;alternateChanged?:boolean;previousAlternate?:ProofreadCorrection}|null>(null);
const pendingRemovals=ref(new Set<string>());
const pendingAlternateRestores=ref<Record<string,ProofreadCorrection|null>>({});
let flashTimer:ReturnType<typeof setTimeout>;
let scrollTimer:ReturnType<typeof setTimeout>;
const active=computed(()=>visible.value.find(s=>s.id===(inlineEdit.value?.id || activeId.value)) ?? visible.value[0]);
function savePosition(){
  try{localStorage.setItem(positionKey,JSON.stringify({course:props.course,session:props.session,segId:active.value?.id,onlyAwaiting:onlyAwaiting.value,scrollY:window.scrollY,speed:speed.value,exportedAt:exportedAt.value}));positionWarning.value='';}catch{positionWarning.value='續校位置儲存失敗，請匯出修正。';}
}
function select(s:ProofreadSentence,scroll=false){
  if(inlineEdit.value && inlineEdit.value.id!==s.id)return;
  if(revealedId.value!==s.id)revealedId.value='';
  activeId.value=s.id;
  resume.value=null;savePosition();
  if(scroll)nextTick(()=>{
    if(active.value?.id!==s.id || inlineEdit.value)return;
    focusActive();
    markProgrammaticScroll();
    scrollToTarget(document.getElementById(s.id));
    flashId.value=s.id;clearTimeout(flashTimer);flashTimer=setTimeout(()=>flashId.value='',1500);
  });
}
function nextAwaiting(s=active.value){
  if(inlineEdit.value){editor.value?.focus();return;}
  const index=props.sentences.findIndex(row=>row.id===s?.id);
  const next=[...props.sentences.slice(index+1),...props.sentences.slice(0,index+1)].find(awaiting);
  if(next)select(next,true);
  else nextTick(focusActive);
}
function adjacent(offset:number){
  if(!active.value || inlineEdit.value)return;
  const target=props.sentences[props.sentences.indexOf(active.value)+offset];
  if(target){revealedId.value=target.id;select(target,true);if(playable(target))play(target);else message.value=target.playbackBlockedReason || '此句沒有可用音訊時間軸。';}
}
function play(s:ProofreadSentence){select(s);emit('play',s);}
function rememberUndo(id:string,alternateChanged=false){
  const previous=corrections.value[id],previousAlternate=alternates.value[id];
  undoEntry.value={id,previous:previous ? {...previous} : undefined,alternateChanged,previousAlternate:previousAlternate ? {...previousAlternate} : undefined};
}
function removeCorrection(id:string){
  queue.value=queue.value.filter(c=>!(c.course===props.course && c.session===props.session && c.segId===id));
  try{
    localStorage.removeItem(proofreadKey(props.course,props.session,id));
    if(queueReadFailed.value)throw new Error('佇列原件不可讀，禁止覆寫');
    const latest=readQueue(localStorage).filter(c=>!(c.course===props.course && c.session===props.session && c.segId===id));
    localStorage.setItem(QUEUE_KEY,JSON.stringify({version:1,corrections:latest}));
    queue.value=latest;pendingRemovals.value.delete(id);delete states.value[id];
    return true;
  }catch{
    pendingRemovals.value.add(id);states.value[id]='failed';
    return false;
  }
}
function restoreAlternate(id:string,previous:ProofreadCorrection|null|undefined){
  if(previous)alternates.value[id]=previous;else delete alternates.value[id];
  pendingAlternateRestores.value[id]=previous ?? null;
  try{
    if(previous)localStorage.setItem(altKey(props.course,props.session,id),JSON.stringify(previous));
    else localStorage.removeItem(altKey(props.course,props.session,id));
    delete pendingAlternateRestores.value[id];return true;
  }catch{return false;}
}
function undo(){
  const entry=undoEntry.value;if(!entry || inlineEdit.value)return;
  let stored=true;
  if(entry.alternateChanged)stored=restoreAlternate(entry.id,entry.previousAlternate);
  if(entry.previous){corrections.value[entry.id]=entry.previous;stored=persistCorrection(entry.previous) && stored;}
  else{delete corrections.value[entry.id];stored=removeCorrection(entry.id) && stored;}
  if(!stored){states.value[entry.id]='failed';message.value='復原未能存於本機，請匯出保存。';}
  else message.value='✓ 已復原並存於本機。';
  undoEntry.value=null;exportJson.value='';exportedAt.value='';
  const row=props.sentences.find(s=>s.id===entry.id);if(row){revealedId.value=row.id;select(row,true);}
}
function continueReview(){
  const saved=resume.value;if(!saved)return;
  if(saved.session===props.session && !props.sentences.length)return;
  if(saved.session!==props.session){
    try{localStorage.setItem(positionKey,JSON.stringify({...saved,continueRequested:true}));}catch{}
    location.hash='session-'+saved.session;return;
  }
  onlyAwaiting.value=saved.onlyAwaiting===true;
  revealedId.value=saved.onlyAwaiting?saved.segId:'';activeId.value=saved.segId;
  changeSpeed(READER_RATES.includes(saved.speed)?saved.speed:1);
  nextTick(focusActive);
  markProgrammaticScroll(250);
  nextTick(()=>window.scrollTo?.(0,Math.max(0,Number(saved.scrollY)||0)));
  resume.value=null;
}
function onScroll(){if(resume.value)return;clearTimeout(scrollTimer);scrollTimer=setTimeout(savePosition,200);}
function flushPosition(){if(!resume.value)savePosition();}
onMounted(()=>{window.addEventListener('scroll',onScroll,{passive:true});window.addEventListener('pagehide',flushPosition);window.visualViewport?.addEventListener('resize',updateViewport);window.visualViewport?.addEventListener('scroll',updateViewport);});
onBeforeUnmount(()=>{window.removeEventListener('scroll',onScroll);window.removeEventListener('pagehide',flushPosition);window.visualViewport?.removeEventListener('resize',updateViewport);window.visualViewport?.removeEventListener('scroll',updateViewport);clearTimeout(scrollTimer);clearTimeout(flashTimer);});
watch(onlyAwaiting,savePosition);
watch([loop,continuous],()=>emit('mode',{loop:loop.value,continuous:continuous.value}));

const states=ref<Record<string,SyncState>>({});
const alternates=ref<Record<string,ProofreadCorrection>>({});
const queueReadFailed=ref(false);
const queue=ref<ProofreadCorrection[]>([]);
const online=ref(navigator.onLine);
const incoming=ref<ProofreadCorrection[]>([]);
const importSummary=computed(()=>previewImport(incoming.value,corrections.value));
const scopedQueue=computed(()=>queue.value.filter(c=>c.course===props.course && c.session===props.session));
const dirty=computed(()=>{const source=props.sentences.find(s=>s.id===inlineEdit.value?.id);return !!source && !!inlineEdit.value && (states.value[source.id]==='failed' || inlineEdit.value.text!==savedText(source));});
const pendingWork=computed(()=>dirty.value || Object.values(states.value).includes('failed'));
watch(pendingWork,value=>emit('pending',value));
const overviewState=computed<SyncState>(()=>Object.values(states.value).includes('failed')?'failed':dirty.value?'unsaved':!online.value && scopedQueue.value.length?'queued':Object.values(states.value).includes('syncing')?'syncing':'local');
const rowState=(s:ProofreadSentence):SyncState|null=>{
 if(states.value[s.id]==='failed')return 'failed';
 if(inlineEdit.value?.id===s.id && dirty.value)return 'unsaved';
 if(corrections.value[s.id] || scopedQueue.value.some(c=>c.segId===s.id)){
  const state=states.value[s.id];
  return state && state!=='unsaved' ? state : online.value?'local':'queued';
 }
 return null;
};
let selectionPointer:{id:number;x:number;y:number;moved:boolean}|null=null;
let recentDragUntil=0;
function startSelection(event:PointerEvent){
 if(event.button!==0)return;
 recentDragUntil=0;
 selectionPointer={id:event.pointerId,x:event.clientX,y:event.clientY,moved:false};
}
function moveSelection(event:PointerEvent){
 const pointer=selectionPointer;
 if(pointer && pointer.id===event.pointerId && Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)>5)pointer.moved=true;
}
function endSelection(event:PointerEvent){
 if(!selectionPointer || selectionPointer.id!==event.pointerId)return;
 moveSelection(event);
 if(selectionPointer.moved)recentDragUntil=performance.now()+650;
 selectionPointer=null;
}
function cancelSelection(){selectionPointer=null;}
function doubleClick(s:ProofreadSentence){
 // Native double-click selects a word too; only a preceding pointer drag suppresses editing.
 if(performance.now()<recentDragUntil)return;
 beginInline(s);
}
function persistDraft(){
 const edit=inlineEdit.value;
 if(!edit)return;
 if(!dirty.value){clearDraft();return;}
 if(!edit.text.trim()){if(states.value[edit.id]!=='failed')clearDraft();return;}
 try{localStorage.setItem(draftKey(props.course,props.session),JSON.stringify({version:1,id:edit.id,text:edit.text,originalText:props.sentences.find(s=>s.id===edit.id)?.text}));if(states.value[edit.id]!=='failed')states.value[edit.id]='unsaved';}
 catch{states.value[edit.id]='failed';message.value='⚠ 草稿儲存失敗，請保留文字並重試。';}
}
watch(()=>inlineEdit.value?.text,persistDraft,{flush:'sync'});
function clearDraft(){try{localStorage.removeItem(draftKey(props.course,props.session));draftWarning.value='';}catch{draftWarning.value='⚠ 草稿清除失敗。';}}
function persistCorrection(c:ProofreadCorrection){
 // A newer decision supersedes any failed Undo deletion for this sentence.
 pendingRemovals.value.delete(c.segId);
 exportJson.value='';
 queue.value=upsertQueue(queue.value,c);
 states.value[c.segId]=transitionSync(states.value[c.segId] || 'unsaved','change');
 try{
  localStorage.setItem(proofreadKey(c.course,c.session,c.segId),JSON.stringify(c));
  if(queueReadFailed.value)throw new Error('佇列原件不可讀，禁止覆寫');
  const latest=readQueue(localStorage);
  queue.value=Object.values(corrections.value).reduce((all,item)=>upsertQueue(all,item),latest);
  localStorage.setItem(QUEUE_KEY,JSON.stringify({version:1,corrections:queue.value}));
  states.value[c.segId]=transitionSync(states.value[c.segId],online.value?'stored':'offline');
  message.value=online.value?'本機已存；尚未回寫 GitHub。':'離線：已排入本機佇列。';
  return true;
 }catch{states.value[c.segId]='failed';message.value='⚠ 本機儲存失敗，請重試或立即匯出。';return false;}
}
async function retry(){
 try{readQueue(localStorage);queueReadFailed.value=false;}catch{queueReadFailed.value=true;}
 for(const c of Object.values(corrections.value))states.value[c.segId]=transitionSync(states.value[c.segId] || 'failed','retry');
 await nextTick();
 // Retry local durability only. No cloud write endpoint exists; never clear the delivery queue on online.
 for(const id of [...pendingRemovals.value])removeCorrection(id);
 for(const c of Object.values(corrections.value))persistCorrection(c);
 for(const [id,previous] of Object.entries(pendingAlternateRestores.value)){
  if(!restoreAlternate(id,previous))states.value[id]='failed';
  else if(!corrections.value[id] && !pendingRemovals.value.has(id))delete states.value[id];
 }
 persistDraft();
 if(Object.values(states.value).includes('failed'))message.value='⚠ 部分句子本機儲存仍失敗，請重試或立即匯出。';
}
function connectivity(){online.value=navigator.onLine;if(online.value)void retry();else for(const c of scopedQueue.value)states.value[c.segId]='queued';}
function beforeUnload(event:BeforeUnloadEvent){if(pendingWork.value){event.preventDefault();event.returnValue='';}}
onMounted(()=>{window.addEventListener('pointermove',moveSelection,{passive:true});window.addEventListener('pointerup',endSelection);window.addEventListener('pointercancel',cancelSelection);window.addEventListener('online',connectivity);window.addEventListener('offline',connectivity);window.addEventListener('beforeunload',beforeUnload);});
onBeforeUnmount(()=>{persistDraft();window.removeEventListener('pointermove',moveSelection);window.removeEventListener('pointerup',endSelection);window.removeEventListener('pointercancel',cancelSelection);window.removeEventListener('online',connectivity);window.removeEventListener('offline',connectivity);window.removeEventListener('beforeunload',beforeUnload);});
function previewJson(text:string){
 try{incoming.value=parseCorrections(JSON.parse(text),props.course,props.session,props.sentences);message.value='';}
 catch(error){incoming.value=[];message.value='⚠ '+(error instanceof Error?error.message:'JSON 格式錯誤');}
}
async function importFile(event:Event){
 const input=event.target as HTMLInputElement;const file=input.files?.[0];
 if(file)try{previewJson(await file.text());}catch{message.value='⚠ 無法讀取檔案。';}
 input.value='';
}
function applyImport(){
 if(inlineEdit.value){message.value='請先儲存或取消草稿，再匯入。';return;}
 for(const c of incoming.value){
  rememberUndo(c.segId,true);
  const source=props.sentences.find(s=>s.id===c.segId)!;
  const existing=corrections.value[c.segId];
  const previous=existing?.correctedText===c.correctedText && alternates.value[c.segId] ? alternates.value[c.segId] : existing || { ...c,correctedText:source.text,action:'accept' as const };
  const versions=retainVersions(previous,c);
  try{localStorage.setItem(altKey(props.course,props.session,c.segId),JSON.stringify(versions.alternate));}
  catch{message.value='⚠ 舊版本備份失敗，停止匯入，請匯出保存。';return;}
  delete pendingAlternateRestores.value[c.segId];
  alternates.value[c.segId]=previous;
  corrections.value[c.segId]=c;exportedAt.value='';savePosition();
  if(!persistCorrection(c))return;
 }
 incoming.value=[];
}
function switchVersion(s:ProofreadSentence){
 if(inlineEdit.value){message.value='請先儲存或取消草稿。';return;}
 const alternate=alternates.value[s.id];const current=corrections.value[s.id];if(!alternate || !current)return;
 rememberUndo(s.id,true);
 try{localStorage.setItem(altKey(props.course,props.session,s.id),JSON.stringify(current));}
 catch{message.value='⚠ 保留版本失敗，未切換。';return;}
 delete pendingAlternateRestores.value[s.id];
 alternates.value[s.id]=current;corrections.value[s.id]=alternate;exportedAt.value='';savePosition();persistCorrection(alternate);
}
function exportRawQueue(){
 const raw=localStorage.getItem(QUEUE_KEY) || '';
 const url=URL.createObjectURL(new Blob([raw],{type:'text/plain;charset=utf-8'}));
 const link=document.createElement('a');link.href=url;link.download='proofread-queue-backup.txt';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportQueue(){
 const content=JSON.stringify({version:1,exportedAt:new Date().toISOString(),corrections:queue.value},null,2);
 const url=URL.createObjectURL(new Blob([content],{type:'application/json;charset=utf-8'}));
 const link=document.createElement('a');link.href=url;link.download='proofread-queue.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
defineExpose({previewJson,pendingWork});
const savedText=(s:ProofreadSentence)=>corrections.value[s.id]?.correctedText ?? s.text;
function mountEditor(node:{el:unknown}){
  if(node.el instanceof HTMLTextAreaElement){
    editor.value=node.el;
    node.el.focus();
  }
}
function beginInline(s:ProofreadSentence){
  if(inlineEdit.value){
    message.value='請先儲存或取消正在編輯的句子。';
    editor.value?.focus();
    return;
  }
  select(s);
  inlineEdit.value={id:s.id,text:savedText(s),invalid:false,composing:false,ended:-Infinity};
}
function focusActive(){
  if(inlineEdit.value){editor.value?.focus();return;}
  const row=active.value;
  const element=row && document.getElementById(row.id)?.querySelector<HTMLElement>('.proofread-corrected');
  (element || filterInput.value)?.focus();
}
function focusNext(s:ProofreadSentence){
 const target=visible.value[visible.value.indexOf(s)+1];
 if(target)document.getElementById(target.id)?.querySelector<HTMLElement>('.proofread-corrected')?.focus();
}
function closeInline(s:ProofreadSentence,save:boolean){
  const edit=inlineEdit.value;
  if(!edit || edit.id!==s.id || (save && edit.composing))return;
  if(save){
    if(!edit.text.trim()){
      edit.invalid=true;
      editor.value?.focus();
      return;
    }
    const changed=edit.text!==savedText(s) || states.value[s.id]==='failed';
    const stored=decide(s,edit.text===s.text?'accept':'edit',edit.text);
    // Keep changed or previously failed edits open until their correction is durable.
    if(!stored && changed)return;
  }
  clearDraft();
  inlineEdit.value=null;
  if(save){savePosition();nextAwaiting(s);}
  else nextTick(focusActive);
}
function endComposition(event:CompositionEvent){
  const edit=inlineEdit.value;
  if(!edit)return;
  edit.text=(event.target as HTMLTextAreaElement).value;
  edit.composing=false;
  edit.ended=performance.now();
}
function inlineKeydown(event:KeyboardEvent,s:ProofreadSentence){
  const edit=inlineEdit.value;
  if(!edit || edit.composing || event.isComposing || event.keyCode===229)return;
  if(event.key==='Escape' || (event.key==='Enter' && !event.shiftKey)){
    event.preventDefault();
    // WebKit can deliver the confirming Enter just after compositionend.
    if(performance.now()-edit.ended<60)return;
    closeInline(s,event.key==='Enter');
  }
}
const linkedId = ref(new URLSearchParams(location.search).get('segId') || new URLSearchParams(location.search).get('sentence') || new URLSearchParams(location.search).get('segment') || '');
watch(()=>[props.course,props.session,props.sentences],()=>{
  revealedId.value='';positionWarning.value='';draftWarning.value='';undoEntry.value=null;pendingRemovals.value.clear();pendingAlternateRestores.value={};
  try{const saved=JSON.parse(localStorage.getItem(positionKey)||'null');resume.value=saved?.course===props.course && typeof saved.session==='string' && typeof saved.segId==='string'?saved:null;exportedAt.value=resume.value?.session===props.session?resume.value.exportedAt||'':'';}catch{}
  activeId.value=linkedId.value || props.sentences.find(isAwaiting)?.id || props.sentences[0]?.id || '';
  inlineEdit.value=null;corrections.value={};states.value={};alternates.value={};incoming.value=[];exportJson.value='';message.value='';
  try{queue.value=readQueue(localStorage);queueReadFailed.value=false;}catch{queueReadFailed.value=true;message.value='⚠ 佇列讀取失敗，請先備份瀏覽器資料。';}
  for(const s of props.sentences){
    let saved:ProofreadCorrection|null=null;
    try { saved=loadCorrection(localStorage,props.course,props.session,s); } catch { message.value='本機儲存不可用，請匯出保存。'; }
    if(saved){corrections.value[s.id]=saved;states.value[s.id]=online.value?'local':'queued';}
    try{const alternate=JSON.parse(localStorage.getItem(altKey(props.course,props.session,s.id)) || 'null');
      if(validCorrection(alternate) && alternate.course===props.course && alternate.session===props.session && alternate.segId===s.id && alternate.originalText===s.text)alternates.value[s.id]=alternate;
    }catch{message.value='⚠ 備選版本讀取失敗。';}

  }
  try{const draft=JSON.parse(localStorage.getItem(draftKey(props.course,props.session)) || 'null');
   if(draft?.version===1 && typeof draft.text==='string' && props.sentences.some(s=>s.id===draft.id && s.text===draft.originalText))
    inlineEdit.value={id:draft.id,text:draft.text,invalid:false,composing:false,ended:-Infinity};
  }catch{message.value='⚠ 草稿讀取失敗，請先保留瀏覽器資料。';}
  emit('pending',pendingWork.value);
  nextTick(()=>{if(resume.value?.continueRequested && resume.value.session===props.session)continueReview();else if(linkedId.value){markProgrammaticScroll(250);scrollToTarget(document.getElementById(linkedId.value),{forceInstant:true});}});
},{immediate:true});
const awaiting = (s:ProofreadSentence)=>corrections.value[s.id] ? corrections.value[s.id].action==='awaiting' : isAwaiting(s);
const visible = computed(()=>props.sentences.filter(s=>!onlyAwaiting.value || awaiting(s) || s.id===inlineEdit.value?.id || s.id===linkedId.value || s.id===revealedId.value));
watch(active,row=>{activeId.value=row?.id ?? '';},{immediate:true});
const checked = computed(()=>Object.values(corrections.value).filter(c=>c.action!=='awaiting').length);
const pending = computed(()=>props.sentences.filter(awaiting).length);
function decide(s:ProofreadSentence,action:ProofreadAction,text=savedText(s)){
  if(!text?.trim()){message.value='校正文不可空白。';return false;}

  const correction:ProofreadCorrection={course:props.course,session:props.session,segId:s.id,originalText:s.text,correctedText:text,action,time:new Date().toISOString()};
  const existing=corrections.value[s.id];
  if(!existing || existing.correctedText!==text || existing.action!==action)rememberUndo(s.id);
  if(revealedId.value===s.id)revealedId.value='';
  corrections.value[s.id]=correction;exportedAt.value='';savePosition();
  exportJson.value='';
  const stored=persistCorrection(correction);
  if(inlineEdit.value && !visible.value.includes(s))editor.value?.focus();
  if(!inlineEdit.value)nextAwaiting(s);
  return stored;
}
function json(){
  exportJson.value=JSON.stringify({version:1,exportedAt:new Date().toISOString(),corrections:props.sentences.flatMap(s=>corrections.value[s.id]?[corrections.value[s.id]]:[])},null,2);
  return exportJson.value;
}
function showJson(){
  json();
  nextTick(()=>{
    exportField.value?.focus();
    markProgrammaticScroll(250);
    exportField.value?.scrollIntoView?.({block:'center'});
  });
}
function markExported(){exportedAt.value=new Date().toISOString();savePosition();}
function download(){
  const url=URL.createObjectURL(new Blob([json()],{type:'application/json;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download=`proofread-${props.course}-${props.session}.json`;link.click();markExported();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function copy(){
  const text=json();
  try{await navigator.clipboard.writeText(text);markExported();message.value='已複製修正 JSON。';}
  catch{showJson();message.value='剪貼簿不可用，請從下方 JSON 欄位手動複製。';}
}
const playable=(s:ProofreadSentence)=>!s.playbackBlockedReason && Number.isFinite(s.start_time)&&Number.isFinite(s.end_time)&&s.start_time>=0&&s.end_time>s.start_time;
</script>
<template>
  <section class="proofread-panel" aria-label="逐句校核" @copy.stop @keydown.space.stop>
    <p>校核只保存在此瀏覽器；雙擊校正文或按編輯，Enter 儲存、Esc 取消、Shift+Enter 換行。離焦保留草稿，標待核及匯出只使用已存文字。rawText 原始辨識唯讀。</p>
    <p>修改只存在此裝置，尚未送出。<span v-if="exportedAt">已匯出：{{ exportedAt }}</span></p>
    <p v-if="resume">上次校到第{{ resume.session }}講 {{ resume.segId }} <button data-testid="proofread-resume" @click="continueReview">繼續</button></p>
    <details class="proofread-sync-help"><summary>本機校訂如何上線？</summary><p>本機修改不會自動上線。尚未回寫 GitHub，請匯出 JSON 交由 agent 開 PR。</p><ol><li>下載修正 JSON（或離線佇列）。</li><li>交給 agent 存入 reviews/reader-proofread/，核對來源與 rawText。</li><li>開 PR → CI 綠 → 審查後 merge 上線。</li></ol><p>本機佇列在恢復連線後僅重試本機儲存，沒有雲端同步後端。匯出不代表已發布。</p></details>
    <div class="proofread-toolbar">
    <p role="status" aria-live="polite">本講 已校 {{ checked }}／待核 {{ pending }}／總句數 {{ sentences.length }} · 已處理 {{ checked }}/{{ checked + pending }} · {{ pending===0 ? '待核已完成' : '繼續校核' }}</p>
    <label class="proofread-filter"><input ref="filterInput" data-testid="proofread-filter" v-model="onlyAwaiting" @change="revealedId=''" type="checkbox">只顯示待核句</label>
    <p v-if="onlyAwaiting && linkedId">深連結目標保留顯示，可取消定位後只看待核。<button @click="linkedId=''">取消定位</button></p>
    <div class="proofread-actions">
      <button :disabled="!canExport" @click="download">下載修正 JSON</button><button :disabled="!canExport" @click="copy">複製修正 JSON</button><button :disabled="!canExport" data-testid="proofread-json" @click="showJson">顯示 JSON</button>
    </div>
    <p class="proofread-save-status" aria-live="polite">{{ canExport || dirty || overviewState==='failed' ? syncLabel(overviewState) : '○ 尚未校核（沒有本機修正）' }} · 交付佇列 {{ scopedQueue.length }} 句</p>
    <button v-if="overviewState==='failed'" data-action="retry" @click="retry">重試</button>
    <p>尚未回寫 GitHub，請匯出 JSON 交由 agent 開 PR</p>

    <p v-if="message" aria-live="polite">{{ message }}</p>
    <p v-if="positionWarning" aria-live="polite">{{ positionWarning }}</p>
    <p v-if="draftWarning" aria-live="polite">{{ draftWarning }}</p>
    </div>
    <details class="proofread-transfer"><summary>匯入與佇列</summary>
    <label class="proofread-import">匯入修正 JSON <input type="file" accept="application/json,.json" aria-label="匯入修正 JSON" @change="importFile"></label>
    <button v-if="queue.length" @click="exportQueue">匯出本機佇列</button>
    <button v-if="queueReadFailed" @click="exportRawQueue">匯出佇列原件備份</button>
    </details>
    <div v-if="incoming.length" data-testid="import-preview" role="region" aria-label="匯入預覽"><p>將覆蓋 {{ importSummary.total }} 句（其中已存 {{ importSummary.overwrites }} 句，衝突 {{ importSummary.conflicts }} 句）。覆蓋前保留舊版本，可在每句下方查看及切換。</p><button data-action="confirm-import" @click="applyImport">確認匯入</button><button data-action="cancel-import" @click="incoming=[]">取消</button></div>
    <textarea v-if="exportJson" ref="exportField" data-testid="proofread-export" aria-label="修正 JSON（唯讀）" :value="exportJson" readonly rows="8" />
    <p v-if="!visible.length">目前沒有待核句。</p>
    <article v-for="s in visible" :key="s.id" :id="s.id" class="proofread-row" @focusin="activeId!==s.id && select(s)" :class="{'proofread-linked':s.id===linkedId,active:s.id===props.activeId,'proofread-flash':s.id===flashId,'proofread-playing':playing && currentTime!==undefined && currentTime>=s.start_time && currentTime<s.end_time}">
      <p>{{ s.id }} · {{ awaiting(s)?'待核':corrections[s.id]?'已校（本機）':'未校' }} · <button class="proofread-time" :aria-label="`播放 ${s.id} 時間碼`" :disabled="!playable(s)" @click.stop="play(s)">{{ s.start_time }}–{{ s.end_time }} 秒</button></p>
      <p class="proofread-save-status" aria-live="polite">{{ rowState(s) ? syncLabel(rowState(s)!) : '○ 未修改' }}</p>
      <button v-if="rowState(s)==='failed'" data-action="retry-row" @click="retry">重試本機儲存</button>
      <div class="proofread-compare">
        <div><strong>rawText 原始辨識</strong><p class="proofread-raw">{{ s.rawText ?? '此句未提供 rawText' }}</p></div>
        <div :class="{'proofread-different':s.rawText!==savedText(s)}">
          <strong>校正文（{{ s.rawText===savedText(s)?'與原始相同':'與原始不同' }}）</strong>
          <template v-if="inlineEdit?.id===s.id">
            <textarea @vue:mounted="mountEditor" @vue:unmounted="editor=undefined" data-testid="proofread-inline"
              :aria-label="`編輯校正文 ${s.id}`" :aria-invalid="inlineEdit.invalid"
              :aria-describedby="inlineEdit.invalid ? `error-${s.id}` : undefined"
              v-model="inlineEdit.text" rows="3" @input="inlineEdit.invalid=false"
              @compositionstart="inlineEdit.composing=true" @compositionend="endComposition"
              @keydown.stop="inlineKeydown($event,s)" />
            <p v-if="inlineEdit.invalid" :id="`error-${s.id}`" role="alert">校正文不可空白。</p>
            <div class="proofread-actions">
              <button data-action="save" @click="closeInline(s,true)">儲存</button>
              <button data-action="cancel" @click="closeInline(s,false)">取消</button>
            </div>
          </template>
          <p v-else class="proofread-corrected" role="button" tabindex="0"
            @keydown.enter.stop.prevent="beginInline(s)" @keydown.space.stop.prevent="beginInline(s)"
            @pointerdown="startSelection" @dblclick="doubleClick(s)" :aria-label="`編輯校正文 ${s.id}`">{{ savedText(s) }}</p>
        </div>
      </div>
      <div class="proofread-actions">
        <template v-if="inlineEdit?.id!==s.id">
          <button data-action="accept" @click="decide(s,'accept')">✓ 接受</button>
          <button data-action="edit" @click="beginInline(s)">✎ 編輯</button>
          <button data-action="next" :disabled="visible.indexOf(s)===visible.length-1" @click="focusNext(s)">↓ 下一句</button>
        </template>
        <button data-action="awaiting" @mousedown.prevent @click="decide(s,'awaiting')">? 標待核</button>
        <button data-action="play" @mousedown.prevent :disabled="!playable(s)" @click="play(s)">▶ 播放該句</button>
      </div>
      <details v-if="alternates[s.id]" data-testid="alternate-version"><summary>查看另一版本</summary><p>{{ alternates[s.id].correctedText }}</p><button data-action="switch-version" @click="switchVersion(s)">使用另一版本（保留目前版本）</button></details>
      <p v-if="inlineEdit?.id===s.id && inlineEdit.text!==savedText(s)">有未儲存改字</p>
      <p v-if="audioError && activeId===s.id" role="alert">{{ audioError }} <button @click="play(s)">重試音訊</button></p>
    </article>
    <div class="proofread-bottom" :style="{bottom:keyboardOffset+'px'}" aria-label="本句主操作列">
      <span>{{ active?.id || '沒有待核句' }}</span>
      <template v-if="inlineEdit && active">
        <button data-testid="bottom-save" @mousedown.prevent @click="closeInline(active,true)">儲存</button>
        <button @mousedown.prevent @click="closeInline(active,false)">取消</button>
      </template>
      <template v-else-if="active">
        <button :disabled="!playable(active)" @mousedown.prevent @click="play(active)">播放本句／重播</button>
        <button v-if="playing" @mousedown.prevent @click="emit('pause')">暫停</button>
        <button @click="decide(active,'accept')">✓ 接受本句</button>
        <button @click="beginInline(active)">✎ 編輯本句</button>
        <button @click="decide(active,'awaiting')">? 本句仍待核</button>
        <button @click="nextAwaiting()">下一待核</button>
      </template>
      <button :disabled="!undoEntry || !!inlineEdit" @click="undo">Undo 復原</button>
      <template v-if="!inlineEdit">
      <button :disabled="!!inlineEdit" @click="adjacent(-1)">上一句</button><button :disabled="!!inlineEdit" @click="adjacent(1)">下一句</button>
      <label>速度 <select aria-label="校核播放速度" :value="speed" @change="changeSpeed(Number(($event.target as HTMLSelectElement).value))"><option v-for="rate in READER_RATES" :key="rate" :value="rate">{{ rate }}x</option></select></label>
      <label><input type="checkbox" v-model="loop">單句循環</label><label><input type="checkbox" v-model="continuous">連續播放</label>
      </template>
    </div>
  </section>
</template>
<style scoped>
.proofread-panel{padding-bottom:220px}.proofread-bottom{position:fixed;bottom:0;left:0;right:0;z-index:110;background:var(--card-bg,#fff);border-top:1px solid #888;padding:.4rem .5rem calc(.4rem + env(safe-area-inset-bottom));display:flex;flex-wrap:wrap;align-items:center;gap:.3rem}.proofread-bottom select{min-height:44px}.proofread-flash{animation:proofread-flash 1.5s}.proofread-playing{border:3px solid var(--accent-color,#b86920)}@keyframes proofread-flash{from{background:var(--highlight-bg,#ffe6a0)}to{background:transparent}}

.proofread-toolbar{position:sticky;top:var(--reader-header-height,var(--header-height,0px));z-index:41;background:var(--card-bg,#fff);display:flex;align-items:center;flex-wrap:wrap;gap:.25rem .75rem;border-bottom:1px solid var(--border-color,#999)}
.proofread-transfer>summary{min-height:44px;align-content:center;cursor:pointer}.proofread-toolbar p{margin:0;font-size:.9rem}
.proofread-toolbar .proofread-actions{gap:.25rem}
.proofread-panel .proofread-toolbar button{padding:.25rem;font-size:.85rem}
.proofread-panel button,.proofread-corrected{touch-action:manipulation}
.proofread-corrected{user-select:text;-webkit-user-select:text}
.proofread-row :is(button,textarea,.proofread-corrected){scroll-margin-top:calc(var(--reader-header-height,60px) + 12rem)}
[aria-invalid=true]{outline:2px solid #c44}

.proofread-panel{margin-block:1rem;overflow-wrap:anywhere}.proofread-row{border:1px solid var(--border-color,#999);border-radius:8px;margin-block:1rem;padding:1rem;scroll-margin-top:100px}.proofread-linked{outline:3px solid var(--accent-color,#b86920)}.proofread-compare{display:grid;grid-template-columns:1fr 1fr;gap:1rem}.proofread-raw,.proofread-corrected{white-space:pre-wrap}.proofread-corrected{cursor:text}.proofread-panel textarea{box-sizing:border-box;width:100%;min-height:88px;font:inherit;color:inherit;background:var(--bg-main,#fff);border:1px solid #888;padding:.5rem}.proofread-different{border-inline-start:3px solid var(--accent-color,#b86920);padding-inline-start:.6rem}.proofread-actions{display:flex;flex-wrap:wrap;gap:.5rem}.proofread-panel button,.proofread-filter{min-height:44px;min-width:44px;padding:.5rem;cursor:pointer}.proofread-filter{display:flex;align-items:center;gap:.5rem}.proofread-filter input{width:24px;height:24px}@media(max-width:600px){.proofread-compare{grid-template-columns:1fr}.proofread-row{padding:.7rem}}
.proofread-row.active{box-shadow:inset 4px 0 var(--accent-color)}
.proofread-import{max-width:100%}.proofread-import input{max-width:100%;min-height:44px;color:inherit}.proofread-save-status{font-weight:600}.proofread-panel textarea{background:var(--input-bg)}
</style>
