<template>
  <!-- Mobile-only reader controls (UX Stage 1): replaces the former fake
       segmented tabs, which changed state without changing the screen.
       Font size and theme were previously display:none on mobile. -->
  <nav class="mobile-reader-controls" aria-label="閱讀設定" data-testid="mobile-reader-controls">
    <div class="mobile-control-group" role="group" aria-label="字級">
      <button type="button" data-testid="mobile-font-decrease" aria-label="縮小字級" @click="$emit('zoom-font', -0.1)">A−</button>
      <span class="mobile-font-ratio">{{ Math.round(fontSizeRatio * 100) }}%</span>
      <button type="button" data-testid="mobile-font-increase" aria-label="放大字級" @click="$emit('zoom-font', 0.1)">A＋</button>
    </div>
    <div class="mobile-control-group" role="group" aria-label="主題">
      <button
        type="button"
        data-testid="mobile-theme-parchment"
        :class="{ active: theme === 'parchment' }"
        aria-label="紙墨雅緻主題"
        @click="$emit('set-theme', 'parchment')"
      >📜</button>
      <button
        type="button"
        data-testid="mobile-theme-zen"
        :class="{ active: theme === 'zen-dark' }"
        aria-label="靜慮夜讀主題"
        @click="$emit('set-theme', 'zen-dark')"
      >🌙</button>
      <button
        type="button"
        data-testid="mobile-theme-sepia"
        :class="{ active: theme === 'sepia' }"
        aria-label="貝葉古卷主題"
        @click="$emit('set-theme', 'sepia')"
      >🍂</button>
    </div>
  </nav>
</template>

<script setup lang="ts">
defineProps<{ theme: string; fontSizeRatio: number }>();
defineEmits<{
  (e: 'set-theme', theme: string): void;
  (e: 'zoom-font', delta: number): void;
}>();
</script>

<style scoped>
.mobile-reader-controls { display: none; }
@media (max-width: 768px) {
  .mobile-reader-controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 10px;
    background-color: var(--sidebar-bg);
    border-bottom: 1px solid var(--border-color);
  }
  .mobile-control-group { display: flex; align-items: center; gap: 4px; }
  .mobile-control-group button {
    min-width: 36px;
    min-height: 36px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-sm, 6px);
    background: var(--card-bg);
    color: var(--text-main);
    cursor: pointer;
    font-size: 0.9rem;
  }
  .mobile-control-group button.active {
    border-color: var(--accent-color);
    color: var(--accent-color);
    font-weight: 700;
  }
  .mobile-font-ratio { min-width: 40px; text-align: center; font-size: 0.8rem; color: var(--text-muted); }
}
</style>
