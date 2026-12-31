import { defineStore } from 'pinia';
import { findSentenceIndexByTime, type SentenceItem } from '../composables/useTimeSync';

export const usePlayerStore = defineStore('player', {
  state: () => ({
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    playbackRate: 1.0,
    activeSentenceId: null as string | null,
    activeSentenceIndex: -1,
    isUserScrolling: false,
    sentences: [] as SentenceItem[],
    timelineSentences: [] as SentenceItem[],
    timelineDisplayIndices: [] as number[],
  }),

  actions: {
    cyclePlaybackRate() {
      const rates = [1.0, 1.2, 1.5, 2.0];
      const currentIndex = rates.indexOf(this.playbackRate);
      const nextIndex = (currentIndex + 1) % rates.length;
      this.playbackRate = rates[nextIndex];
    },

    setSentences(items: SentenceItem[]) {
      this.sentences = items;
      const timeline = items.map((sentence, displayIndex) => ({sentence, displayIndex}))
        .filter(({sentence:s}) => Number.isFinite(s.start_time) && Number.isFinite(s.end_time) && s.start_time >= 0 && s.end_time >= s.start_time)
        .sort((a,b) => a.sentence.start_time-b.sentence.start_time || a.displayIndex-b.displayIndex);
      this.timelineSentences = timeline.map(item => item.sentence);
      this.timelineDisplayIndices = timeline.map(item => item.displayIndex);
      this.currentTime = 0;
      this.activeSentenceId = null;
      this.activeSentenceIndex = -1;
    },

    updateTime(time: number) {
      this.currentTime = time;
      const idx = Number.isFinite(time) ? findSentenceIndexByTime(this.timelineSentences, time) : -1;
      this.activeSentenceIndex = idx === -1 ? -1 : this.timelineDisplayIndices[idx];
      this.activeSentenceId = idx === -1 ? null : this.timelineSentences[idx].id;
    },

    // 三態跟隨語意（單一旗標 isUserScrolling，不另開新旗標）：
    //   following（跟隨中）→ 使用者手動捲動 → detached（手動捲離，持久直到明確恢復）
    //   → returnToPlaying()/resetScrollLock()（恢復跟隨）→ following。
    // 手動捲離狀態不再自動到期：入口（回到播放處）必須一直可按，否則停下來閱讀幾秒後
    // 入口消失、下一句又被自動跟隨拉走，「一次點擊回到播放處」就不可能成立。
    handleUserScroll() {
      this.isUserScrolling = true;
    },

    resetScrollLock() {
      this.isUserScrolling = false;
    },
  },

  getters: {
    followState: (state): 'following' | 'detached' => (state.isUserScrolling ? 'detached' : 'following'),
  },
});
