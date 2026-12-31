import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { setActivePinia, createPinia } from 'pinia';
import { usePlayerStore } from '../../src/stores/player';

const appSource = fs.readFileSync(path.resolve(__dirname, '../../src/App.vue'), 'utf8');
const playerSource = fs.readFileSync(path.resolve(__dirname, '../../src/stores/player.ts'), 'utf8');

function sliceBetween(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe('P0-2 三態跟隨狀態機（跟隨中／手動捲離／恢復跟隨）', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('手動捲離狀態必須持久（不得自動到期），且恢復跟隨後可無限重複循環', () => {
    vi.useFakeTimers();
    const playerStore = usePlayerStore();

    // 狀態一：跟隨中
    expect(playerStore.isUserScrolling).toBe(false);
    expect(playerStore.followState).toBe('following');

    // 狀態二：手動捲離
    playerStore.handleUserScroll();
    expect(playerStore.isUserScrolling).toBe(true);
    expect(playerStore.followState).toBe('detached');

    // 停下來閱讀 30 秒仍必須維持 detached（舊行為 2.5–4 秒會自動清掉，
    // 導致浮動入口消失、下一句又被自動跟隨拉走）。
    vi.advanceTimersByTime(30000);
    expect(playerStore.isUserScrolling).toBe(true);
    expect(playerStore.followState).toBe('detached');

    // 狀態三：恢復跟隨（returnToPlaying 的 transition）
    playerStore.resetScrollLock();
    expect(playerStore.isUserScrolling).toBe(false);
    expect(playerStore.followState).toBe('following');

    // 連續測試：第二輪（捲離 → 恢復）
    playerStore.handleUserScroll();
    expect(playerStore.followState).toBe('detached');
    vi.advanceTimersByTime(120000);
    expect(playerStore.followState).toBe('detached');
    playerStore.resetScrollLock();
    expect(playerStore.followState).toBe('following');
  });

  it('player store 的 handleUserScroll 不得再使用計時器自動清除', () => {
    const body = sliceBetween(playerSource, 'handleUserScroll()', 'resetScrollLock()');
    expect(body).not.toContain('setTimeout');
    expect(body).not.toContain('clearTimeout');
    expect(body).toContain('this.isUserScrolling = true');
    expect(playerSource).toContain("followState: (state): 'following' | 'detached' =>");
  });

  it('浮動操作合併為單一入口＋可展開選單，且保留既有 id／data-testid', () => {
    // 單一入口：主鈕（回到播放處）＋chevron toggle
    expect(appSource).toContain('class="floating-actions-entry" data-testid="floating-actions-entry"');
    expect(appSource).toContain('class="floating-actions-menu"');
    expect(appSource).toContain('data-testid="floating-actions-menu"');
    expect(appSource).toContain('toggleFloatingActions');
    // 既有契約保留
    expect(appSource).toContain('data-testid="floating-reader-actions"');
    expect(appSource).toContain('data-testid="floating-return-playing"');
    expect(appSource).toContain('data-testid="floating-open-toc"');
    expect(appSource).toContain('id="fab-return-playing"');
    expect(appSource).toContain('id="fab-open-toc-position"');
    expect(appSource).toContain('id="scroll-lock-indicator"');
    expect(appSource).toContain('function openCurrentTOCPosition');
    expect(appSource).toContain('@click="returnToPlaying"');
    expect(appSource).toContain("floatingActionsExpanded ? 'floating-actions-collapse' : 'floating-actions-expand'");
    expect(appSource).toContain("'transcriptions-reader:v1:floating-actions-collapsed'");
    // 舊的疊三顆死按鈕（pointer-events:none 的狀態 chip 兼恢復跟隨鈕）必須移除
    expect(appSource).not.toContain('手動滾動中・恢復跟隨');
    expect(appSource).not.toContain('floating-actions-collapse-control');
  });

  it('returnToPlaying 一次點擊：恢復跟隨＋強制即時捲到當前播放句', () => {
    const body = sliceBetween(appSource, 'function returnToPlaying()', 'function openCurrentTOCPosition()');
    expect(body).toContain('playerStore.resetScrollLock()');
    expect(body).toContain('scrollToTargetProgrammatic(el, { forceInstant: true })');
    expect(body).toContain('saveReaderPreferences({ autoFollow: true })');
  });

  it('程式主動捲動走抑制窗口，不誤判為使用者手動捲離', () => {
    expect(appSource).toContain('let programmaticScrollUntil = 0;');
    expect(appSource).toContain('function markProgrammaticScroll(ms = 900)');
    expect(appSource).toContain('function scrollToTargetProgrammatic(');
    // onUserScroll：scroll 事件落在抑制窗口內直接忽略，且不再傳 timeout 給 store
    const onUserScrollBody = sliceBetween(appSource, 'function onUserScroll(e?: Event)', 'function syncReaderHeaderHeight()');
    expect(onUserScrollBody).toContain("e?.type === 'scroll' && Date.now() < programmaticScrollUntil");
    expect(onUserScrollBody).toContain('playerStore.handleUserScroll()');
    expect(onUserScrollBody).not.toContain('handleUserScroll(4000)');
    // 除了抑制窗口 helper 本身，App.vue 不得再有裸的 scrollToTarget( 呼叫
    const bareCalls = appSource.split('scrollToTarget(').length - 1;
    expect(bareCalls).toBe(1);
    expect(appSource).toContain('  scrollToTarget(el, options);');
  });

  it('TOC 錨點跳轉仍會捲到目標句並恢復跟隨', () => {
    expect(appSource).toContain('function seekToTimeFromNavigation(timestamp: number)');
    const navBody = sliceBetween(appSource, 'function seekToTimeFromNavigation(timestamp: number)', 'function formatTime(');
    expect(navBody).toContain('playerStore.resetScrollLock()');
    expect(navBody).toContain('seekToTime(timestamp)');
    expect(navBody).toContain('scrollToTargetProgrammatic(document.getElementById(id))');
    const tocSeekBody = sliceBetween(appSource, 'function handleTOCSeek(', 'function handleSentenceTouchStart(');
    expect(tocSeekBody).toContain('seekToTimeFromNavigation(timestamp)');
    expect(tocSeekBody).not.toContain('seekToTime(timestamp)');
  });
});
