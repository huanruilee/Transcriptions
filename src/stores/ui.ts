import {loadReaderPreferences,saveReaderPreferences} from '../utils/readerPersistence';
import {loadPureReadingMode,savePureReadingMode} from '../utils/pureReadingMode';
import { defineStore } from 'pinia';
import { type ThemeId } from '../styles/themeTokens';

export type MobileVideoMode = 'audio-only' | 'sticky-video';

export const useUIStore = defineStore('ui', {
  state: () => ({
    ...loadReaderPreferences(),
    pureReadingMode: loadPureReadingMode(),
    mobileVideoMode: 'audio-only' as MobileVideoMode,
    isMobileDrawerOpen: false,
    isTOCSheetOpen: false,
    isSentenceModalOpen: false,
    editingSentenceId: null as string | null,
    toast: {
      visible: false,
      message: '',
      type: 'info' as 'info' | 'success' | 'warning' | 'error',
    },
  }),

  actions: {
    setShowReviewMarks(value: boolean) {
      this.showReviewMarks = value; saveReaderPreferences({showReviewMarks:value});
    },
    setShowTransitionNotes(value: boolean) {
      this.showTransitionNotes = value; saveReaderPreferences({showTransitionNotes:value});
    },
    setTheme(newTheme: ThemeId) {
      this.theme = newTheme;
      saveReaderPreferences({theme:this.theme});
    },

    setPureReadingMode(enabled: boolean) {
      this.pureReadingMode = Boolean(enabled);
      savePureReadingMode(this.pureReadingMode);
      return this.pureReadingMode;
    },

    togglePureReadingMode() {
      return this.setPureReadingMode(!this.pureReadingMode);
    },

    setFontSizeRatio(ratio: number) {
      this.fontSizeRatio = Math.max(0.8, Math.min(1.5, ratio));
      saveReaderPreferences({fontSizeRatio:this.fontSizeRatio});
    },

    setAutoFollow(enabled: boolean) {
      this.autoFollow = Boolean(enabled);
    },

    toggleAutoFollow() {
      this.autoFollow = !this.autoFollow;
    },

    toggleMobileVideoMode() {
      this.mobileVideoMode =
        this.mobileVideoMode === 'audio-only' ? 'sticky-video' : 'audio-only';
    },

    openMobileDrawer() {
      this.isMobileDrawerOpen = true;
      this.isTOCSheetOpen = false;
    },

    openTOCSheet() {
      this.isTOCSheetOpen = true;
      this.isMobileDrawerOpen = false;
    },

    closeAllDrawers() {
      this.isMobileDrawerOpen = false;
      this.isTOCSheetOpen = false;
    },

    showToast(message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info', duration = 4000) {
      this.toast.message = message;
      this.toast.type = type;
      this.toast.visible = true;
      setTimeout(() => {
        if (this.toast.message === message) {
          this.toast.visible = false;
        }
      }, duration);
    },
  },
});
