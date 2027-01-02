<template>
  <div class="views-entry"><button ref="trigger" type="button" class="views-trigger" aria-haspopup="dialog" :aria-expanded="open" @click="open=true">顯示設定</button></div>
  <Teleport to="body">
    <div v-if="open" class="views-backdrop" @click.self="close" @keydown.esc.prevent.stop="close">
      <section ref="panel" role="dialog" aria-modal="true" aria-labelledby="views-title" class="views-sheet" tabindex="-1" @keydown.tab="trapFocus">
        <div class="views-heading"><h2 id="views-title">顯示設定</h2><button type="button" aria-label="關閉顯示設定" @click="close">關閉</button></div>
        <label><input type="checkbox" :checked="ui.showReviewMarks" @change="ui.setShowReviewMarks(($event.target as HTMLInputElement).checked)">顯示待核標記</label>
        <label><input type="checkbox" :checked="ui.showTransitionNotes" @change="ui.setShowTransitionNotes(($event.target as HTMLInputElement).checked)">顯示過渡旁註（僅待閱校版）</label>
        <fieldset><legend>字級</legend><button type="button" aria-label="縮小字級" @click="ui.setFontSizeRatio(ui.fontSizeRatio-.1)">A−</button><output aria-live="polite">{{ ui.fontSizeRatio.toFixed(1) }} 倍</output><button type="button" aria-label="放大字級" @click="ui.setFontSizeRatio(ui.fontSizeRatio+.1)">A＋</button></fieldset>
        <label>主題<select aria-label="主題" :value="ui.theme" @change="ui.setTheme(($event.target as HTMLSelectElement).value as ThemeId)"><option value="parchment">紙墨雅緻</option><option value="zen-dark">靜慮夜讀</option><option value="sepia">貝葉古卷</option></select></label>
      </section>
    </div>
  </Teleport>
</template>
<script setup lang="ts">
import {nextTick,onUnmounted,ref,watch} from 'vue';
import {useUIStore} from '../stores/ui';
import {markProgrammaticScroll} from '../utils/programmaticScroll';
import type {ThemeId} from '../styles/themeTokens';
const ui=useUIStore();const open=ref(false);const trigger=ref<HTMLButtonElement>();const panel=ref<HTMLElement>();
let savedOverflow='';let savedScroll=0;let locked=false;
function unlock(){if(!locked)return;document.body.style.overflow=savedOverflow;markProgrammaticScroll(600);window.scrollTo(0,savedScroll);locked=false;}
function close(){open.value=false;}
function trapFocus(event:KeyboardEvent){
 const items=panel.value?.querySelectorAll<HTMLElement>('button,input,select');if(!items?.length)return;
 const first=items[0],last=items[items.length-1];
 if(event.shiftKey&&(document.activeElement===first||document.activeElement===panel.value)){event.preventDefault();last.focus();}
 else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
}
watch(open,async value=>{
 if(value){savedOverflow=document.body.style.overflow;savedScroll=window.scrollY;locked=true;document.body.style.overflow='hidden';await nextTick();panel.value?.focus();}
 else {unlock();await nextTick();trigger.value?.focus();}
});
onUnmounted(unlock);
</script>
<style>
.views-entry {display:flex;justify-content:flex-end;padding:4px 12px;background:var(--sidebar-bg);}
.views-trigger,.views-sheet button,.views-sheet select {min-height:44px;border:1px solid var(--border-color);border-radius:8px;background:var(--bg-color);color:var(--text-main);padding:8px 12px;}
.views-backdrop {position:fixed;inset:0;z-index:12000;background:rgba(0,0,0,.45);display:flex;align-items:flex-start;justify-content:flex-end;overscroll-behavior:contain;touch-action:none;}
.views-sheet {box-sizing:border-box;margin:70px 20px 0;padding:20px;max-height:calc(100dvh - 90px);overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y;width:min(420px,100vw);background:var(--bg-color);color:var(--text-main);border:1px solid var(--border-color);border-radius:16px;box-shadow:0 8px 32px rgba(0,0,0,.25);}
.views-heading {display:flex;align-items:center;justify-content:space-between;gap:16px;}
.views-heading h2 {font-size:1.2rem;}
.views-sheet label {display:flex;align-items:center;gap:10px;min-height:52px;}
.views-sheet input {width:20px;height:20px;accent-color:var(--accent-color);}
.views-sheet fieldset {display:flex;align-items:center;gap:16px;border:1px solid var(--border-color);margin:12px 0;}
.app-root.hide-review-marks .sentence.has-review-needed {border-bottom-color:transparent;background-color:transparent;}
.app-root.hide-review-marks .sentence-review-badge {display:none;}
@media(max-width:768px){.views-backdrop{align-items:flex-end;}.views-entry{padding:2px 12px;}.views-sheet{margin:0;width:100vw;max-height:85dvh;border-radius:16px 16px 0 0;padding-bottom:calc(20px + env(safe-area-inset-bottom));}}
</style>
