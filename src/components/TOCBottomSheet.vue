<script setup lang="ts">
import { shouldShowAiTocNotice } from '../composables/aiTocNotice';
import { computed, nextTick, watch } from 'vue';

export interface TOCNodeData {
  id?: string;
  title: string;
  timestamp?: number;
  start_time?: number;
  page?: number | string;
  sessionId?: string;
  sessionIds?: string[];
  children?: TOCNodeData[];
  [key: string]: any;
}

const props = defineProps<{
  tocNodes: TOCNodeData[];
  activeSessionId: string;
  isOpen: boolean;
  /** 播放器目前時間（秒）；用於標示章節並捲到該列。缺省 0 時不標示。 */
  currentTime?: number;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'seek', targetSession: string, timestamp: number): void;
}>();

const sessionNodes = computed(() => {
  const result: TOCNodeData[] = [];
  function collect(nodes: TOCNodeData[]) {
    if (!Array.isArray(nodes)) return;
    for (const n of nodes) {
      const sids = Array.isArray(n.sessionIds) && n.sessionIds.length > 0
        ? n.sessionIds
        : (n.sessionId ? [n.sessionId] : []);
      if (props.activeSessionId && sids.includes(props.activeSessionId)) {
        if (!(n.outlineSource === 'ai-generated' && n.children?.length)) result.push(n);
      }
      if (n.children && n.children.length > 0) {
        collect(n.children);
      }
    }
  }
  collect(props.tocNodes);
  return result;
});

// 目前章節：起播時間 ≤ 播放時間的最後一個節點。沒有可用時間時不標示。
const activeNodeId = computed(() => {
  const time = props.currentTime;
  if (typeof time !== 'number' || !Number.isFinite(time) || time <= 0) return '';
  let activeId = '';
  let activeTime = -1;
  for (const node of sessionNodes.value) {
    const stamp = getNodeTimestamp(node);
    if (stamp <= 0 || stamp > time) continue;
    if (stamp > activeTime) { activeTime = stamp; activeId = node.id || node.title; }
  }
  return activeId;
});

function isCurrent(node: TOCNodeData): boolean {
  const id = node.id || node.title;
  return Boolean(activeNodeId.value) && id === activeNodeId.value;
}

function handleSeek(node: TOCNodeData) {
  const ts = getNodeTimestamp(node);
  emit('seek', props.activeSessionId, ts);
  emit('close');
}

/** 整列可點：時間鈕只是列內的一個提示，列本身也能跳播。 */
function seekRow(node: TOCNodeData) {
  handleSeek(node);
}

// 標示目前章節：開盤或播放位置變動時，把目前列捲入可見範圍。
function scrollToActiveRow() {
  const active = sessionNodes.value.findIndex(isCurrent);
  if (active < 0) return;
  nextTick(() => {
    const rows = document.querySelectorAll('.sheet-node-item');
    rows[active]?.scrollIntoView?.({ block: 'nearest', behavior: 'auto' });
  });
}
watch(() => props.isOpen, (open) => { if (open) scrollToActiveRow(); });
watch(activeNodeId, () => { if (props.isOpen) scrollToActiveRow(); });

