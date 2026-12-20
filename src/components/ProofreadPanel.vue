<script setup lang="ts">
import {computed, nextTick, ref, watch} from 'vue';
import {isAwaiting, loadCorrection, proofreadKey, type ProofreadAction, type ProofreadCorrection, type ProofreadSentence} from '../utils/proofread';
const props = defineProps<{course:string;session:string;sentences:ProofreadSentence[]}>();
const emit = defineEmits<{play:[sentence:ProofreadSentence]}>();
const onlyAwaiting = ref(false);
const corrections = ref<Record<string,ProofreadCorrection>>({});
const drafts = ref<Record<string,string>>({});
const message = ref('');
const exportJson = ref('');
const inlineEdit = ref<{id:string;text:string;original:string}|null>(null);
function focusInline(element:unknown){
  if(element instanceof HTMLTextAreaElement)element.focus();
}
function beginInline(s:ProofreadSentence){
  const text=corrections.value[s.id]?.correctedText ?? s.text;
  inlineEdit.value={id:s.id,text,original:text};
}
function finishInline(s:ProofreadSentence,confirm=false){
  const edit=inlineEdit.value;
  if(!edit || edit.id!==s.id)return;
  if(!confirm && edit.text===edit.original){inlineEdit.value=null;return;}
  if(decide(s,edit.text===s.text?'accept':'edit',edit.text))inlineEdit.value=null;
}
function inlineKeydown(event:KeyboardEvent,s:ProofreadSentence){
  // Enter/Escape must remain available to Chinese IME composition.
  if(event.isComposing || event.keyCode===229)return;
  if(event.key==='Escape'){event.preventDefault();inlineEdit.value=null;}
  else if(event.key==='Enter' && !event.shiftKey){event.preventDefault();finishInline(s,true);}
}
const linkedId = ref(new URLSearchParams(location.search).get('segId') || new URLSearchParams(location.search).get('sentence') || new URLSearchParams(location.search).get('segment') || '');
watch(()=>[props.course,props.session,props.sentences],()=>{
  inlineEdit.value=null;corrections.value={};drafts.value={};exportJson.value='';message.value='';
  for(const s of props.sentences){
    let saved:ProofreadCorrection|null=null;
    try { saved=loadCorrection(localStorage,props.course,props.session,s); } catch { message.value='本機儲存不可用，請匯出保存。'; }
    if(saved)corrections.value[s.id]=saved;
    drafts.value[s.id]=saved?.correctedText ?? s.text;
  }
  nextTick(()=>{if(linkedId.value)document.getElementById(linkedId.value)?.scrollIntoView?.({block:'center'});});
},{immediate:true});
const awaiting = (s:ProofreadSentence)=>corrections.value[s.id] ? corrections.value[s.id].action==='awaiting' : isAwaiting(s);
const visible = computed(()=>props.sentences.filter(s=>!onlyAwaiting.value || awaiting(s) || s.id===linkedId.value));
const checked = computed(()=>Object.values(corrections.value).filter(c=>c.action!=='awaiting').length);
const pending = computed(()=>props.sentences.filter(awaiting).length);
function decide(s:ProofreadSentence,action:ProofreadAction,text=drafts.value[s.id]){
  if(!text?.trim()){message.value='校正文不可空白。';return false;}
  drafts.value[s.id]=text;
  const correction:ProofreadCorrection={course:props.course,session:props.session,segId:s.id,originalText:s.text,correctedText:text,action,time:new Date().toISOString()};
  corrections.value[s.id]=correction;
  exportJson.value='';
  try{localStorage.setItem(proofreadKey(props.course,props.session,s.id),JSON.stringify(correction));message.value='已存於此瀏覽器。';}
  catch{message.value='本機儲存失敗，請立即匯出保存，重開將不保留。';}
  return true;
}
function json(){
  exportJson.value=JSON.stringify({version:1,exportedAt:new Date().toISOString(),corrections:props.sentences.flatMap(s=>corrections.value[s.id]?[corrections.value[s.id]]:[])},null,2);
  return exportJson.value;
}
function download(){
  const url=URL.createObjectURL(new Blob([json()],{type:'application/json;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download=`proofread-${props.course}-${props.session}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function copy(){
  const text=json();
  try{await navigator.clipboard.writeText(text);message.value='已複製修正 JSON。';}
  catch{message.value='剪貼簿不可用，請從下方 JSON 欄位手動複製。';}
}
const playable=(s:ProofreadSentence)=>!s.playbackBlockedReason && Number.isFinite(s.start_time)&&Number.isFinite(s.end_time)&&s.start_time>=0&&s.end_time>s.start_time;
</script>
<template>
  <section class="proofread-panel" aria-label="逐句校核" @copy.stop>
    <p>校核只保存在此瀏覽器；雙擊校正文可直接編輯，Enter 確認、離焦儲存改字、Esc 取消（Shift+Enter 換行）。也可使用下方面板儲存後再匯出交給 agent 回寫。面板未按儲存的輸入不會匯出。rawText 原始辨識唯讀。</p>
    <p role="status" aria-live="polite">本講 已校 {{ checked }}／待核 {{ pending }}／總句數 {{ sentences.length }}（其餘為未校未標記）</p>
    <label class="proofread-filter"><input data-testid="proofread-filter" v-model="onlyAwaiting" type="checkbox">只顯示待核句</label>
    <p v-if="onlyAwaiting && linkedId">深連結目標保留顯示，可取消定位後只看待核。<button @click="linkedId=''">取消定位</button></p>
    <div class="proofread-actions">
      <button @click="download">下載修正 JSON</button><button @click="copy">複製修正 JSON</button><button data-testid="proofread-json" @click="json">顯示 JSON</button>
    </div>
    <p aria-live="polite">{{ message }}</p>
    <textarea v-if="exportJson" data-testid="proofread-export" aria-label="修正 JSON（唯讀）" :value="exportJson" readonly rows="8" />
    <p v-if="!visible.length">目前沒有待核句。</p>
    <article v-for="s in visible" :key="s.id" :id="s.id" class="proofread-row" :class="{'proofread-linked':s.id===linkedId}">
      <p>{{ s.id }} · {{ awaiting(s)?'待核':corrections[s.id]?'已校（本機）':'未校' }} · {{ s.start_time }}–{{ s.end_time }} 秒</p>
      <div class="proofread-compare">
        <div><strong>rawText 原始辨識</strong><p class="proofread-raw">{{ s.rawText ?? '此句未提供 rawText' }}</p></div>
        <div :class="{'proofread-different':s.rawText!==drafts[s.id]}">
          <textarea v-if="inlineEdit?.id===s.id" :ref="focusInline" data-testid="proofread-inline" :aria-label="`編輯校正文 ${s.id}`" v-model="inlineEdit.text" rows="3" @keydown.stop="inlineKeydown($event,s)" @blur="finishInline(s)" />
          <p v-else class="proofread-corrected" @dblclick="beginInline(s)">{{ corrections[s.id]?.correctedText ?? s.text }}</p>
          <label :for="`proofread-edit-${s.id}`">校正文（{{ s.rawText===drafts[s.id]?'與原始相同':'與原始不同' }}）</label><textarea :id="`proofread-edit-${s.id}`" v-model="drafts[s.id]" rows="3" /></div>
      </div>
      <div class="proofread-actions">
        <button data-action="accept" @click="decide(s,'accept')">✓ 接受</button>
        <button data-action="edit" @click="decide(s,'edit')">儲存改字</button>
        <button data-action="awaiting" @click="decide(s,'awaiting')">? 標待核</button>
        <button data-action="play" :disabled="!playable(s)" @click="emit('play',s)">▶ 播放該句</button>
      </div>
      <p v-if="drafts[s.id] !== (corrections[s.id]?.correctedText ?? s.text)">有未儲存改字</p>
    </article>
  </section>
</template>
<style scoped>
.proofread-panel{margin-block:1rem;overflow-wrap:anywhere}.proofread-row{border:1px solid var(--border-color,#999);border-radius:8px;margin-block:1rem;padding:1rem;scroll-margin-top:100px}.proofread-linked{outline:3px solid var(--accent-color,#b86920)}.proofread-compare{display:grid;grid-template-columns:1fr 1fr;gap:1rem}.proofread-raw,.proofread-corrected{white-space:pre-wrap}.proofread-corrected{cursor:text}.proofread-panel textarea{box-sizing:border-box;width:100%;min-height:88px;font:inherit;color:inherit;background:var(--bg-main,#fff);border:1px solid #888;padding:.5rem}.proofread-different{border-inline-start:3px solid var(--accent-color,#b86920);padding-inline-start:.6rem}.proofread-actions{display:flex;flex-wrap:wrap;gap:.5rem}.proofread-panel button,.proofread-filter{min-height:44px;min-width:44px;padding:.5rem;cursor:pointer}.proofread-filter{display:flex;align-items:center;gap:.5rem}.proofread-filter input{width:24px;height:24px}@media(max-width:600px){.proofread-compare{grid-template-columns:1fr}.proofread-row{padding:.7rem}}
</style>
