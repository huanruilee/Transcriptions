<template>
  <section
    ref="panelRef"
    class="suggestion-panel"
    aria-label="AI 建議"
    data-testid="suggestion-panel"
    tabindex="-1"
    @keydown="onPanelKeydown"
  >
    <header class="suggestion-panel-header">
      <h2>AI 建議（本講）</h2>
      <button type="button" class="suggestion-panel-close" aria-label="關閉 AI 建議面板" @click="$emit('close')">關閉</button>
    </header>
    <p class="suggestion-progress" data-testid="suggestion-progress">
      已裁決 {{ counts.decided }}／{{ counts.total }}　接受 {{ counts.accepted }}　拒絕 {{ counts.rejected }}　未裁決 {{ counts.undecided }}
    </p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="!visible.length">本講目前沒有 AI 建議。</p>
    <template v-else>
      <div class="suggestion-filters">
        <label>
          篩選
          <select v-model="filter" aria-label="篩選 AI 建議">
            <option value="all">全部</option>
            <option value="undecided">只看未裁決</option>
            <option value="high">只看高信心</option>
            <option v-for="t in SUGGESTION_TYPES" :key="t" :value="t">{{ TYPE_LABELS[t] }}</option>
          </select>
        </label>
      </div>
      <ul class="suggestion-list" role="listbox" aria-label="AI 建議清單">
        <li
          v-for="(s, index) in filtered"
          :key="s.id"
          class="suggestion-row"
          :class="{ 'is-cursor': index === cursor, 'is-accepted': decisions[s.id]?.decision === 'accept', 'is-rejected': decisions[s.id]?.decision === 'reject' }"
          role="option"
          :aria-selected="index === cursor"
          :data-suggestion-id="s.id"
          :data-sentence-id="s.sentenceId"
          @click="onRowClick(s, index)"
        >
          <div class="suggestion-row-head">
            <span class="suggestion-time">{{ formatTime(s.start) }}</span>
            <span class="suggestion-sentence">{{ s.sentenceId }}</span>
            <span class="suggestion-confidence" :class="s.confidence">{{ s.confidence === 'unambiguous' ? '高' : '須核對' }}</span>
            <span class="suggestion-type">{{ TYPE_LABELS[s.type] }}</span>
            <span class="suggestion-decision">{{ decisionLabel(s) }}</span>
          </div>
          <p class="suggestion-change">{{ s.wrong }} → {{ s.correct }}</p>
          <p class="suggestion-reason">{{ s.reason }}</p>
          <div class="suggestion-row-actions">
            <button type="button" :disabled="decisions[s.id]?.decision === 'accept'" @click.stop="decide(s, 'accept')">接受</button>
            <button type="button" :disabled="decisions[s.id]?.decision === 'reject'" @click.stop="decide(s, 'reject')">拒絕</button>
            <button type="button" :disabled="!decisions[s.id]" @click.stop="undo(s)">還原</button>
            <button type="button" @click.stop="$emit('audition', s)">▶ 聽 3 秒</button>
          </div>
        </li>
      </ul>
      <div class="suggestion-batch">
        <button
          v-for="g in groups"
          :key="g.key"
          type="button"
          class="suggestion-batch-accept"
          @click="decideGroup(g, 'accept')"
        >批次接受同型：{{ g.wrong }} → {{ g.correct }}（{{ g.rows.length }} 句）</button>
      </div>
      <div class="suggestion-export">
        <button type="button" data-testid="suggestion-export" @click="exportDecisions">匯出裁決 JSON</button>
        <button type="button" @click="copyDecisions">複製 JSON</button>
        <p class="suggestion-note">尚未回寫正文，需 agent 開 PR 套用。</p>
        <textarea v-if="json" readonly :value="json" rows="6" aria-label="裁決 JSON" data-testid="suggestion-json" />
        <p role="status" class="suggestion-status">{{ message }}</p>
      </div>
    </template>
    <p class="suggestion-copyright">{{ COPYRIGHT_LINE }}</p>
  </section>
</template>
<script setup lang="ts">
import {computed, ref, watch} from 'vue';
import {COPYRIGHT_LINE, formatCitationTime} from '../utils/citation';
import {SUGGESTION_TYPES, type Suggestion, type SuggestionType} from '../utils/suggestionSidecar';

const props = defineProps<{
  visible: Suggestion[];
  decisions: Record<string, {decision: 'accept' | 'reject'}>;
  counts: {total: number; accepted: number; rejected: number; undecided: number; decided: number};
  groups: Array<{key: string; wrong: string; correct: string; rows: Suggestion[]}>;
  filter: string;
  filtered: Suggestion[];
  cursor: number;
  error: string;
  exportJson: () => unknown;
}>();
const emit = defineEmits<{
  close: [];
  select: [Suggestion];
  'set-cursor': [number];
  move: [number];
  accept: [Suggestion];
  reject: [Suggestion];
  undo: [Suggestion];
  'accept-group': [{rows: Suggestion[]}];
  audition: [Suggestion];
  'update:filter': [string];
  'toggle-play': [];
}>();
const panelRef = ref<HTMLElement | null>(null);
const json = ref('');
const message = ref('');
const TYPE_LABELS: Record<SuggestionType, string> = {
  typo: '錯字',
  terminology: '術語',
  punctuation: '標點',
  filler: '冗詞',
  homophone: '同音誤辨',
};
const filter = computed({
  get: () => props.filter,
  set: (value: string) => emit('update:filter', value),
});

