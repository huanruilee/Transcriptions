<template>
  <!-- 純閱讀模式（P0-3）唯一保留的 chrome：主題與字級控制＋退出。 -->
  <nav class="pure-reading-toolbar" aria-label="純閱讀模式控制" data-testid="pure-reading-toolbar">
    <div class="prt-group" role="group" aria-label="純閱讀字級">
      <button
        type="button"
        class="prt-btn"
        data-testid="pure-reading-font-decrease"
        aria-label="純閱讀：縮小字級"
        @click="$emit('zoom-font', -0.1)"
      >A−</button>
      <span class="prt-ratio">{{ fontSizeRatio.toFixed(1) }} 倍</span>
      <button
        type="button"
        class="prt-btn"
        data-testid="pure-reading-font-increase"
        aria-label="純閱讀：放大字級"
        @click="$emit('zoom-font', 0.1)"
      >A＋</button>
    </div>
    <div class="prt-group" role="group" aria-label="純閱讀主題">
      <button
        type="button"
        class="prt-btn"
        :class="{ active: theme === 'parchment' }"
        data-testid="pure-reading-theme-parchment"
        aria-label="純閱讀：紙墨雅緻主題"
        :aria-pressed="theme === 'parchment'"
        @click="$emit('set-theme', 'parchment')"
      >紙</button>
      <button
        type="button"
        class="prt-btn"
        :class="{ active: theme === 'zen-dark' }"
        data-testid="pure-reading-theme-zen"
        aria-label="純閱讀：靜慮夜讀主題"
        :aria-pressed="theme === 'zen-dark'"
        @click="$emit('set-theme', 'zen-dark')"
      >夜</button>
      <button
        type="button"
        class="prt-btn"
        :class="{ active: theme === 'sepia' }"
        data-testid="pure-reading-theme-sepia"
        aria-label="純閱讀：貝葉古卷主題"
        :aria-pressed="theme === 'sepia'"
        @click="$emit('set-theme', 'sepia')"
      >秋</button>
    </div>
    <button
      type="button"
      class="prt-btn prt-exit"
      data-testid="pure-reading-exit"
      aria-label="退出純閱讀模式"
      @click="$emit('exit')"
    >退出純閱讀</button>
  </nav>
</template>

<script setup lang="ts">
defineProps<{ theme: string; fontSizeRatio: number }>();
defineEmits<{
  (e: 'set-theme', theme: string): void;
  (e: 'zoom-font', delta: number): void;
  (e: 'exit'): void;
}>();
</script>

<style scoped>
/* Sticky 而非 fixed：固定浮層在窄視口（實測 320px 高 82px）會蓋住捲到頂部的正文；
   sticky 佔自己的列，切換純閱讀時由 App.vue 的錨點校正吸收版面位移。 */
.pure-reading-toolbar {
  position: sticky;
  top: 0;
  align-self: flex-start;
  margin: 0 8px 6px;
  z-index: 60;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  max-width: calc(100vw - 16px);
  padding: 6px 10px;
  box-sizing: border-box;
  background-color: var(--sidebar-bg);
  color: var(--text-main);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md, 8px);
  box-shadow: 0 2px 8px var(--border-color);
}
.prt-group { display: flex; align-items: center; gap: 4px; }
.prt-btn {
  min-width: 36px;
  min-height: 36px;
  padding: 0 8px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm, 6px);
  background: var(--card-bg);
  color: var(--text-main);
  font-size: 0.9rem;
  cursor: pointer;
  white-space: nowrap;
}
.prt-btn.active {
  border-color: var(--accent-color);
  box-shadow: inset 0 -2px 0 var(--accent-color);
  font-weight: 700;
}
.prt-ratio { min-width: 44px; text-align: center; font-size: 0.8rem; color: var(--text-muted); }
.prt-exit { font-size: 0.82rem; }
@media (max-width: 430px) {
  .pure-reading-toolbar { gap: 4px; padding: 4px 6px; }
  .prt-btn { min-width: 34px; min-height: 34px; padding: 0 6px; font-size: 0.82rem; }
  .prt-ratio { min-width: 38px; font-size: 0.74rem; }
}
</style>
