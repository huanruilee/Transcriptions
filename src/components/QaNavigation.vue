<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import {nextQa,qaBlocks} from '../utils/qaMarks.js';
import {quoteTimestampUrl} from '../utils/citation';
const props=defineProps<{marks:any[];time:number}>();
const emit=defineEmits<{seek:[time:number]}>();
const filter=ref('all');watch(()=>props.marks,()=>{filter.value='all';});
const blocks=computed(()=>qaBlocks(props.marks));
function guardIme(event:KeyboardEvent){if(event.isComposing||event.keyCode===229)event.preventDefault();}
function jump(event:MouseEvent){if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();if((event as any).isComposing)return;const mark=nextQa(props.marks,props.time);if(!mark)return;
 filter.value='all';const url=targetUrl(mark.start);window.history.replaceState({},'',url);emit('seek',mark.start);
 requestAnimationFrame(()=>document.getElementById(mark.paragraphId)?.scrollIntoView({block:'center'}));
}
function targetUrl(time:number){
 const current=new URL(window.location.href);for(const key of ['segId','sentence','segment','bookmarkId'])current.searchParams.delete(key);
 return quoteTimestampUrl(current.href,time);
}
const nextUrl=computed(()=>targetUrl(nextQa(props.marks,props.time)?.start||0));
</script>
<template>
 <section class="qa-navigation" :data-qa-filter="filter" aria-label="問答段落導航">
  <p>AI 整理待閱校 · 依既有科判標記。QA 問答範圍含回應；MAIN 正文表示講述範圍，未標記不代表沒有問答。</p>
  <label>段落類型 <select :value="filter" aria-label="段落類型" @change="filter=($event.target as HTMLSelectElement).value"><option value="all">全部段落</option><option value="QA">QA 問答</option><option value="MAIN">MAIN 正文</option><option value="unknown">未標記</option></select></label>
  <a v-if="blocks.length" :href="nextUrl" @click="jump" @keydown.enter="guardIme">下一問答段</a>
  <span v-else>本講沒有可導航的問答標記</span>
 </section>
</template>
<style scoped>
.qa-navigation{margin-block:1rem;padding:1rem;border:1px solid var(--border-color,#ddd);border-radius:8px;font-size:.9rem}.qa-navigation p{margin:0 0 .6rem}.qa-navigation select,.qa-navigation a{display:inline-block;min-height:44px;padding:.6rem;margin-inline-end:.6rem;box-sizing:border-box}.qa-navigation a{color:var(--accent-color,#775332)}
</style>
