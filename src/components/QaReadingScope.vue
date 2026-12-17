<script setup lang="ts">
import {computed} from 'vue';
import QaNavigation from './QaNavigation.vue';
const props=defineProps<{marks:any[];time:number}>();
defineEmits<{seek:[time:number]}>();
const enabled=computed(()=>props.marks.some(m=>m.kind!=='unknown'));
</script>
<template>
 <div class="qa-reading-scope" :data-qa-enabled="enabled">
  <QaNavigation v-if="enabled" :marks="marks" :time="time" @seek="$emit('seek',$event)" />
  <slot />
 </div>
</template>
<style scoped>
.qa-reading-scope[data-qa-enabled="true"] :deep(.paragraph-block){content-visibility:auto;contain-intrinsic-size:auto 240px}
.qa-reading-scope:has(> .qa-navigation[data-qa-filter="QA"]) :deep(.paragraph-block:not([data-qa-kind="QA"])),
.qa-reading-scope:has(> .qa-navigation[data-qa-filter="MAIN"]) :deep(.paragraph-block:not([data-qa-kind="MAIN"])),
.qa-reading-scope:has(> .qa-navigation[data-qa-filter="unknown"]) :deep(.paragraph-block:not([data-qa-kind="unknown"])){display:none!important}
</style>
