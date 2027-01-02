<template>
  <!-- 浮動操作單一入口：一顆主鈕（回到播放處，一次點擊即回當前播放句並恢復跟隨）＋可展開收合選單（提綱位置）。 -->
  <div
    v-if="playerStore.isUserScrolling"
    class="floating-reader-actions"
    data-testid="floating-reader-actions"
    :class="{ collapsed: !expanded }"
    @keydown.esc="emit('collapse')"
  >
    <!-- DOM 順序：入口在前、選單在後（Tab 由展開鈕往後即進入選單）；視覺靠 column-reverse 讓選單在上。 -->
    <div class="floating-actions-entry" data-testid="floating-actions-entry">
      <button
        id="fab-return-playing"
        class="floating-fab floating-fab-return"
        data-testid="floating-return-playing"
        type="button"
        aria-label="回到目前播放處"
        title="回到目前播放處"
        @click="emit('return-to-playing')"
      >回到播放處</button>
      <button
        ref="toggleRef"
        class="floating-fab floating-fab-toggle"
        type="button"
        :data-testid="expanded ? 'floating-actions-collapse' : 'floating-actions-expand'"
        :aria-expanded="expanded"
        aria-controls="floating-actions-menu"
        :aria-label="expanded ? '收合操作選單' : '展開操作選單'"
        :title="expanded ? '收合操作選單' : '展開操作選單'"
        @click="emit('toggle')"
      ><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path :d="expanded ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6'" /></svg></button>
    </div>
    <div
      :hidden="!expanded"
      id="floating-actions-menu"
      class="floating-actions-menu"
      data-testid="floating-actions-menu"
      role="group"
      aria-label="浮動操作選單"
    >
      <span id="scroll-lock-indicator" class="scroll-lock-indicator" role="status" aria-live="polite">手動滾動中</span>
      <button
        id="fab-open-toc-position"
        class="floating-fab floating-fab-toc"
        data-testid="floating-open-toc"
        type="button"
        aria-label="展開目錄並跳到目前提綱位置"
        title="展開目錄並跳到目前提綱位置"
        @click="emit('open-toc')"
      >跳到提綱位置</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { usePlayerStore } from '../stores/player';

defineProps<{
  expanded: boolean;
}>();

const emit = defineEmits<{
  'return-to-playing': [];
  toggle: [];
  collapse: [];
  'open-toc': [];
}>();

const playerStore = usePlayerStore();
const toggleRef = ref<HTMLButtonElement | null>(null);

defineExpose({
  focusToggle: () => toggleRef.value?.focus(),
});
</script>
