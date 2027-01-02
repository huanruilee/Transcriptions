import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { setActivePinia, createPinia } from 'pinia';
import { usePlayerStore } from '../../src/stores/player';
import {
  markProgrammaticScroll,
  markUserGesture,
  isProgrammaticScrollWindow,
  resetProgrammaticScrollState,
} from '../../src/utils/programmaticScroll';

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
    resetProgrammaticScrollState();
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

  it('程式捲動抑制窗口：窗口內忽略 scroll、窗口結束後恢復；任何真實手勢立即解除窗口', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T10:00:00Z'));
    expect(isProgrammaticScrollWindow()).toBe(false);

    // 平滑捲動窗口 2000ms（長距離平滑捲動可能超過 1 秒）
    markProgrammaticScroll();
    expect(isProgrammaticScrollWindow()).toBe(true);
    vi.advanceTimersByTime(1999);
    expect(isProgrammaticScrollWindow()).toBe(true);
    vi.advanceTimersByTime(2);
    expect(isProgrammaticScrollWindow()).toBe(false);

    // forceInstant 短窗口（250ms）
    markProgrammaticScroll(250);
    vi.advanceTimersByTime(251);
    expect(isProgrammaticScrollWindow()).toBe(false);

    // 窗口內出現真實手勢（鍵盤／捲軸拖曳）→ 立即失效，不吞使用者捲動
    markProgrammaticScroll();
    expect(isProgrammaticScrollWindow()).toBe(true);
    markUserGesture();
    expect(isProgrammaticScrollWindow()).toBe(false);

    // 窗口內若手勢發生在「程式捲動開始之前」則不解除（避免舊手勢殘留）
    markUserGesture();
    vi.advanceTimersByTime(10);
    markProgrammaticScroll();
    expect(isProgrammaticScrollWindow()).toBe(true);
  });

  it('player store 的 handleUserScroll 不得再使用計時器自動清除', () => {
    const body = sliceBetween(playerSource, 'handleUserScroll()', 'resetScrollLock()');
    expect(body).not.toContain('setTimeout');
    expect(body).not.toContain('clearTimeout');
    expect(body).toContain('this.isUserScrolling = true');
    expect(playerSource).toContain("followState: (state): 'following' | 'detached' =>");
  });

  it('浮動操作合併為單一入口＋可展開選單，且保留既有 id／data-testid', () => {
    const floatingSource = fs.readFileSync(path.resolve(__dirname, '../../src/components/FloatingReaderActions.vue'), 'utf8');
    const combinedSource = `${appSource}\n${floatingSource}`;
    // 單一入口：主鈕（回到播放處）＋chevron toggle
    expect(floatingSource).toContain('class="floating-actions-entry" data-testid="floating-actions-entry"');
    expect(floatingSource).toContain('class="floating-actions-menu"');
    expect(floatingSource).toContain('data-testid="floating-actions-menu"');
    expect(appSource).toContain('toggleFloatingActions');
    // 既有契約保留
    expect(floatingSource).toContain('data-testid="floating-reader-actions"');
    expect(floatingSource).toContain('data-testid="floating-return-playing"');
    expect(floatingSource).toContain('data-testid="floating-open-toc"');
    expect(floatingSource).toContain('id="fab-return-playing"');
    expect(floatingSource).toContain('id="fab-open-toc-position"');
    expect(floatingSource).toContain('id="scroll-lock-indicator"');
    expect(appSource).toContain('function openCurrentTOCPosition');
    expect(appSource).toContain('@return-to-playing="returnToPlaying"');
    expect(floatingSource).toContain("expanded ? 'floating-actions-collapse' : 'floating-actions-expand'");
    expect(appSource).toContain("'transcriptions-reader:v1:floating-actions-collapsed'");
    // 舊的疊三顆死按鈕（pointer-events:none 的狀態 chip 兼恢復跟隨鈕）必須移除
    expect(combinedSource).not.toContain('手動滾動中・恢復跟隨');
    expect(combinedSource).not.toContain('floating-actions-collapse-control');
  });

  it('returnToPlaying 一次點擊：恢復跟隨＋強制即時捲到當前播放句', () => {
    const body = sliceBetween(appSource, 'function returnToPlaying()', 'function openCurrentTOCPosition()');
    expect(body).toContain('playerStore.resetScrollLock()');
    expect(body).toContain('scrollToTargetProgrammatic(el, { forceInstant: true })');
    expect(body).toContain('saveReaderPreferences({ autoFollow: true })');
  });

  it('程式主動捲動走抑制窗口，不誤判為使用者手動捲離', () => {
    expect(appSource).toContain("from './utils/programmaticScroll'");
    expect(appSource).toContain('function scrollToTargetProgrammatic(');
    // 真實手勢（鍵盤捲動鍵／pointerdown）要解除窗口
    expect(appSource).toContain('function onScrollGestureKey(e: KeyboardEvent)');
    expect(appSource).toContain('function onPointerGesture(e: PointerEvent)');
    expect(appSource).toContain("window.addEventListener('keydown', onScrollGestureKey, { passive: true })");
    expect(appSource).toContain("window.addEventListener('pointerdown', onPointerGesture, { passive: true })");
    // 點按鈕（回到播放處、TOC 錨點）本身會觸發程式捲動，不得算成解除窗口的手勢
    expect(appSource).toContain('INTERACTIVE_SELECTOR');
    expect(appSource).toContain('target.closest(INTERACTIVE_SELECTOR)');
    // 側欄內點擊與主視窗無關，必須排除（與 onUserScroll 的 isEventInsideSidebar 對齊）
    const pointerBody = sliceBetween(appSource, 'function onPointerGesture(e: PointerEvent)', 'function onUserScroll(e?: Event)');
    expect(pointerBody).toContain('if (isEventInsideSidebar(e)) return;');
    expect(appSource).toContain('markProgrammaticScroll(options.forceInstant ? 250 : 2000)');
    // onUserScroll：scroll 事件落在抑制窗口內直接忽略，且不再傳 timeout 給 store
    const onUserScrollBody = sliceBetween(appSource, 'function onUserScroll(e?: Event)', 'function syncReaderHeaderHeight()');
    expect(onUserScrollBody).toContain("e?.type === 'scroll' && isProgrammaticScrollWindow()");
    expect(onUserScrollBody).toContain('playerStore.handleUserScroll()');
    expect(onUserScrollBody).not.toContain('handleUserScroll(4000)');
    // 除了抑制窗口 helper 本身，App.vue 不得再有裸的 scrollToTarget( 呼叫
    const bareCalls = appSource.split('scrollToTarget(').length - 1;
    expect(bareCalls).toBe(1);
    expect(appSource).toContain('  scrollToTarget(el, options);');
  });

  it('已消費的快捷鍵與編輯用方向鍵不得解除抑制窗口（codex P2）', () => {
    const body = sliceBetween(appSource, 'function onScrollGestureKey(', 'const INTERACTIVE_SELECTOR');
    // Space 被 handleGlobalKeyDown preventDefault 消費時，不得標記為捲動手勢。
    expect(body).toContain('if (e.defaultPrevented) return;');
    // 輸入／可編輯範圍內的方向鍵是編輯鍵，不是視窗捲動鍵。
    expect(body).toContain("target.tagName === 'INPUT'");
    expect(body).toContain("target.tagName === 'TEXTAREA'");
    expect(body).toContain('target.isContentEditable');
    // 未被消費的捲動鍵仍然解除窗口。
    expect(body).toContain('if (SCROLL_GESTURE_KEYS.has(e.key)) markUserGesture();');
  });

  it('TOC 錨點跳轉：明確導覽一律捲到目標句並恢復跟隨；關閉自動跟隨時只跳時間', () => {
    expect(appSource).toContain('function seekToTimeFromNavigation(timestamp: number)');
    const navBody = sliceBetween(appSource, 'function seekToTimeFromNavigation(timestamp: number)', 'function formatTime(');
    expect(navBody).toContain('const autoFollowDisabled = !uiStore.autoFollow;');
    expect(navBody).toContain('seekToTime(timestamp)');
    expect(navBody).toContain('if (autoFollowDisabled) return;');
    expect(navBody).toContain('playerStore.resetScrollLock();');
    expect(navBody).toContain('scrollToTargetProgrammatic(document.getElementById(id))');
    const tocSeekBody = sliceBetween(appSource, 'function handleTOCSeek(', 'function handleSentenceTouchStart(');
    expect(tocSeekBody).toContain('seekToTimeFromNavigation(timestamp)');
    expect(tocSeekBody).not.toContain('seekToTime(timestamp)');
  });

  it('換講／換課與空逐字稿必須回到跟隨中，並抑制清空段落造成的 scroll', () => {
    const loadBody = sliceBetween(appSource, 'async function loadSession(', 'function selectSession(');
    expect(loadBody).toContain('playerStore.resetScrollLock();');
    expect(loadBody).toContain('markProgrammaticScroll(300);');
    expect(loadBody.indexOf('playerStore.resetScrollLock();')).toBeLessThan(loadBody.indexOf('paragraphs.value = [];'));
    const suppressIdx = loadBody.indexOf('markProgrammaticScroll(300);');
    // 先斷言存在，再斷言順序：indexOf 回 -1 時「小於」恆真，舊寫法是空洞斷言。
    expect(suppressIdx).toBeGreaterThanOrEqual(0);
    expect(suppressIdx).toBeLessThan(loadBody.indexOf('paragraphs.value = [];'));
    // 段落落地（fetch 可能已超過開頭那次 300ms 窗口）前必須再標一次，慢網路下才不會被誤判成手動捲離。
    const landingIdx = loadBody.indexOf('paragraphs.value = parsedParagraphs;');
    expect(landingIdx).toBeGreaterThan(suppressIdx);
    expect(loadBody.slice(0, landingIdx)).toContain('markProgrammaticScroll(600);');
    const emptyBody = sliceBetween(appSource, 'function showEmptyTranscriptState()', 'function ');
    expect(emptyBody).toContain('playerStore.resetScrollLock();');
    expect(emptyBody).toContain('markProgrammaticScroll(300);');
  });

  it('關閉 autoFollow 與明確跳播（seekToSentence／seekParagraph）會清掉 detached', () => {
    const toggleBody = sliceBetween(appSource, 'function toggleAutoFollow()', 'function selectSession(');
    expect(toggleBody).toContain('else playerStore.resetScrollLock();');
    const sentenceBody = sliceBetween(appSource, 'function seekToSentence(sentenceId: string)', 'async function handleCopyCitation(');
    expect(sentenceBody).toContain('playerStore.resetScrollLock();');
    const paragraphBody = sliceBetween(appSource, 'function seekParagraph(paragraph: any)', 'function seekRelative(');
    expect(paragraphBody).toContain('playerStore.resetScrollLock();');
  });

  it('搜尋跳轉（非播放位置）進入手動捲離，浮動入口才會出現；關閉自動跟隨時不掛入口', () => {
    const jumpBody = sliceBetween(appSource, 'function jumpToMatch(index: number)', 'function handleNextMatch(');
    expect(jumpBody).toContain('if (uiStore.autoFollow) playerStore.handleUserScroll();');
    expect(jumpBody).toContain('scrollToTargetProgrammatic(el)');
  });

  it('浮動選單 ARIA／DOM 順序：disclosure 模式、entry 在 menu 之前、aria-controls、Escape 收合', () => {
    const floatingSource = fs.readFileSync(path.resolve(__dirname, '../../src/components/FloatingReaderActions.vue'), 'utf8');
    const tpl = sliceBetween(floatingSource, 'data-testid="floating-reader-actions"', 'data-testid="floating-actions-entry"');
    expect(tpl).toContain('@keydown.esc="emit(\'collapse\')"');
    // entry 先出現、menu 後出現（Tab 順序）
    const entryIdx = floatingSource.indexOf('data-testid="floating-actions-entry"');
    const menuIdx = floatingSource.indexOf('data-testid="floating-actions-menu"');
    expect(entryIdx).toBeGreaterThan(0);
    expect(menuIdx).toBeGreaterThan(entryIdx);
    // disclosure 語意：不用 role=menu／menuitem（避免未實作方向鍵契約）
    expect(floatingSource).not.toContain('role="menu"');
    expect(floatingSource).not.toContain('role="menuitem"');
    expect(floatingSource).toContain('role="group"');
    expect(floatingSource).toContain('aria-controls="floating-actions-menu"');
    // aria-controls 指向的節點收合時仍存在（保留節點＋hidden），不是 v-if 移除
    expect(floatingSource).toContain(':hidden="!expanded"');
    expect(floatingSource).not.toContain('v-if="expanded"');
    expect(appSource).toContain('.floating-actions-menu[hidden] { display: none; }');
    // Escape 收合後焦點退回展開鈕
    expect(floatingSource).toContain('ref="toggleRef"');
    expect(floatingSource).toContain('toggleRef.value?.focus()');
    expect(appSource).toContain('floatingActionsRef.value?.focusToggle()');
    expect(appSource).toContain('flex-direction: column-reverse;');
    // onCloseModal 也會收合
    expect(appSource).toContain('floatingActionsExpanded.value = false;\n        annotationStore.closeEditor();');
  });
});
