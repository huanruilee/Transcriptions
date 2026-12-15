<template>
  <section class="adjudication-panel" aria-label="批次裁決面板">
    <h2>批次裁決</h2>
    <p>依詞庫提出候選，不代換正文。裁決可匯出事件或送交本機後端；重新整理會清除本次裁決，請先匯出。</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="!visibleCandidates.length">目前範圍沒有符合詞庫守衛的候選。</p>
    <label>講次 <select v-model="sessionFilter" aria-label="講次"><option value="">全課</option><option v-for="id in sessions" :key="id" :value="id">第 {{ id }} 講</option></select></label>
    <label>裁決者 <input v-model="decidedBy" :disabled="submitting" placeholder="請填姓名" /></label>
    <label>裁決依據 <select v-model="basis" :disabled="submitting"><option value="lexicon">詞庫</option><option value="text">文字上下文</option><option value="listened">已聽原音</option></select></label>
    <div v-for="group in groups" :key="group.key" class="adjudication-group">
      <h3>{{ group.wrong }} → {{ group.correct }}（{{ group.rows.reduce((n,c)=>n+c.offsets.length,0) }} 次／{{ group.rows.length }} 句）</h3>
      <button type="button" @click="selectGroup(group.rows,true)">全選此組</button>
      <button type="button" @click="selectGroup(group.rows,false)">取消此組</button>
      <button type="button" :disabled="submitting" @click="decide(group.rows,'change',true)">此組全改</button>
      <article v-for="c in group.rows" :key="candidateKey(c)" class="adjudication-row" :data-candidate="candidateKey(c)">
        <label><input type="checkbox" :checked="selected[candidateKey(c)]" @change="selected[candidateKey(c)]=($event.target as HTMLInputElement).checked" />第 {{ c.sessionId }} 講 · {{ formatCitationTime(c.start) }} · {{ c.sentenceId }} · {{ c.confidence==='unambiguous'?'高信心詞條':'須核對上下文' }}</label>
        <p class="context">{{ c.context.before }}</p><p>{{ c.text }}</p><p class="context">{{ c.context.after }}</p>
        <details><summary>詞條來源</summary><p>{{ c.source }}</p></details>
        <button type="button" @click="$emit('audition',c)">試聽 3 秒</button>
        <button type="button" :disabled="submitting" @click="decide([c],'change',true)">改</button>
        <button type="button" :disabled="submitting" @click="decide([c],'keep',true)">不改</button>
        <button type="button" :disabled="submitting" @click="decide([c],'pending-listen',true)">待聽</button>
        <span role="status">{{ labels[verdicts[candidateKey(c)]?.decision] || '未裁決' }}</span>
      </article>
    </div>
    <p role="status" aria-live="polite">{{ auditionStatus }}</p>
    <button type="button" @click="$emit('stop-audition')">停止試聽</button>
    <div class="adjudication-actions">
      <button type="button" :disabled="submitting" @click="decide(visibleCandidates,'change')">勾選項全改</button>
      <button type="button" :disabled="submitting" @click="decide(visibleCandidates,'keep')">勾選項不改</button>
      <button type="button" :disabled="submitting" @click="decide(visibleCandidates,'pending-listen')">勾選項待聽</button>
      <button type="button" @click="exportEvents">產生事件 JSON</button>
    </div>
    <template v-if="json">
      <button type="button" :disabled="submitting" @click="submit">送交本機事件後端</button>
      <label>事件快照（回寫狀態見結果）<textarea readonly :value="json" rows="10" /></label>
      <button type="button" @click="download">下載 JSON</button><button type="button" @click="copy">複製 JSON</button>
      <a v-if="githubLink" :href="githubLink" target="_blank" rel="noopener">GitHub issue 預填（仍須自行送出）</a>
      <p v-else>事件較多，請下載 JSON 後附於 GitHub issue；此面板不提交 issue。</p>
    </template>
    <p role="status" class="submission-status">{{ message }}</p>
  </section>
