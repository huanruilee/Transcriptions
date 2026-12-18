<script setup lang="ts">
defineProps<{mark?:{kind:string;reviewStatus:string}}>();
</script>
<template><span v-if="mark" class="qa-paragraph-label">{{ mark.kind === 'QA' ? 'QA 問答範圍' : mark.kind === 'MAIN' ? 'MAIN 正文' : '未標記' }}<span v-if="mark.kind !== 'unknown'"> · AI 整理待閱校</span></span></template>
<style scoped>
.qa-paragraph-label{display:block;width:fit-content;border:1px solid currentColor;border-radius:4px;padding:.15rem .45rem;margin-block:.5rem;font-size:.78rem;line-height:1.6;color:var(--text-secondary,#665b50)}
</style>
