<script setup lang="ts">
import {computed, nextTick, ref, watch} from 'vue';
import {isAwaiting, loadCorrection, proofreadKey, type ProofreadAction, type ProofreadCorrection, type ProofreadSentence} from '../utils/proofread';
const props = defineProps<{course:string;session:string;sentences:ProofreadSentence[]}>();
const emit = defineEmits<{play:[sentence:ProofreadSentence]}>();
const onlyAwaiting = ref(false);
const corrections = ref<Record<string,ProofreadCorrection>>({});
const exportField = ref<HTMLTextAreaElement>();
const editor = ref<HTMLTextAreaElement>();
const filterInput = ref<HTMLInputElement>();
const canExport = computed(()=>Object.keys(corrections.value).length>0);
const message = ref('');
const exportJson = ref('');
const inlineEdit = ref<{id:string;text:string;invalid:boolean;composing:boolean;ended:number}|null>(null);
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
    decide(s,edit.text===s.text?'accept':'edit',edit.text);
  }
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
  inlineEdit.value=null;corrections.value={};exportJson.value='';message.value='';
  for(const s of props.sentences){
    let saved:ProofreadCorrection|null=null;
    try { saved=loadCorrection(localStorage,props.course,props.session,s); } catch { message.value='本機儲存不可用，請匯出保存。'; }
    if(saved)corrections.value[s.id]=saved;

  }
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
  try{localStorage.setItem(proofreadKey(props.course,props.session,s.id),JSON.stringify(correction));message.value='已存於此瀏覽器。';}
  catch{message.value='本機儲存失敗，請立即匯出保存，重開將不保留。';}
  if(!visible.value.includes(s)){
    if(inlineEdit.value)editor.value?.focus();
    else restoreFocus(s);
  }
  return true;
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
    <div class="proofread-toolbar">
    <p role="status" aria-live="polite">本講 已校 {{ checked }}／待核 {{ pending }}／總句數 {{ sentences.length }}</p>
    <label class="proofread-filter"><input ref="filterInput" data-testid="proofread-filter" v-model="onlyAwaiting" type="checkbox">只顯示待核句</label>
    <p v-if="onlyAwaiting && linkedId">深連結目標保留顯示，可取消定位後只看待核。<button @click="linkedId=''">取消定位</button></p>
    <div class="proofread-actions">
      <button :disabled="!canExport" @click="download">下載修正 JSON</button><button :disabled="!canExport" @click="copy">複製修正 JSON</button><button :disabled="!canExport" data-testid="proofread-json" @click="showJson">顯示 JSON</button>
    </div>
    <p v-if="message" aria-live="polite">{{ message }}</p>
    </div>
    <textarea v-if="exportJson" ref="exportField" data-testid="proofread-export" aria-label="修正 JSON（唯讀）" :value="exportJson" readonly rows="8" />
    <p v-if="!visible.length">目前沒有待核句。</p>
    <article v-for="s in visible" :key="s.id" :id="s.id" class="proofread-row" :class="{'proofread-linked':s.id===linkedId}">
      <p>{{ s.id }} · {{ awaiting(s)?'待核':corrections[s.id]?'已校（本機）':'未校' }} · {{ s.start_time }}–{{ s.end_time }} 秒</p>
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
            @dblclick="beginInline(s)">{{ savedText(s) }}</p>
        </div>
      </div>
      <div class="proofread-actions">
        <template v-if="inlineEdit?.id!==s.id">
          <button data-action="accept" @click="decide(s,'accept')">✓ 接受</button>
          <button data-action="edit" @click="beginInline(s)">編輯</button>
        </template>
        <button data-action="awaiting" @mousedown.prevent @click="decide(s,'awaiting')">? 標待核</button>
        <button data-action="play" @mousedown.prevent :disabled="!playable(s)" @click="emit('play',s)">▶ 播放該句</button>
      </div>
      <p v-if="inlineEdit?.id===s.id && inlineEdit.text!==savedText(s)">有未儲存改字</p>
    </article>
  </section>
</template>
<style scoped>
.proofread-toolbar{position:sticky;top:var(--reader-header-height,var(--header-height,0px));z-index:41;background:var(--card-bg,#fff);display:flex;align-items:center;flex-wrap:wrap;gap:.25rem .75rem;border-bottom:1px solid var(--border-color,#999)}
.proofread-toolbar p{margin:0;font-size:.9rem}
.proofread-toolbar .proofread-actions{gap:.25rem}
.proofread-panel .proofread-toolbar button{padding:.25rem;font-size:.85rem}
.proofread-panel button,.proofread-corrected{touch-action:manipulation}
.proofread-corrected{user-select:none;-webkit-user-select:none}
.proofread-row :is(button,textarea,.proofread-corrected){scroll-margin-top:calc(var(--reader-header-height,60px) + 12rem)}
[aria-invalid=true]{outline:2px solid #c44}

.proofread-panel{margin-block:1rem;overflow-wrap:anywhere}.proofread-row{border:1px solid var(--border-color,#999);border-radius:8px;margin-block:1rem;padding:1rem;scroll-margin-top:100px}.proofread-linked{outline:3px solid var(--accent-color,#b86920)}.proofread-compare{display:grid;grid-template-columns:1fr 1fr;gap:1rem}.proofread-raw,.proofread-corrected{white-space:pre-wrap}.proofread-corrected{cursor:text}.proofread-panel textarea{box-sizing:border-box;width:100%;min-height:88px;font:inherit;color:inherit;background:var(--bg-main,#fff);border:1px solid #888;padding:.5rem}.proofread-different{border-inline-start:3px solid var(--accent-color,#b86920);padding-inline-start:.6rem}.proofread-actions{display:flex;flex-wrap:wrap;gap:.5rem}.proofread-panel button,.proofread-filter{min-height:44px;min-width:44px;padding:.5rem;cursor:pointer}.proofread-filter{display:flex;align-items:center;gap:.5rem}.proofread-filter input{width:24px;height:24px}@media(max-width:600px){.proofread-compare{grid-template-columns:1fr}.proofread-row{padding:.7rem}}
</style>