function formatTime(seconds: number) {
  return formatCitationTime(seconds);
}
function decisionLabel(s: Suggestion) {
  const d = props.decisions[s.id]?.decision;
  if (d === 'accept') return '已接受（未回寫）';
  if (d === 'reject') return '已拒絕';
  return '未裁決';
}
function decide(s: Suggestion, decision: 'accept' | 'reject') {
  if (decision === 'accept') emit('accept', s);
  else emit('reject', s);
}
function undo(s: Suggestion) {
  emit('undo', s);
}
function decideGroup(group: {rows: Suggestion[]}, decision: 'accept' | 'reject') {
  if (decision === 'accept') emit('accept-group', group);
}
function onPanelKeydown(event: KeyboardEvent) {
  const key = event.key;
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
  if (key === 'j' || key === 'J') {
    event.preventDefault();
    event.stopPropagation();
    emit('move', 1);
  } else if (key === 'k' || key === 'K') {
    event.preventDefault();
    event.stopPropagation();
    emit('move', -1);
  } else if (key === 'a' || key === 'A') {
    event.preventDefault();
    event.stopPropagation();
    const s = props.filtered[props.cursor];
    if (s) emit('accept', s);
  } else if (key === 'r' || key === 'R') {
    event.preventDefault();
    event.stopPropagation();
    const s = props.filtered[props.cursor];
    if (s) emit('reject', s);
  } else if (key === 'u' || key === 'U') {
    event.preventDefault();
    event.stopPropagation();
    const s = props.filtered[props.cursor];
    if (s) emit('undo', s);
  } else if (event.code === 'Space') {
    event.preventDefault();
    event.stopPropagation();
    emit('toggle-play');
  } else if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    emit('close');
  }
}
function exportDecisions() {
  json.value = JSON.stringify(props.exportJson(), null, 2);
  message.value = '已產生裁決 JSON；尚未回寫正文，需 agent 開 PR 套用。';
}
async function copyDecisions() {
  // 一律重新產生，避免沿用舊快照。
  const value = JSON.stringify(props.exportJson(), null, 2);
  json.value = value;
  try {
    await navigator.clipboard.writeText(value);
    message.value = '已複製裁決 JSON；尚未回寫正文。';
  } catch {
    message.value = '複製失敗，請使用下載或匯出 JSON。';
  }
}
function onRowClick(suggestion: Suggestion, index: number) {
  emit('set-cursor', index);
  emit('select', suggestion);
}
function focus() {
  panelRef.value?.focus();
}
defineExpose({focus});
watch(() => props.error, () => { json.value = ''; message.value = ''; });
</script>
<style scoped>
.suggestion-panel {
  position: fixed;
  right: 1rem;
  bottom: 5.5rem;
  z-index: 40;
  width: min(28rem, calc(100vw - 2rem));
  max-height: min(70vh, 40rem);
  overflow: auto;
  padding: .8rem;
  border: 1px solid var(--border-color, #b5a58b);
  border-radius: 10px;
  background: var(--surface-bg, #fffdf7);
  color: var(--text-main, #2b2118);
  box-shadow: 0 8px 24px rgba(0, 0, 0, .18);
  overflow-wrap: anywhere;
}
.suggestion-panel:focus { outline: 2px solid var(--accent-color, #8a5a2b); }
.suggestion-panel-header { display: flex; justify-content: space-between; align-items: center; gap: .5rem; }
.suggestion-panel h2 { font-size: 1.1rem; margin: 0; }
.suggestion-progress { font-size: .85rem; margin: .4rem 0; }
.suggestion-filters { margin: .3rem 0; }
.suggestion-list { list-style: none; margin: 0; padding: 0; max-height: 18rem; overflow: auto; }
.suggestion-row { padding: .5rem; border: 1px solid transparent; border-bottom-color: var(--border-color, #d9cdb8); }
.suggestion-row.is-cursor { border-color: var(--accent-color, #8a5a2b); background: var(--highlight-bg, #fff3d6); }
.suggestion-row.is-accepted .suggestion-change { color: var(--diff-ins-text, #1f6f3f); }
.suggestion-row.is-rejected .suggestion-change { text-decoration: line-through; opacity: .7; }
.suggestion-row-head { display: flex; flex-wrap: wrap; gap: .35rem; font-size: .78rem; align-items: center; }
.suggestion-confidence.unambiguous { color: var(--diff-ins-text, #1f6f3f); font-weight: 600; }
.suggestion-confidence.context-guarded { color: var(--accent-color, #8a5a2b); }
.suggestion-change { margin: .25rem 0; font-weight: 600; }
.suggestion-reason { margin: .15rem 0 .35rem; font-size: .82rem; }
.suggestion-row-actions button, .suggestion-batch button, .suggestion-export button, .suggestion-panel-close {
  min-height: 36px;
  margin: .15rem .2rem .15rem 0;
  cursor: pointer;
}
.suggestion-batch { display: flex; flex-direction: column; margin-top: .4rem; }
.suggestion-export textarea { width: 100%; box-sizing: border-box; }
.suggestion-note, .suggestion-status, .suggestion-copyright { font-size: .78rem; margin: .3rem 0; }
</style>
