import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// P0-1 播放器佈局回歸契約（V1–V8）：純原始碼／CSS 斷言，不 mount。
// 每條斷言標註「防的是哪個回歸」，避免有人改回一列、或讓正文被 sticky 播放器遮住。
const appVue = fs.readFileSync(path.resolve(__dirname, '../../src/App.vue'), 'utf-8');
const tokens = fs.readFileSync(path.resolve(__dirname, '../../src/styles/tokens.css'), 'utf-8');
const mobileStart = appVue.indexOf('@media (max-width: 430px)');
const mobile = mobileStart > -1 ? appVue.slice(mobileStart) : '';

function cssBlock(source: string, selector: string): string {
  const start = source.indexOf(`${selector} {`);
  if (start < 0) return '';
  const end = source.indexOf('}', start);
  return end > start ? source.slice(start, end + 1) : '';
}

describe('P0-1 播放器佈局契約（V1–V8）', () => {
  it('V1 高度契約：≤430px 兩列高度 88px＋安全區；桌面仍為 80px', () => {
    // 防：兩列內容被 80px 桌面高度壓扁（控制項溢出／被裁切）。
    expect(tokens).toMatch(/--player-height:\s*80px;/);
    expect(tokens).toMatch(
      /@media \(max-width: 430px\)\s*\{\s*:root\s*\{\s*--player-height:\s*calc\(88px \+ env\(safe-area-inset-bottom, 0px\)\);\s*\}\s*\}/,
    );
  });

  it('V2 footer 幾何契約：fixed 貼底且吃 --player-height', () => {
    // 防：footer 改成 static／改成固定 px 高度，導致手機下方留白或遮住正文。
    const block = cssBlock(appVue, '.fixed-player');
    expect(block).toContain('position: fixed;');
    expect(block).toContain('height: var(--player-height);');
    expect(block).toMatch(/bottom:\s*0;/);
  });

  it('V3 正文留白契約：.app-root 底部內距＝播放器高＋26px', () => {
    // 防：正文最後一句被 sticky 播放器蓋住（捲到底仍看不見）。
    const block = cssBlock(appVue, '.app-root');
    expect(block).toContain('padding-bottom: calc(var(--player-height) + 26px);');
  });

  it('V4 兩列 grid 契約：輔助控制容器著格＋靜音鈕有實際尺寸', () => {
    // 防：把倍速／靜音移出第二列左欄，或靜音鈕被壓成 0 寬而無法點擊。
    expect(mobile).not.toBe('');
    expect(mobile).toMatch(/\.compact-aux-controls\s*\{[^}]*grid-column:\s*1;[^}]*grid-row:\s*2;/s);
    const muteBlock = mobile.slice(mobile.indexOf('.compact-mute-btn {'));
    expect(muteBlock).toContain('display: inline-flex;');
    expect(muteBlock).toContain('width: 32px;');
    expect(muteBlock).toContain('height: 32px;');
    // 兩列：3 欄 × 2 列，第一列由上一講／精簡控制／下一講佔滿
    expect(mobile).toContain('grid-template-columns: auto minmax(0, 1fr) auto;');
    expect(mobile).toContain('grid-template-rows: auto auto;');
  });

  it('V5 桌面反契約：桌機維持單列 flex，精簡控制／靜音鈕在桌面隱藏', () => {
    // 防：桌機也被套成兩列 grid，或桌面把倍速／靜音藏掉。
    expect(appVue).toContain('.compact-media-controls { display: none; }');
    expect(appVue).toContain('.compact-aux-controls { display: contents; }');
    expect(appVue).toContain('.compact-mute-btn { display: none; }');
    // #prev-session-btn 只在 ≤430px 區塊內才著格（桌機仍為 flex 子項）
    const beforeMobile = appVue.slice(0, mobileStart);
    expect(beforeMobile).not.toMatch(/#prev-session-btn\s*\{[^}]*grid-column:/s);
  });

  it('V6 ≤430px 隱藏原生控制條，但 DOM 仍保留（id／controls 契約）', () => {
    // 防：手機同時出現原生控制條與精簡控制（兩套重疊），或直接刪掉 DOM 破壞契約。
    expect(mobile).toContain('.native-audio,');
    expect(mobile).toContain('.custom-media-controls { display: none !important; }');
    expect(appVue).toMatch(/<audio[^>]*\bid="audio-element"/s);
    expect(appVue).toMatch(/<audio[^>]*\bcontrols\b/s);
  });

  it('V7 狀態列契約：載入提示與當前句共用第二列中欄，不新增第三列', () => {
    // 防：為狀態提示再開一列，讓 320px 高度破版。
    expect(appVue).toContain('data-testid="player-current-sentence"');
    expect(appVue).toContain('class="audio-loading-status"');
    expect(appVue).toContain('v-if="isAudioLoading"');
    expect(appVue).toContain('.player-status-slot { display: inline-flex;');
    expect(mobile).toMatch(/\.player-status-slot\s*\{[^}]*grid-column:\s*2;\s*grid-row:\s*2;/s);
  });

  it('V8 骨架契約：載入中骨架與時間佔位符，未取得時長≠失敗', () => {
    // 防：把「未取得時長」當成失敗顯示警告，或骨架不出現讓使用者以為卡住。
    expect(appVue).toContain('data-testid="player-skeleton"');
    expect(appVue).toContain('v-if="isLoading" class="skeleton skeleton-session"');
    expect(appVue).toContain('data-testid="player-time-skeleton"');
    expect(appVue).toContain('v-if="isLoading || mediaDurationPending"');
    // 精簡時間讀數的 --:-- 分支只依賴 mediaDuration（不依賴 audioLoadFailed）
    const readout = appVue.slice(appVue.indexOf('class="compact-time-readout"'));
    expect(readout.slice(0, 200)).toContain("mediaDuration ? formatTime(mediaDuration) : '--:--'");
    expect(readout.slice(0, 200)).not.toContain('audioLoadFailed');
  });

  it('V9 三態旗標存在且互不推斷（session-load-error / session-loading / audio-unavailable）', () => {
    // 防：回到以 !currentAudioUrl／!mediaDuration 推斷「失敗」的舊實作。
    expect(appVue).toContain('data-testid="session-loading"');
    expect(appVue).toContain('<SessionLoadError');
    const loadError = fs.readFileSync(path.resolve(__dirname, '../../src/components/SessionLoadError.vue'), 'utf-8');
    expect(loadError).toContain('data-testid="session-load-error"');
    expect(loadError).toContain('data-testid="session-load-retry"');
    expect(appVue).toContain('@retry="retryLoadSession"');
    expect(appVue).toContain('data-testid="audio-unavailable"');
    // 載入中與錯誤互斥：v-else-if 緊接在 SessionLoadError 之後
    expect(appVue).toMatch(/<SessionLoadError[\s\S]{0,200}?v-else-if="isLoading"/);
    // 音檔不可用只由明確旗標驅動
    expect(appVue).toMatch(/audioSourceMissing \|\| audioLoadFailed/);
    // 明確旗標宣告
    expect(appVue).toContain('const mediaDurationPending = ref(false);');
    expect(appVue).toContain('const audioSourceMissing = ref(false);');
    expect(appVue).toContain('const audioLoadFailed = ref(false);');
  });
});
