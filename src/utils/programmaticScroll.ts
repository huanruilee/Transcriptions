/**
 * 程式主動捲動的抑制窗口。
 *
 * 閱讀器以 window scroll 事件判斷「使用者手動捲離」（playerStore.isUserScrolling），
 * 但自動跟隨、深連結、TOC 錨點、抽屜還原等**程式**捲動同樣會送出 scroll 事件；
 * 若不標記，程式捲動會被誤判成手動捲離（改為持久狀態後尤其嚴重）。
 *
 * 規則：
 *  - 程式捲動前呼叫 markProgrammaticScroll()：抑制窗口在捲動結束（scrollend）時立即關閉，
 *    最長不超過 ms（forceInstant 捲動 1–2 frame 即到位用 250ms、平滑捲動上限 2000ms）。
 *  - 真實使用者手勢（wheel／touchmove／鍵盤捲動鍵／pointerdown）呼叫 markUserGesture()：
 *    一旦有手勢，抑制窗口立即失效，避免吞掉使用者的鍵盤或捲軸拖曳。
 */
let programmaticScrollUntil = 0;
let programmaticScrollStartedAt = 0;
let lastUserGestureAt = 0;
let clearTimer: ReturnType<typeof setTimeout> | null = null;

function endProgrammaticWindow(tailMs = 250) {
  // 捲動結束後瀏覽器仍可能補送 1–2 個同位置的 scroll 事件（layout settle），
  // 因此不立刻歸零，只把窗口收斂成短尾（真實手勢會由 markUserGesture 立即解除）。
  programmaticScrollUntil = Math.min(programmaticScrollUntil, Date.now() + tailMs);
  if (clearTimer !== null) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('scrollend', onScrollEnd);
  }
}

function onScrollEnd() {
  endProgrammaticWindow();
}

export function markProgrammaticScroll(ms = 2000): void {
  const now = Date.now();
  programmaticScrollStartedAt = now;
  programmaticScrollUntil = Math.max(programmaticScrollUntil, now + ms);
  if (typeof window !== 'undefined') {
    // 捲動一結束就解除抑制（Chromium 支援 scrollend）；不支援時由計時器上限收尾。
    window.removeEventListener('scrollend', onScrollEnd);
    window.addEventListener('scrollend', onScrollEnd, { once: true });
  }
  if (clearTimer !== null) clearTimeout(clearTimer);
  clearTimer = setTimeout(() => endProgrammaticWindow(0), ms);
}

export function markUserGesture(): void {
  lastUserGestureAt = Date.now();
}

/** 現在是否處於「只有程式在捲動」的窗口內（窗口內且其後沒有任何使用者手勢）。 */
export function isProgrammaticScrollWindow(): boolean {
  return Date.now() < programmaticScrollUntil && lastUserGestureAt < programmaticScrollStartedAt;
}

/** 測試用：清空模組狀態。 */
export function resetProgrammaticScrollState(): void {
  endProgrammaticWindow(0);
  programmaticScrollStartedAt = 0;
  lastUserGestureAt = 0;
}
