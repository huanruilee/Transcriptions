import { defineStore } from 'pinia';
import {
  isSecretEntryUnlocked,
  matchesSecretHash,
  persistSecretEntryUnlock,
  clearSecretEntryUnlock,
} from '../utils/secretEntry';

/** 首頁暗語入口的解鎖狀態（localStorage 記住裝置；可清除）。 */
export const useSecretEntryStore = defineStore('secretEntry', {
  state: () => ({
    unlocked: isSecretEntryUnlocked(),
  }),
  actions: {
    unlock(input: string): boolean {
      if (!matchesSecretHash(input)) return false;
      persistSecretEntryUnlock();
      this.unlocked = true;
      return true;
    },
    lock(): void {
      clearSecretEntryUnlock();
      this.unlocked = false;
    },
  },
});
