<script setup lang="ts">
import {computed,ref} from 'vue';
import {useBookmarks} from '../composables/useBookmarks';
import {createBookmark,type BookmarkSentence} from '../utils/bookmarks';
const props=defineProps<{sentence:BookmarkSentence;courseId:string;sessionId:string;courseTitle:string;sessionTitle?:string;textStatus:string}>();
const bookmarks=useBookmarks(),saved=computed(()=>bookmarks.items.value.some(b=>b.courseId===props.courseId&&b.sessionId===props.sessionId&&b.sentenceId===props.sentence.id)),error=ref('');
function save(){try{bookmarks.add(createBookmark({...props,textStatus:props.textStatus}));error.value=bookmarks.error.value;}catch{error.value='此句無法儲存書籤。';}}
</script>
<template><button type="button" class="bookmark-save" :aria-label="`儲存 ${sentence.id} 書籤`" :title="saved?'已存書籤':'存書籤'" :aria-pressed="saved" @click.stop="save" @touchstart.stop @touchend.stop><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z" :fill="saved?'currentColor':'none'" stroke="currentColor" stroke-width="2"/></svg></button><span v-if="error" role="status">{{error}}</span></template>
<style scoped>.bookmark-save{margin-inline:0.3rem;padding:0.2rem 0.4rem;border:1px solid var(--border-color);border-radius:4px;background:var(--bg-card);color:var(--text-main);cursor:pointer;font-size:0.75rem;min-height:32px}</style>
