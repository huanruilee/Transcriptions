<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import {useBookmarks} from '../composables/useBookmarks';
import {bookmarkDrift,bookmarkUrl,downloadBookmarkFile,markdownBookmarks,type Bookmark,type BookmarkSentence} from '../utils/bookmarks';
const props=defineProps<{courseId:string;sessionId:string;sentences:BookmarkSentence[];loading?:boolean}>();
const emit=defineEmits<{seek:[time:number]}>();
const bookmarks=useBookmarks(),open=ref(false),message=ref(''),selected=ref<string[]>([]);
const chosen=computed(()=>bookmarks.items.value.filter(b=>selected.value.includes(b.id)));
function drift(b:Bookmark){return b.courseId===props.courseId&&b.sessionId===props.sessionId?bookmarkDrift(b,props.sentences):'';}
function jump(b:Bookmark){
 if(b.courseId===props.courseId&&b.sessionId===props.sessionId){message.value=drift(b);history.replaceState(null,'',bookmarkUrl(b,window.location.href));emit('seek',b.tStart);}
 else {const url=new URL(bookmarkUrl(b,window.location.href));url.searchParams.set('bookmarkId',b.id);window.location.assign(url.toString());}
}
watch(()=>[props.courseId,props.sessionId,props.sentences,props.loading],()=>{
 const target=new URL(window.location.href),id=target.searchParams.get('bookmarkId');
 if(!id||props.loading)return;
 if(target.searchParams.get('course')!==props.courseId||target.hash!=='#session-'+props.sessionId)return;
 const b=bookmarks.items.value.find(b=>b.id===id&&b.courseId===props.courseId&&b.sessionId===props.sessionId);
 if(!b||!props.sentences.length){
  const url=new URL(window.location.href);url.searchParams.delete('bookmarkId');history.replaceState(null,'',url.toString());
  open.value=true;message.value='找不到對應書籤，改依連結時間開啟。';return;
 }
 open.value=true;message.value=drift(b);
 history.replaceState(null,'',bookmarkUrl(b,window.location.href));emit('seek',b.tStart);
},{immediate:true});
function backup(){downloadBookmarkFile('reader-bookmarks.json',bookmarks.exportJSON(),'application/json;charset=utf-8');}
function markdown(items:Bookmark[]){downloadBookmarkFile('reader-bookmarks-'+new Date().toISOString().slice(0,10)+'.md',markdownBookmarks(items,window.location.href),'text/markdown;charset=utf-8');}
async function restore(event:Event){const input=event.target as HTMLInputElement;try{const file=input.files?.[0];if(!file)return;bookmarks.importJSON(await file.text());message.value=bookmarks.error.value||'書籤已還原。';}catch{message.value='書籤檔案格式無效，未匯入。';}finally{input.value='';}}
</script>
<template>
 <section class="bookmark-panel" aria-label="個人書籤">
  <button type="button" :aria-expanded="open" @click="open=!open">個人書籤（{{bookmarks.items.value.length}}）</button>
  <p v-if="bookmarks.error.value" role="alert">{{bookmarks.error.value}}</p>
  <div v-if="open">
   <p>書籤只存在此瀏覽器。Safari 可能清除本機儲存資料，建議定期匯出 JSON 備份。</p>
   <div class="bookmark-actions"><button type="button" @click="backup">匯出 JSON 備份</button><label>匯入 JSON 備份<input type="file" accept=".json,application/json" @change="restore"></label><button type="button" :disabled="!bookmarks.items.value.length" @click="markdown(bookmarks.items.value)">匯出全部書籤至 Obsidian</button><button type="button" :disabled="!chosen.length" @click="markdown(chosen)">匯出選定書籤至 Obsidian</button></div>
   <p role="status">{{message}}</p>
   <p v-if="!bookmarks.items.value.length">尚無書籤，請用句旁「存書籤」。</p>
   <ol><li v-for="b in bookmarks.items.value" :key="b.id">
    <label><input v-model="selected" type="checkbox" :value="b.id" :aria-label="`選取書籤 ${b.sentenceId}`">{{b.courseTitle||b.courseId}}／{{b.sessionId}} {{b.sessionTitle}}</label>
    <p>{{b.quoteSnapshot}}</p><p v-if="b.note">{{b.note}}</p><p v-if="drift(b)" class="bookmark-drift">{{drift(b)}}</p>
    <button type="button" @click="jump(b)">跳至 {{Math.floor(b.tStart)}} 秒並播放</button><button type="button" :aria-label="`刪除書籤 ${b.sentenceId}`" @click="bookmarks.remove(b.id)">刪除</button>
   </li></ol>
  </div>
 </section>
</template>
<style scoped>
.bookmark-panel{margin:0.6rem 0;padding:0.6rem;border:1px solid var(--border-color);border-radius:8px;color:var(--text-main);overflow-wrap:anywhere}.bookmark-actions{display:flex;flex-wrap:wrap;gap:0.5rem}.bookmark-panel button,.bookmark-panel label{min-height:36px}.bookmark-panel button{padding:0.3rem 0.5rem;background:var(--bg-card);color:var(--text-main);border:1px solid var(--border-color);border-radius:4px;cursor:pointer}.bookmark-panel input[type=file]{display:block;max-width:260px}.bookmark-panel li{margin-block:0.8rem}.bookmark-drift{color:var(--text-main);font-weight:bold}
</style>
