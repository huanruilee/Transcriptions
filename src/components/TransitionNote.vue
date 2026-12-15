<template><template v-for="(part,i) in parts" :key="i"><span v-if="part.note" class="transition-note" :data-note="part.note">{{ part.text }}</span><template v-else>{{ part.text }}</template></template></template>
<script setup lang="ts">
import { computed } from 'vue';
import { showTransitionNotes, type Candidate } from '../utils/adjudication';
const props=defineProps<{text:string; candidates:Candidate[]; tier:string; hidden:boolean}>();
const parts=computed(()=>{
  if (!showTransitionNotes(props.tier,props.hidden)) return [{text:props.text,note:''}];
  const rules=props.candidates.filter(c=>c.confidence==='unambiguous');
  const result:{text:string;note:string}[]=[];
  let offset=0;
  while(offset<props.text.length){
    const hits=rules.map(c=>({c,index:props.text.indexOf(c.wrong,offset)})).filter(h=>h.index>=0).sort((a,b)=>a.index-b.index || b.c.wrong.length-a.c.wrong.length);
    const hit=hits[0];
    if(!hit){result.push({text:props.text.slice(offset),note:''});break;}
    if(hit.index>offset) result.push({text:props.text.slice(offset,hit.index),note:''});
    result.push({text:hit.c.wrong,note:`[疑:${hit.c.correct}]`});
    offset=hit.index+hit.c.wrong.length;
  }
  return result;
});
</script>
<style scoped>
.transition-note::after {content:attr(data-note);user-select:none;-webkit-user-select:none;font-size:.75em;color:var(--text-secondary,#766044);margin-inline:.15em;}
</style>
