<script setup lang="ts">
import { ref, watch } from 'vue';
import type { ReaderFigure } from '../utils/readerFigures';
const props = defineProps<{ figure: ReaderFigure }>();
const failed = ref(false);
watch(() => props.figure.imageUrl, () => { failed.value = false; });
function videoTime(seconds: number) {
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60).toString().padStart(2, '0');
  const secs = (total % 60).toString().padStart(2, '0');
  return hours > 0 ? `${hours.toString().padStart(2, '0')}:${minutes}:${secs}` : `${minutes}:${secs}`;
}
</script>

<template>
  <figure class="reader-figure" :data-figure-id="figure.id">
    <img v-if="!failed" :src="figure.imageUrl" :alt="figure.caption"
      :width="figure.width" :height="figure.height" loading="lazy" decoding="async" @error="failed = true" />
    <p v-else class="figure-fallback" role="status">圖片暫時無法載入，請開啟下方來源影片參考。</p>
    <figcaption>
      <span class="figure-caption">{{ figure.caption }}</span>
      <a :href="figure.sourceUrl" target="_blank" rel="noopener noreferrer">{{ figure.source.label }} · 影片 {{ videoTime(figure.videoTimeSec) }}（另開視窗）</a>
      <small>版權屬原作者，此處僅自學參考用，禁止轉載。</small>
    </figcaption>
  </figure>
</template>

<style scoped>
.reader-figure { display: block; max-width: 100%; min-width: 0; margin: 1.25rem 0; text-indent: 0; }
.reader-figure img { display: block; width: 100%; max-width: 100%; height: auto; border-radius: 0.4rem; }
figcaption { display: grid; gap: 0.35rem; margin-top: 0.5rem; font-size: 0.85em; line-height: 1.6; overflow-wrap: anywhere; }
a { color: var(--text-primary, #51412f); text-decoration: underline; justify-self: start; }
a:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
small { font-size: 0.9em; }
.figure-fallback { padding: 1rem; border: 1px solid currentColor; }
</style>
