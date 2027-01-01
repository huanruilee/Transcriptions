import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import fs from 'node:fs';
import path from 'node:path';
import App from '../../src/App.vue';
import { usePlayerStore } from '../../src/stores/player';

const appVue = fs.readFileSync(path.resolve(__dirname, '../../src/App.vue'), 'utf-8');
const tokensCss = fs.readFileSync(path.resolve(__dirname, '../../src/styles/tokens.css'), 'utf-8');

// P0-1：≤430px 手機播放器兩列配置的回歸契約。
// 純原始碼斷言負責鎖住「兩列 grid 佈局」不被改回一列；掛載斷言負責鎖住控制項與行為。
describe('P0-1 手機播放器兩列（≤430px）', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    setActivePinia(createPinia());
    try { localStorage.clear(); } catch { /* noop */ }
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('session')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            audioUrl: 'https://example.invalid/audio.mp3',
            paragraphs: [{ id: 'seg-1', text: '第一句 **重點**', start_time: 0, end_time: 10 }],
          }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ sessions: [{ sessionId: '01', title: '第01講', mediaType: 'audio/mp3' }] }),
      });
    }) as any;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  async function mountReader(pathName = '?course=shi-liang-lun-er#session-01', attach = false) {
    delete (window as any).location;
    window.location = new URL(`https://huanruilee.github.io/Transcriptions/${pathName}`) as any;
    const wrapper = mount(App, attach ? { attachTo: document.body } : undefined);
    await wrapper.vm.$nextTick();
    await new Promise((resolve) => setTimeout(resolve, 80));
    return wrapper;
  }

  it('DOM 合約：兩列控制項存在，既有 id／aria／class 全部保留', async () => {
    const wrapper = await mountReader();

    expect(wrapper.find('.fixed-player').exists()).toBe(true);

    // 第一列：上一講 ／ 精簡播放控制＋進度 ／ 下一講
    expect(wrapper.find('#prev-session-btn').exists()).toBe(true);
    expect(wrapper.find('#next-session-btn').exists()).toBe(true);
    expect(wrapper.find('[data-testid="compact-media-controls"]').exists()).toBe(true);
    const compactPlay = wrapper.find('#compact-play-toggle-btn');
    expect(compactPlay.exists()).toBe(true);
    expect(compactPlay.attributes('aria-label')).toBeTruthy();
    const slider = wrapper.find('#compact-seek-slider');
    expect(slider.exists()).toBe(true);
    expect(slider.attributes('type')).toBe('range');
    expect(slider.attributes('aria-label')).toBe('播放進度');

    // 第二列：倍速＋靜音 ／ 當前句 ／ 科判
    expect(wrapper.find('#playback-rate-btn').exists()).toBe(true);
    expect(wrapper.find('#toc-drawer-trigger').exists()).toBe(true);
    expect(wrapper.find('[data-testid="player-current-sentence"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="compact-aux-controls"]').exists()).toBe(true);
    const mute = wrapper.find('#compact-mute-btn');
    expect(mute.exists()).toBe(true);
    expect(mute.attributes('aria-pressed')).toBe('false');
    expect(mute.attributes('aria-label')).toBeTruthy();

    // 桌面元件保留（≤430 只用 CSS 隱藏，不改名／不刪除）
    expect(wrapper.find('#audio-element').exists()).toBe(true);
    expect(wrapper.find('#audio-element').attributes('controls')).toBeDefined();
    expect(wrapper.find('.native-audio').exists()).toBe(true);
    wrapper.unmount();
  });

  it('CSS 合約：≤430px 為兩列 grid，六個控制項各自佔格', () => {
    const start = appVue.indexOf('@media (max-width: 430px)');
    expect(start).toBeGreaterThan(-1);
    const block = appVue.slice(start);

    expect(block).toContain('display: grid;');
    expect(block).toContain('grid-template-columns: auto minmax(0, 1fr) auto;');
    expect(block).toContain('grid-template-rows: auto auto;');
    expect(block).toContain('.player-controls { display: contents; }');

    // 第一列（grid-row: 1）：上一講 / 精簡控制 / 下一講
    // 第二列（grid-row: 2）：倍速＋靜音（同欄容器）/ 當前句 / 科判
    for (const snippet of [
      '#prev-session-btn { grid-column: 1; grid-row: 1; }',
      '#next-session-btn { grid-column: 3; grid-row: 1; }',
      '.compact-aux-controls {\n    display: flex;\n    grid-column: 1;\n    grid-row: 2;',
      '.player-status-slot { grid-column: 2; grid-row: 2;',
      '#toc-drawer-trigger { grid-column: 3; grid-row: 2;',
    ]) {
      expect(block).toContain(snippet);
    }
    expect(block).toMatch(/\.compact-media-controls\s*\{[^}]*grid-column:\s*2;\s*grid-row:\s*1;/s);
    // 倍速與靜音同在第二列左欄容器內（容器着格，按鈕不再各自著格）
    expect(block).toMatch(/\.compact-aux-controls\s*\{[^}]*grid-column:\s*1;\s*grid-row:\s*2;/s);
    expect(block).not.toMatch(/#playback-rate-btn\s*\{[^}]*grid-column:\s*1;/);

    // 桌面預設隱藏精簡控制，避免與原生音訊／YouTube 控制重複
    expect(appVue).toContain('.compact-media-controls { display: none; }');
    // 桌面用 display:contents 讓倍速／靜音仍是 .player-controls 的直接 flex 子項；靜音鈕桌面隱藏
    expect(appVue).toContain('.compact-aux-controls { display: contents; }');
    expect(appVue).toContain('.compact-mute-btn { display: none; }');
    // ≤430 才隱藏原生音訊與 YouTube 控制條（DOM 仍保留）
    expect(block).toContain('.native-audio,');
    expect(block).toContain('.custom-media-controls { display: none !important; }');
  });

  it('播放器高度 token 在 ≤430px 改兩列高度並保留安全區', () => {
    expect(tokensCss).toMatch(
      /@media \(max-width: 430px\)\s*\{\s*:root\s*\{\s*--player-height:\s*calc\(88px \+ env\(safe-area-inset-bottom, 0px\)\);\s*\}\s*\}/
    );
  });

  it('進度條拖動更新 currentTime 與當前句（karaoke 依據），且不外洩 HTML 標記', async () => {
    const wrapper = await mountReader();
    const player = usePlayerStore();
    player.setSentences([
      { id: 'seg-1', text: '第一句 **重點**', start_time: 0, end_time: 10 },
      { id: 'seg-2', text: '第二句 <br> 換行', start_time: 10, end_time: 20 },
    ] as any);
    await wrapper.vm.$nextTick();

    const slider = wrapper.find('#compact-seek-slider');
    await slider.setValue('12');

    expect(player.currentTime).toBe(12);
    expect(player.activeSentenceId).toBe('seg-2');
    const label = wrapper.find('[data-testid="player-current-sentence"]');
    expect(label.text()).toContain('第二句');
    expect(label.text()).not.toContain('<br>');

    // 換講：句子清空後當前句不得殘留上一講內容
    player.setSentences([] as any);
    await wrapper.vm.$nextTick();
    expect(wrapper.find('[data-testid="player-current-sentence"]').text()).toBe('');
    wrapper.unmount();
  });

  it('「載入中」不等於「失敗」：未取得時長時顯示佔位符，不顯示失敗警告', async () => {
    const wrapper = await mountReader();
    const footer = wrapper.find('.fixed-player');
    expect(footer.text()).not.toContain('無法播放');
    expect(footer.text()).not.toContain('載入失敗');
    expect(wrapper.find('.compact-time-readout').text()).toContain('--:--');
    wrapper.unmount();
  });

  // P0-1 補丁：≤430px 隱藏原生音訊控制條後，靜音／取消靜音由第二列左欄接手。
  it('靜音鈕：切換 aria-pressed、套用到音訊元素、並存 localStorage（reload 後保留）', async () => {
    // attachTo：applyMuteState 用 document.getElementById 找音訊元素，必須掛進 document。
    const wrapper = await mountReader('?course=shi-liang-lun-er#session-01', true);
    const mute = wrapper.find('#compact-mute-btn');
    const audio = wrapper.find('#audio-element');
    expect((audio.element as HTMLAudioElement).muted).toBe(false);

    await mute.trigger('click');
    expect(mute.attributes('aria-pressed')).toBe('true');
    expect(mute.attributes('aria-label')).toBe('取消靜音');
    expect((audio.element as HTMLAudioElement).muted).toBe(true);
    expect(localStorage.getItem('transcriptions-reader:v1:compact-muted')).toBe('true');

    await mute.trigger('click');
    expect(mute.attributes('aria-pressed')).toBe('false');
    expect((audio.element as HTMLAudioElement).muted).toBe(false);
    expect(localStorage.getItem('transcriptions-reader:v1:compact-muted')).toBe('false');
    wrapper.unmount();

    // reload 模擬：localStorage 已有 true → 重新掛載後還原為靜音
    localStorage.setItem('transcriptions-reader:v1:compact-muted', 'true');
    const restored = await mountReader('?course=shi-liang-lun-er#session-01', true);
    const restoredMute = restored.find('#compact-mute-btn');
    expect(restoredMute.attributes('aria-pressed')).toBe('true');
    expect((restored.find('#audio-element').element as HTMLAudioElement).muted).toBe(true);
    restored.unmount();
  });
});
