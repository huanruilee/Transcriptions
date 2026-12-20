<script setup lang="ts">
import {computed, nextTick, onMounted, onBeforeUnmount, ref, watch} from 'vue';
import {isAwaiting, loadCorrection, proofreadKey, type ProofreadAction, type ProofreadCorrection, type ProofreadSentence} from '../utils/proofread';
import {QUEUE_KEY,draftKey,altKey,readQueue,upsertQueue,parseCorrections,previewImport,retainVersions,validCorrection,transitionSync,syncLabel,type SyncState} from '../utils/proofreadSync';
const props = defineProps<{course:string;session:string;sentences:ProofreadSentence[];activeId?:string|null}>();
const emit = defineEmits<{play:[sentence:ProofreadSentence];pending:[value:boolean]}>();
const onlyAwaiting = ref(false);
const corrections = ref<Record<string,ProofreadCorrection>>({});
const exportField = ref<HTMLTextAreaElement>();
const editor = ref<HTMLTextAreaElement>();
const filterInput = ref<HTMLInputElement>();
const canExport = computed(()=>Object.keys(corrections.value).length>0);
const message = ref('');
const exportJson = ref('');
const inlineEdit = ref<{id:string;text:string;invalid:boolean;composing:boolean;ended:number}|null>(null);
const states=ref<Record<string,SyncState>>({});
const alternates=ref<Record<string,ProofreadCorrection>>({});
const queueReadFailed=ref(false);
const queue=ref<ProofreadCorrection[]>([]);
const online=ref(navigator.onLine);
const incoming=ref<ProofreadCorrection[]>([]);
const importSummary=computed(()=>previewImport(incoming.value,corrections.value));
const scopedQueue=computed(()=>queue.value.filter(c=>c.course===props.course && c.session===props.session));
const dirty=computed(()=>{const source=props.sentences.find(s=>s.id===inlineEdit.value?.id);return !!source && !!inlineEdit.value && inlineEdit.value.text!==savedText(source);});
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
 if(!dirty.value || !edit.text.trim()){clearDraft();return;}
 try{localStorage.setItem(draftKey(props.course,props.session),JSON.stringify({version:1,id:edit.id,text:edit.text,originalText:props.sentences.find(s=>s.id===edit.id)?.text}));states.value[edit.id]='unsaved';}
 catch{states.value[edit.id]='failed';message.value='⚠ 草稿儲存失敗，請保留文字並重試。';}
}
watch(()=>inlineEdit.value?.text,persistDraft,{flush:'sync'});
function clearDraft(){try{localStorage.removeItem(draftKey(props.course,props.session));}catch{message.value='⚠ 草稿清除失敗。';}}
function persistCorrection(c:ProofreadCorrection){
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
 for(const c of Object.values(corrections.value))persistCorrection(c);
 persistDraft();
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
  const source=props.sentences.find(s=>s.id===c.segId)!;
  const existing=corrections.value[c.segId];
  const previous=existing?.correctedText===c.correctedText && alternates.value[c.segId] ? alternates.value[c.segId] : existing || { ...c,correctedText:source.text,action:'accept' as const };
  const versions=retainVersions(previous,c);
  try{localStorage.setItem(altKey(props.course,props.session,c.segId),JSON.stringify(versions.alternate));}
  catch{message.value='⚠ 舊版本備份失敗，停止匯入，請匯出保存。';return;}
  alternates.value[c.segId]=previous;
  corrections.value[c.segId]=c;
  if(!persistCorrection(c))return;
 }
 incoming.value=[];
}
function switchVersion(s:ProofreadSentence){
 if(inlineEdit.value){message.value='請先儲存或取消草稿。';return;}
 const alternate=alternates.value[s.id];const current=corrections.value[s.id];if(!alternate || !current)return;
 try{localStorage.setItem(altKey(props.course,props.session,s.id),JSON.stringify(current));}
 catch{message.value='⚠ 保留版本失敗，未切換。';return;}
 alternates.value[s.id]=current;corrections.value[s.id]=alternate;persistCorrection(alternate);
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
  inlineEdit.value={id:s.id,text:savedText(s),invalid:false,composing:false,ended:-Infinity};
}
function focusNext(s:ProofreadSentence){
 const target=visible.value[visible.value.indexOf(s)+1];
 if(target)document.getElementById(target.id)?.querySelector<HTMLElement>('.proofread-corrected')?.focus();
}
function restoreFocus(s:ProofreadSentence){
  const index=props.sentences.indexOf(s);
  nextTick(()=>{
    const target=visible.value.includes(s) ? s :
      props.sentences.slice(index+1).find(row=>visible.value.includes(row)) ?? visible.value[0];
    const element=target && document.getElementById(target.id)?.querySelector<HTMLElement>('.proofread-corrected');
    (element || filterInput.value)?.focus();
  });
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
    const stored=decide(s,edit.text===s.text?'accept':'edit',edit.text);
    if(!stored)return;
  }
  clearDraft();
  inlineEdit.value=null;
  restoreFocus(s);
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
  nextTick(()=>{if(linkedId.value)document.getElementById(linkedId.value)?.scrollIntoView?.({block:'center'});});
},{immediate:true});
const awaiting = (s:ProofreadSentence)=>corrections.value[s.id] ? corrections.value[s.id].action==='awaiting' : isAwaiting(s);
const visible = computed(()=>props.sentences.filter(s=>!onlyAwaiting.value || awaiting(s) || s.id===inlineEdit.value?.id || s.id===linkedId.value));
const checked = computed(()=>Object.values(corrections.value).filter(c=>c.action!=='awaiting').length);
const pending = computed(()=>props.sentences.filter(awaiting).length);
function decide(s:ProofreadSentence,action:ProofreadAction,text=savedText(s)){
  if(!text?.trim()){message.value='校正文不可空白。';return false;}

  const correction:ProofreadCorrection={course:props.course,session:props.session,segId:s.id,originalText:s.text,correctedText:text,action,time:new Date().toISOString()};
  corrections.value[s.id]=correction;
  exportJson.value='';
  const stored=persistCorrection(correction);
  if(!visible.value.includes(s)){
    if(inlineEdit.value)editor.value?.focus();
    else restoreFocus(s);
  }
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
    exportField.value?.scrollIntoView?.({block:'center'});
  });
}
function download(){
  const url=URL.createObjectURL(new Blob([json()],{type:'application/json;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download=`proofread-${props.course}-${props.session}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function copy(){
  const text=json();
  try{await navigator.clipboard.writeText(text);message.value='已複製修正 JSON。';}
  catch{showJson();message.value='剪貼簿不可用，請從下方 JSON 欄位手動複製。';}
}
const playable=(s:ProofreadSentence)=>!s.playbackBlockedReason && Number.isFinite(s.start_time)&&Number.isFinite(s.end_time)&&s.start_time>=0&&s.end_time>s.start_time;
</script>
<template>
  <section class="proofread-panel" aria-label="逐句校核" @copy.stop @keydown.space.stop>
    <p>校核只保存在此瀏覽器；雙擊校正文或按編輯，Enter 儲存、Esc 取消、Shift+Enter 換行。離焦保留草稿，標待核及匯出只使用已存文字。rawText 原始辨識唯讀。</p>
    <details class="proofread-sync-help"><summary>本機校訂如何上線？</summary><p>本機修改不會自動上線。尚未回寫 GitHub，請匯出 JSON 交由 agent 開 PR。</p><ol><li>下載修正 JSON（或離線佇列）。</li><li>交給 agent 存入 reviews/reader-proofread/，核對來源與 rawText。</li><li>開 PR → CI 綠 → 審查後 merge 上線。</li></ol><p>本機佇列在恢復連線後僅重試本機儲存，沒有雲端同步後端。匯出不代表已發布。</p></details>
    <div class="proofread-toolbar">
    <p role="status" aria-live="polite">本講 已校 {{ checked }}／待核 {{ pending }}／總句數 {{ sentences.length }}</p>
    <label class="proofread-filter"><input ref="filterInput" data-testid="proofread-filter" v-model="onlyAwaiting" type="checkbox">只顯示待核句</label>
    <p v-if="onlyAwaiting && linkedId">深連結目標保留顯示，可取消定位後只看待核。<button @click="linkedId=''">取消定位</button></p>
    <div class="proofread-actions">
      <button :disabled="!canExport" @click="download">下載修正 JSON</button><button :disabled="!canExport" @click="copy">複製修正 JSON</button><button :disabled="!canExport" data-testid="proofread-json" @click="showJson">顯示 JSON</button>
    </div>
    <p class="proofread-save-status" aria-live="polite">{{ canExport || dirty ? syncLabel(overviewState) : '○ 尚未校核（沒有本機修正）' }} · 交付佇列 {{ scopedQueue.length }} 句</p>
    <button v-if="overviewState==='failed'" data-action="retry" @click="retry">重試</button>
    <p>尚未回寫 GitHub，請匯出 JSON 交由 agent 開 PR</p>

    <p v-if="message" aria-live="polite">{{ message }}</p>
    </div>
    <details class="proofread-transfer"><summary>匯入與佇列</summary>
    <label class="proofread-import">匯入修正 JSON <input type="file" accept="application/json,.json" aria-label="匯入修正 JSON" @change="importFile"></label>
    <button v-if="queue.length" @click="exportQueue">匯出本機佇列</button>
    <button v-if="queueReadFailed" @click="exportRawQueue">匯出佇列原件備份</button>
    </details>
    <div v-if="incoming.length" data-testid="import-preview" role="region" aria-label="匯入預覽"><p>將覆蓋 {{ importSummary.total }} 句（其中已存 {{ importSummary.overwrites }} 句，衝突 {{ importSummary.conflicts }} 句）。覆蓋前保留舊版本，可在每句下方查看及切換。</p><button data-action="confirm-import" @click="applyImport">確認匯入</button><button data-action="cancel-import" @click="incoming=[]">取消</button></div>
    <textarea v-if="exportJson" ref="exportField" data-testid="proofread-export" aria-label="修正 JSON（唯讀）" :value="exportJson" readonly rows="8" />
    <p v-if="!visible.length">目前沒有待核句。</p>
    <article v-for="s in visible" :key="s.id" :id="s.id" class="proofread-row" :class="{'proofread-linked':s.id===linkedId,active:s.id===activeId}">
      <p>{{ s.id }} · {{ awaiting(s)?'待核':corrections[s.id]?'已校（本機）':'未校' }} · <button class="proofread-time" :aria-label="`播放 ${s.id} 時間碼`" :disabled="!playable(s)" @click.stop="emit('play',s)">{{ s.start_time }}–{{ s.end_time }} 秒</button></p>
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
        <button data-action="play" @mousedown.prevent :disabled="!playable(s)" @click="emit('play',s)">▶ 播放該句</button>
      </div>
      <details v-if="alternates[s.id]" data-testid="alternate-version"><summary>查看另一版本</summary><p>{{ alternates[s.id].correctedText }}</p><button data-action="switch-version" @click="switchVersion(s)">使用另一版本（保留目前版本）</button></details>
      <p v-if="inlineEdit?.id===s.id && inlineEdit.text!==savedText(s)">有未儲存改字</p>
    </article>
  </section>
</template>
<style scoped>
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
