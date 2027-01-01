<template>
  <div class="cross-search-backdrop" @click.self="$emit('close')">
    <section
      class="cross-search-panel"
      :data-hidden-index="hiddenIndexActive ? 'on' : 'off'"
      role="dialog"
      aria-modal="true"
      aria-label="跨講搜尋"
      :data-cache-bytes="diagnostics?.cacheBytes"
      :data-cache-size="diagnostics?.cacheSize"
      :data-batches-done="batchesDone"
      :data-batches-total="batchesTotal"
      :data-shards-searched="shardsSearched"
      :data-shards-total="shardsTotal"
      :data-sessions-covered="sessionsCovered"
      :data-sessions-total="sessionsTotal"
    >
      <header class="cross-search-header">
        <h2>跨講搜尋</h2>
        <span class="cross-search-status">搜尋範圍：跨講</span>
        <button type="button" class="cross-search-close" aria-label="關閉跨講搜尋" @click="$emit('close')">✕</button>
      </header>
      <p v-if="hiddenIndexActive" class="cross-search-status" data-testid="cross-search-hidden-note">已包含隱藏講次索引（軟隱藏入口，不是密碼保護；本機只記住解鎖摘要）。</p>
      <p v-if="hiddenError" class="cross-search-status" data-testid="cross-search-hidden-error">隱藏講次索引載入失敗，目前僅搜尋公開講次。</p>
      <form ref="formRef" class="cross-search-form" @submit.prevent="runSearch(false)">
        <label class="cross-search-field">
          <span>關鍵詞</span>
          <input
            ref="inputRef"
            v-model="query"
            @compositionstart="composing = true"
            @compositionend="composing = false"
            @keydown.enter="(event) => { if (event.isComposing || composing) event.preventDefault(); }"
            type="search"
            data-testid="cross-search-input"
            placeholder="例如：緣起性空"
            aria-label="跨講搜尋關鍵詞"
          />
        </label>
        <label class="cross-search-field">
          <span>課程</span>
          <select v-model="courseFilter" data-testid="cross-search-course" aria-label="搜尋課程範圍">
            <option value="">全部課程</option>
            <option v-for="c in courses" :key="c.courseId" :value="c.courseId">{{ c.courseTitle }}</option>
          </select>
        </label>
        <!-- Scope keys detach old option trees together; direct values avoid rescans on each slice. -->
        <label class="cross-search-field"><span>講次</span>
          <select v-search-options="{rows:sessions,selected:sessionFilter,kind:'session'}" :key="sessionsKey" :value="sessionFilter" @change="sessionFilter=($event.target as HTMLSelectElement).value" aria-label="搜尋講次" :disabled="!courseFilter || sessionsLoading"><option value="">{{ sessionsLoading ? '載入講次中…' : '全部講次' }}</option></select>
        </label>
        <label class="cross-search-field"><span>科判節點</span>
          <select v-search-options="{rows:nodes,selected:nodeFilter,kind:'node'}" :key="nodesKey" :value="nodeFilter" @change="nodeFilter=($event.target as HTMLSelectElement).value" aria-label="搜尋科判節點" :disabled="nodesLoading || !nodes.length"><option value="">{{ nodesLoading ? '載入節點中…' : nodes.length ? '全部節點' : '此範圍無可用科判節點' }}</option></select>
        </label>
        <label class="cross-search-field"><span>欄位</span>
          <select v-model="fieldFilter" aria-label="搜尋欄位"><option value="body">正文</option><option value="title">講次標題</option><option value="heading">段落小標</option><option value="outline">科判</option><option value="all">全部欄位</option></select>
        </label>
        <button type="button" @click="clearFilters">清除篩選</button>
        <button type="submit" class="cross-search-submit" data-testid="cross-search-submit" :disabled="loading">搜尋</button>
      </form>
      <p v-if="loading" role="status" class="cross-search-status" data-testid="cross-search-progress">
        搜尋中…已搜 {{ batchesDone }}/{{ batchesTotal }} 批、{{ shardsSearched }}/{{ shardsTotal }} 分片、{{ sessionsCovered }}/{{ sessionsTotal }} 講；目前 {{ total }} 段。未搜完，暫不判定結果。
      </p>
      <p v-else-if="error" role="alert" class="cross-search-status cross-search-error">{{ error }}</p>
      <p v-else-if="searched && !results.length && complete" role="status" class="cross-search-status">
        沒有找到「{{ lastQuery }}」的段落（已搜完 {{ shardsSearched }}/{{ shardsTotal }} 分片、{{ sessionsCovered }}/{{ sessionsTotal }} 講）。請換個詞，或確認課程範圍。
      </p>
      <p v-else-if="searched && !complete" role="status" class="cross-search-status" data-testid="cross-search-partial">
        尚未搜尋完整範圍：已查 {{ batchesDone }}/{{ batchesTotal }} 批、累計 {{ total }} 段{{ total > results.length ? `（先顯示前 ${results.length} 段）` : '' }}（覆蓋 {{ shardsSearched }}/{{ shardsTotal }} 分片、{{ sessionsCovered }}/{{ sessionsTotal }} 講；未搜完，暫不判定結果）。<button type="button" class="cross-search-continue" :disabled="loading" @click="runSearch(true)">繼續搜尋下一批</button>
      </p>
      <p v-else-if="searched" role="status" class="cross-search-status">
        共 {{ total }} 段{{ total > results.length ? `，先顯示前 ${results.length} 段` : '' }}。已達第 {{ results.length }} 個結果。已搜完 {{ shardsSearched }}/{{ shardsTotal }} 分片、覆蓋 {{ sessionsCovered }}/{{ sessionsTotal }} 講（{{ batchesDone }}/{{ batchesTotal }} 批）。點結果跳到該講對應時間。
      </p>
      <p class="cross-search-copyright">{{ COPYRIGHT_LINE }}</p>
      <ul ref="resultsRef" v-if="results.length" :aria-busy="loading" class="cross-search-results">
        <li v-for="r in results" :key="r.key" v-memo="[r]">
          <a class="cross-search-result" :href="r.url">
            <span class="cross-search-meta">{{ r.courseTitle }} · {{ r.sessionTitle }} · {{ r.timeLabel }} · {{ r.tier }}{{ r.unfinalized ? '，文字未定稿' : '' }}</span>
            <span class="cross-search-snippet">{{ r.snippet.before }}<mark v-if="r.snippet.match">{{ r.snippet.match }}</mark>{{ r.snippet.after }}</span>
          </a>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import {computed,nextTick,onMounted,onBeforeUnmount,ref,shallowRef,watch} from 'vue';