</template>
<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import {candidateKey,createCorrectionEvents,issueLink,type Candidate,type Verdict,type Decision,type Basis} from '../utils/adjudication';
import {submitAdjudicationEvents,submissionMessage} from '../utils/adjudicationSubmit';
import {formatCitationTime} from '../utils/citation';
const props=defineProps<{candidates:Candidate[];auditionStatus:string;error?:string;initialSession?:string}>();
defineEmits<{audition:[Candidate];'stop-audition':[]}>();
const sessionFilter=ref(props.initialSession || '');
watch(()=>props.initialSession,id=>{if(sessionFilter.value)sessionFilter.value=id || '';});
const sessions=computed(()=>[...new Set(props.candidates.map(c=>c.sessionId))].sort());
const visibleCandidates=computed(()=>props.candidates.filter(c=>!sessionFilter.value||c.sessionId===sessionFilter.value));
const selected=ref<Record<string,boolean>>({});
const verdicts=ref<Record<string,Verdict>>({});
const decidedBy=ref('');const basis=ref<Basis>('lexicon');const json=ref('');const githubLink=ref<string|null>(null);const message=ref('');
const submitting=ref(false);
const labels:Record<string,string>={change:'改',keep:'不改','pending-listen':'待聽'};
watch(()=>props.candidates,rows=>{selected.value=Object.fromEntries(rows.map(c=>[candidateKey(c),c.confidence==='unambiguous']));verdicts.value={};json.value='';githubLink.value=null;},{immediate:true});
const groups=computed(()=>{
 const map=new Map<string,{key:string;wrong:string;correct:string;rows:Candidate[]}>();
 for(const c of visibleCandidates.value){const key=JSON.stringify([c.wrong,c.correct]);if(!map.has(key))map.set(key,{key,wrong:c.wrong,correct:c.correct,rows:[]});map.get(key)!.rows.push(c);}
 return [...map.values()];
});
function selectGroup(rows:Candidate[],value:boolean){for(const c of rows)selected.value[candidateKey(c)]=value;}
function decide(rows:Candidate[],decision:Decision,all=false){
 if(submitting.value)return;
 for(const c of rows)if(all||selected.value[candidateKey(c)])verdicts.value[candidateKey(c)]={candidate:c,decision,basis:basis.value};
 json.value='';githubLink.value=null;
}
function exportEvents(){
 if(submitting.value)return;
 try{const values=Object.values(verdicts.value);if(!values.length)throw new Error('請先裁決至少一筆');const events=json.value?JSON.parse(json.value):createCorrectionEvents(values,decidedBy.value);json.value=JSON.stringify(events,null,2);githubLink.value=issueLink(events);message.value=`已產生 ${events.length} 筆事件；尚未回寫正文。`;}
 catch(e){message.value=(e as Error).message;}
}
async function submit(){
 if(submitting.value||!json.value)return;
 submitting.value=true;message.value='送交中…';
 try{message.value=submissionMessage(await submitAdjudicationEvents(JSON.parse(json.value)));}
 catch(e){message.value=(e as Error).message;}
 finally{submitting.value=false;}
}
watch(decidedBy,()=>{json.value='';githubLink.value=null;});
function download(){const url=URL.createObjectURL(new Blob([json.value],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='correction-events.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function copy(){try{await navigator.clipboard.writeText(json.value);message.value='已複製事件 JSON；尚未回寫正文。';}catch{message.value='複製失敗，請使用下載 JSON。';}}
</script>
<style scoped>
.submission-status{white-space:pre-line}
.adjudication-panel{margin:1rem 0;padding:1rem;border:1px solid var(--border-color,#b5a58b);border-radius:8px;overflow-wrap:anywhere;}
h2{font-size:1.3rem}h3{font-size:1.1rem}.adjudication-row{padding:.8rem 0;border-bottom:1px solid #bbb}.context{opacity:.7;font-size:.85em}button,input,select{margin:.3rem;min-height:36px;max-width:100%}button,a{cursor:pointer}textarea{display:block;width:100%;box-sizing:border-box}label{display:block}.adjudication-actions{display:flex;flex-wrap:wrap;gap:.3rem}p{margin:.4rem 0}
</style>