// Canonical course TOC files use start_time; timestamp is retained for
// backward-compatible generated review artifacts.
function getNodeTimestamp(node: TOCNodeData): number {
  if (typeof node.start_time === 'number') return node.start_time;
  if (typeof node.timestamp === 'number') return node.timestamp;
  return 0;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
</script>

<template>
  <div>
    <!-- Backdrop -->
    <div
      id="toc-sheet-backdrop"
      class="toc-sheet-backdrop"
      data-testid="toc-sheet-backdrop"
      :class="{ open: isOpen }"
      @click="emit('close')"
    ></div>

    <!-- Drawer Sheet -->
    <div
      id="toc-bottom-sheet"
      class="toc-bottom-sheet"
      data-testid="toc-bottom-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="本課科判目錄"
      :class="{ open: isOpen }"
    >
      <div class="sheet-drag-handle" aria-hidden="true"></div>
      <div class="sheet-header">
        <div class="sheet-title-group">
          <div class="sheet-title">📑 本課科判目錄</div>
          <div class="sheet-subtitle">講次：{{ activeSessionId }}（共 {{ sessionNodes.length }} 個節點）</div>
        </div>
        <button
          id="sheet-close-btn"
          class="sheet-close-btn"
          aria-label="關閉科判目錄"
          @click="emit('close')"
        >
          ✕
        </button>
      </div>

      <p v-if="shouldShowAiTocNotice(tocNodes, activeSessionId)" data-testid="ai-toc-notice">AI 整理科判・待閱校</p>

      <div class="sheet-body">
        <div v-if="sessionNodes.length === 0" class="sheet-empty">
          本講次尚無專屬科判節點
        </div>
        <ul v-else class="sheet-node-list">
          <li
            v-for="(node, idx) in sessionNodes"
            :key="node.id || idx"
            class="sheet-node-item"
            :class="{ 'sheet-node-current': isCurrent(node) }"
            :aria-current="isCurrent(node) ? 'true' : undefined"
            :data-timestamp="String(getNodeTimestamp(node))"
            tabindex="0"
            role="button"
            :aria-label="'跳至科判節點 ' + node.title + '（' + formatTime(getNodeTimestamp(node)) + '）'"
            @click="seekRow(node)"
            @keydown.enter.prevent="seekRow(node)"
            @keydown.space.prevent="seekRow(node)"
          >
            <div class="sheet-node-info">
              <span class="sheet-node-title">{{ node.title }}</span>
              <span v-if="isCurrent(node)" class="sheet-node-now" data-testid="sheet-node-now">目前</span>
              <span v-if="node.page" class="toc-page-badge">p.{{ node.page }}</span>
            </div>

            <span
              v-if="typeof node.start_time === 'number' || (node.timestamp ?? 0) > 0"
              class="sheet-timestamp-btn"
              :data-session-id="activeSessionId"
              :data-timestamp="String(getNodeTimestamp(node))"
              :aria-label="'跳至 ' + formatTime(getNodeTimestamp(node)) + ' 播放'"
            >
              <span class="sheet-ts-icon" aria-hidden="true">⏱️</span> {{ formatTime(getNodeTimestamp(node)) }}
            </span>
            <span v-else class="sheet-ts-pending">待標註</span>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>

<style scoped>
.toc-sheet-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  z-index: 1060;
  opacity: 0;
  visibility: hidden;
  transition: opacity 0.3s ease, visibility 0.3s ease;
  backdrop-filter: blur(2px);
}
.toc-sheet-backdrop.open {
  opacity: 1;
  visibility: visible;
}
.toc-bottom-sheet {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  background: var(--card-bg, #fdfbf7);
  color: var(--text-main, #2b2520);
  border-top: 1px solid var(--border-color, #e2d9c8);
  border-radius: 16px 16px 0 0;
  z-index: 1070;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  transform: translateY(100%);
  transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1);
  box-shadow: 0 -8px 32px rgba(0, 0, 0, 0.15);
}
.toc-bottom-sheet.open {
  transform: translateY(0);
}
.sheet-drag-handle {
  width: 40px;
  height: 4px;
  background: var(--border-color, #dcd1be);
  border-radius: 2px;
  margin: 10px auto 4px auto;
}
.sheet-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 20px 14px 20px;
  padding-inline-start: max(20px, env(safe-area-inset-left, 0px));
  padding-inline-end: max(20px, env(safe-area-inset-right, 0px));
  border-bottom: 1px solid var(--border-color, #e2d9c8);
}
.sheet-title {
  font-size: 1.1rem;
  font-weight: 700;
  color: var(--text-main, #2b2520);
}
.sheet-subtitle {
  font-size: 0.82rem;
  color: var(--text-muted, #7c7267);
  margin-top: 2px;
}
.sheet-close-btn {
  background: none;
  border: none;
  font-size: 1.25rem;
  color: var(--text-muted, #7c7267);
  cursor: pointer;
  padding: 4px 8px;
}
.sheet-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 16px;
  padding-bottom: max(12px, env(safe-area-inset-bottom, 0px));
}
.sheet-empty {
  padding: 32px 16px;
  text-align: center;
  color: var(--text-muted, #7c7267);
}
.sheet-node-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sheet-node-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: var(--surface-bg, var(--card-bg, #ffffff));
  color: var(--text-main, #2b2520);
  border: 1px solid var(--border-color, #e2d9c8);
  border-radius: 8px;
  cursor: pointer;
}
.sheet-node-item:hover {
  border-color: var(--accent-color, #b45309);
}
.sheet-node-current {
  border-color: var(--accent-color, #b45309);
  background: var(--callout-bg, var(--surface-bg, #fff7ed));
  box-shadow: inset 3px 0 0 var(--accent-color, #b45309);
}
.sheet-node-info {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
}
.sheet-node-title {
  font-size: 0.95rem;
  font-weight: 500;
  color: var(--text-main, #2b2520);
}
.sheet-node-now {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--callout-text, #9a3412);
  border: 1px solid var(--callout-border, #fdb974);
  background: var(--callout-bg, #fff7ed);
  border-radius: 4px;
  padding: 0 5px;
}
.toc-page-badge {
  background: var(--box-bg, rgba(52, 152, 219, 0.12));
  color: var(--text-muted, #1976d2);
  border: 1px solid var(--border-color, rgba(52, 152, 219, 0.3));
  border-radius: 4px;
  padding: 0 5px;
  font-size: 0.72rem;
  font-family: monospace;
}
.sheet-timestamp-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  background: var(--box-bg, #e8f4fd);
  color: var(--accent-color, #1976d2);
  border: 1px solid var(--border-color, #bbdefb);
  border-radius: 6px;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  min-height: 44px; /* WCAG touch target */
}
.sheet-ts-pending {
  color: var(--text-muted, #7c7267);
  font-size: 0.8rem;
  font-style: italic;
}
</style>