import {patchSearchOptions} from '../utils/nativeSearchOptions';
import {planBatch} from '../utils/searchBudget.js';
function syncOptions(el:HTMLSelectElement,binding:{value:{rows:any[],selected:string,kind:'session'|'node'}}){
 const {rows,selected,kind}=binding.value;patchSearchOptions(el,rows,selected,kind);
}
const vSearchOptions={mounted:syncOptions,updated:syncOptions};
import {useCrossSearch} from '../composables/useCrossSearch';
const props=defineProps<{currentCourseId?:string}>();
defineEmits<{close:[]}>();
const inputRef=ref<HTMLInputElement|null>(null);
const resultsRef=ref<HTMLElement|null>(null);
const formRef=ref<HTMLElement|null>(null);
const {hiddenIndexActive,hiddenError,diagnostics,query,courseFilter,sessionFilter,nodeFilter,fieldFilter,courses,sessions,nodes,sessionsLoading,nodesLoading,sessionsKey,nodesKey,loading,error,searched,lastQuery,results,total,complete,composing,batchesDone,batchesTotal,shardsSearched,shardsTotal,sessionsCovered,sessionsTotal,runSearch,clearFilters,COPYRIGHT_LINE}=useCrossSearch(()=>resultsRef.value?.getBoundingClientRect(),()=>formRef.value?.getBoundingClientRect(),()=>props.currentCourseId);
onMounted(async()=>{await nextTick();inputRef.value?.focus();});
</script>

<style scoped>
.cross-search-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 4vh 12px 12px;
  box-sizing: border-box;
}
.cross-search-panel {
  background: var(--card-bg, #fff);
  color: var(--text-main, #1e293b);
  border-radius: 14px;
  width: min(720px, 100vw);
  max-height: 90vh;
  overflow-y: auto;
  padding: 16px;
  box-sizing: border-box;
  box-shadow: 0 18px 50px rgba(15, 23, 42, 0.35);
}
.cross-search-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.cross-search-header h2 { margin: 0; font-size: 1.15rem; }
.cross-search-close {
  min-width: 44px;
  min-height: 44px;
  border: none;
  background: transparent;
  color: inherit;
  font-size: 1.1rem;
  cursor: pointer;
}
.cross-search-form {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: end;
  margin-top: 10px;
}
.cross-search-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 0.85rem;
  color: var(--text-muted, #64748b);
  flex: 1 1 180px;
  min-width: 0;
}
.cross-search-field input,
.cross-search-field select {
  min-height: 44px;
  padding: 8px 10px;
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: 8px;
  font-size: 1rem;
  background: var(--bg-color, #fcfcfc);
  color: var(--text-main, #1e293b);
  width: -webkit-fill-available;
  box-sizing: border-box;
}
.cross-search-form > button { min-height: 44px; padding: 8px 16px; }
.cross-search-submit {
  min-height: 44px;
  padding: 8px 20px;
  border: none;
  border-radius: 8px;
  background: var(--accent-color, #3498db);
  color: #fff;
  font-size: 1rem;
  cursor: pointer;
}
.cross-search-submit:disabled { opacity: 0.6; cursor: wait; }
.cross-search-continue { min-height: 44px; padding: 10px 14px; margin: 8px; border: 1px solid currentColor; border-radius: 6px; }
.cross-search-status { overflow-wrap: anywhere; color: var(--text-muted, #64748b); margin: 12px 0 4px; }
.cross-search-error { color: #b91c1c; }
.cross-search-results {
  list-style: none;
  margin: 10px 0 0;
  padding: 0;
  display: block;
}
.cross-search-results > li { contain: layout style; margin-bottom: 8px; }
.cross-search-result {
  display: block;
  padding: 10px 12px;
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: 10px;
  color: inherit;
  text-decoration: none;
  min-height: 44px;
  box-sizing: border-box;
}
.cross-search-result:hover { border-color: var(--accent-color, #3498db); }
.cross-search-meta {
  display: block;
  font-size: 0.82rem;
  color: var(--text-muted, #64748b);
  margin-bottom: 4px;
}
.cross-search-snippet { line-height: 1.6; word-break: break-word; }
.cross-search-snippet mark {
  background: var(--search-hit-bg, #fed7aa);
  color: inherit;
  padding: 0 1px;
  border-radius: 2px;
}
@media (max-width: 640px) {
  .cross-search-backdrop { padding: 0; }
  .cross-search-panel {
    width: -webkit-fill-available;
    max-height: 100dvh;
    height: 100dvh;
    border-radius: 0;
  }
  .cross-search-form > button { min-height: 44px; padding: 8px 16px; }
.cross-search-submit { flex: 1 1 auto; }
}
</style>
