<template>
  <div class="cross-search-backdrop" @click.self="$emit('close')">
    <section class="cross-search-panel" role="dialog" aria-modal="true" aria-label="跨講搜尋">
      <header class="cross-search-header">
        <h2>跨講搜尋</h2>
        <button type="button" class="cross-search-close" aria-label="關閉跨講搜尋" @click="$emit('close')">✕</button>
      </header>
      <form class="cross-search-form" @submit.prevent="runSearch">
        <label class="cross-search-field">
          <span>關鍵詞</span>
          <input
            ref="inputRef"
            v-model="query"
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
        <button type="submit" class="cross-search-submit" data-testid="cross-search-submit" :disabled="loading">搜尋</button>
      </form>
      <p v-if="loading" role="status" class="cross-search-status">載入索引中…（首次搜尋需下載分片，之後快取重用）</p>
      <p v-else-if="error" role="alert" class="cross-search-status cross-search-error">{{ error }}</p>
      <p v-else-if="searched && !results.length" role="status" class="cross-search-status">
        沒有找到「{{ lastQuery }}」的段落。請換個詞，或確認課程範圍。
      </p>
      <p v-else-if="searched" role="status" class="cross-search-status">
        共 {{ total }} 段{{ total > results.length ? `，先顯示前 ${results.length} 段` : '' }}。點結果跳到該講對應時間。
      </p>
      <ul v-if="results.length" class="cross-search-results">
        <li v-for="r in results" :key="r.key">
          <a class="cross-search-result" :href="r.url">
            <span class="cross-search-meta">{{ r.courseTitle }} · {{ r.sessionTitle }} · {{ r.timeLabel }}</span>
            <span class="cross-search-snippet">{{ r.snippet.before }}<mark v-if="r.snippet.match">{{ r.snippet.match }}</mark>{{ r.snippet.after }}</span>
          </a>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
// @ts-ignore plain-JS core shared with the build-time generator
import { queryShard, resolveMatchSentence, buildResultUrl, formatSearchTime, snippetParts } from '../utils/crossSearchCore.js';

defineEmits<{ close: [] }>();

const RESULT_LIMIT = 100;
const baseUrl = import.meta.env.BASE_URL || '/';
const inputRef = ref<HTMLInputElement | null>(null);
const query = ref('');
const courseFilter = ref('');
const courses = ref<any[]>([]);
const loading = ref(false);
const error = ref('');
const searched = ref(false);
const lastQuery = ref('');
const results = ref<any[]>([]);
const total = ref(0);
const shardCache = new Map<string, any>();
let manifestPromise: Promise<any> | null = null;

async function loadManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch(`${baseUrl}search-index/manifest.json`).then(async (res) => {
      if (!res.ok) throw new Error(`manifest ${res.status}`);
      return res.json();
    });
    // A failed load must not poison later retries: drop the cached
    // rejected promise so the next submission fetches again.
    manifestPromise.catch(() => { manifestPromise = null; });
  }
  const manifest = await manifestPromise;
  courses.value = manifest.courses || [];
  return manifest;
}

async function loadShard(course: any) {
  if (!shardCache.has(course.courseId)) {
    const res = await fetch(`${baseUrl}${course.path}`);
    if (!res.ok) throw new Error(`${course.courseTitle} 索引載入失敗（${res.status}）`);
    shardCache.set(course.courseId, await res.json());
  }
  return shardCache.get(course.courseId);
}

async function runSearch() {
  const term = query.value.trim();
  if (!term || loading.value) return;
  loading.value = true;
  error.value = '';
  try {
    const manifest = await loadManifest();
    const targets = (manifest.courses || []).filter(
      (c: any) => !courseFilter.value || c.courseId === courseFilter.value,
    );
    const found: any[] = [];
    for (const course of targets) {
      const shard = await loadShard(course);
      for (const hit of queryShard(shard, term)) {
        const sentence = resolveMatchSentence(hit.record, hit.matchIndex);
        found.push({
          key: `${course.courseId}/${hit.record.sessionId}/${hit.record.segId}/${sentence.sentenceId || ''}`,
          courseTitle: shard.courseTitle,
          sessionTitle: hit.record.sessionTitle || `第 ${hit.record.sessionId} 講`,
          timeLabel: formatSearchTime(sentence.startSec),
          snippet: snippetParts(hit.record.originalText, term),
          url: buildResultUrl(baseUrl, shard, hit.record, sentence),
        });
      }
    }
    total.value = found.length;
    results.value = found.slice(0, RESULT_LIMIT);
    lastQuery.value = term;
    searched.value = true;
  } catch (e: any) {
    error.value = `搜尋索引載入失敗，請檢查網路後重試。${e?.message ? `（${e.message}）` : ''}`;
    results.value = [];
    total.value = 0;
    searched.value = false;
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  await nextTick();
  inputRef.value?.focus();
  // Populate the course filter without downloading any shard.
  loadManifest().catch(() => { /* surfaced on search */ });
});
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
  width: min(720px, 100%);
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
  width: 100%;
  box-sizing: border-box;
}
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
.cross-search-status { color: var(--text-muted, #64748b); margin: 12px 0 4px; }
.cross-search-error { color: #b91c1c; }
.cross-search-results {
  list-style: none;
  margin: 10px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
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
    width: 100%;
    max-height: 100dvh;
    height: 100dvh;
    border-radius: 0;
  }
  .cross-search-submit { flex: 1 1 100%; }
}
</style>
