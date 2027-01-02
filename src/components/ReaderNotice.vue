<template>
  <div class="session-reader-notice" role="note">
    <p :id="contentId" ref="content" class="reader-notice-text" :class="{ 'is-collapsed': !expanded }">
      閱讀提醒：{{ notice }}
      <a v-if="reviewUrl" :href="reviewUrl" :tabindex="overflows && !expanded ? -1 : undefined">原音抽查與待覆核清單</a>
    </p>
    <button v-if="overflows" type="button" :aria-expanded="expanded" :aria-controls="contentId" @keydown.space.stop @click="expanded = !expanded">{{ expanded ? '收合' : '展開' }}</button>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';

const props = defineProps<{ notice: string; reviewUrl?: string }>();
const contentId = useId();
const content = ref<HTMLElement>();
const expanded = ref(false);
const overflows = ref(false);
let observer: ResizeObserver | undefined;

function measure() {
  const element = content.value;
  if (!element) return;
  const styles = getComputedStyle(element);
  const lineHeight = parseFloat(styles.lineHeight) || 0;
  // 收合行數由 CSS 變數 --notice-lines 決定（桌機 2 行、≤768px 1 行），
  // 量測用同一行數，否則兩行提醒在手機被截掉第 2 行卻不出現展開鈕。
  const clampLines = parseFloat(styles.getPropertyValue('--notice-lines'));
  const lines = Number.isFinite(clampLines) && clampLines > 0 ? clampLines : 2;
  overflows.value = lineHeight > 0 && element.scrollHeight > lineHeight * lines + 1;
  if (!overflows.value) expanded.value = false;
}

watch(() => [props.notice, props.reviewUrl], () => {
  expanded.value = false;
  measure();
}, { flush: 'post' });
onMounted(() => {
  measure();
  observer = new ResizeObserver(measure);
  observer.observe(content.value!);
  // Font loading can change wrapping without changing the container width.
  document.fonts?.ready.then(measure);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<style scoped>
.reader-notice-text {
  margin: 0;
  line-height: 1.7;
}
.reader-notice-text.is-collapsed {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--notice-lines, 2);
  line-clamp: var(--notice-lines, 2);
  overflow: hidden;
}
button {
  font: inherit;
  color: inherit;
  background: transparent;
  border: 1px solid currentColor;
  border-radius: 4px;
  padding: 2px 10px;
  margin-top: 4px;
  cursor: pointer;
}
button:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
</style>
