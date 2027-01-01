import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import App from '../../src/App.vue';
import { usePlayerStore } from '../../src/stores/player';
import { savePlaybackPosition, saveReaderPreferences } from '../../src/utils/readerPersistence';

// P0-1 播放器狀態生命週期契約（V10–V17）：mount＋fetch mock 行為。
// happy-dom 沒有版面，所以幾何斷言留在 Playwright；這裡只鎖「三態旗標、切講清理、reload 還原」。
const COURSE_ID = 'shi-liang-lun-er';
const SESSION_IDS = ['01', '02', '03'];

type SessionPayload = Record<string, any>;

function sessionPayload(sessionId: string, overrides: SessionPayload = {}): SessionPayload {
  return {
    sessionId,
    audioUrl: 'https://example.invalid/audio.mp3',
    paragraphs: [
      { id: `p-${sessionId}`, sentences: [
        { id: `${sessionId}-1`, start_time: 0, end_time: 10, text: `第 ${sessionId} 講第一句` },
        { id: `${sessionId}-2`, start_time: 10, end_time: 20, text: `第 ${sessionId} 講第二句` },
      ] },
    ],
    ...overrides,
  };
}

describe('P0-1 播放器狀態生命週期（mount）', () => {
  const originalFetch = global.fetch;
  let sessionResponder: (sessionId: string, call: number) => Promise<any> | SessionPayload;
  let courseMediaType = 'audio/mp3';
  let mountCount = 0;

  beforeEach(() => {
    setActivePinia(createPinia());
    try { localStorage.clear(); } catch { /* noop */ }
    mountCount = 0;
    sessionResponder = (sessionId) => sessionPayload(sessionId);
    global.fetch = vi.fn().mockImplementation((url: string) => {
      const target = String(url);
      if (target.includes('/sessions/session_')) {
        const sessionId = target.match(/session_(\d+)\.json/)?.[1] ?? '01';
        const call = ++mountCount;
        const result = sessionResponder(sessionId, call);
        return Promise.resolve(result).then((payload: any) => ({
          ok: true,
          status: 200,
          json: () => Promise.resolve(payload),
          text: () => Promise.resolve(JSON.stringify(payload)),
        }));
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({
          sessions: SESSION_IDS.map((id) => ({ sessionId: id, title: `第 ${id} 講`, mediaType: courseMediaType })),
        }),
        text: () => Promise.resolve('{}'),
      });
    }) as any;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  async function mountReader(hash = '#session-01', attach = true) {
    delete (window as any).location;
    window.location = new URL(`https://huanruilee.github.io/Transcriptions/?course=${COURSE_ID}${hash}`) as any;
    window.history.replaceState({}, '', `/?course=${COURSE_ID}${hash}`);
    const wrapper = mount(App, attach ? { attachTo: document.body } : undefined);
    await settle(wrapper);
    return wrapper;
  }

  async function settle(wrapper: any, ms = 120) {
    await wrapper.vm.$nextTick();
    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, ms));
    await wrapper.vm.$nextTick();
    await flushPromises();
  }

  it('V10 載入中：骨架與「載入中」同時可見，且不是失敗態', async () => {
    let resolveSession: (payload: SessionPayload) => void = () => {};
    const gate = new Promise<SessionPayload>((resolve) => { resolveSession = resolve; });
    sessionResponder = () => gate;

    const wrapper = await mountReader('#session-01', true);
    // 尚未 resolve：明確的 loading 態
    expect(wrapper.find('[data-testid="session-loading"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="session-load-error"]').exists()).toBe(false);
    expect(wrapper.find('.fixed-player [data-testid="player-skeleton"]').exists()).toBe(true);
    expect(wrapper.find('.fixed-player [data-testid="player-time-skeleton"]').exists()).toBe(true);
    const api = (window as any).__TEST_API__;
    expect(api.getState().currentTime).toBe(0);
    expect(api.getState().activeSentenceId).toBeNull();

    resolveSession(sessionPayload('01'));
    await settle(wrapper);

    // resolve 之後：骨架消失、正文出現
    expect(wrapper.find('[data-testid="session-loading"]').exists()).toBe(false);
    expect(wrapper.find('.fixed-player [data-testid="player-skeleton"]').exists()).toBe(false);
    expect(wrapper.findAll('.sentence').length).toBeGreaterThan(0);
    wrapper.unmount();
  });

  it('V11 失敗態：講次載入失敗給出錯誤與重試，且與 loading 互斥', async () => {
    let failNext = true;
    sessionResponder = (sessionId) => {
      if (failNext) return Promise.reject(new Error('HTTP 500'));
      return sessionPayload(sessionId);
    };

    const wrapper = await mountReader('#session-01', true);
    const error = wrapper.find('[data-testid="session-load-error"]');
    expect(error.exists()).toBe(true);
    expect(error.text()).toContain('載入失敗');
    expect(wrapper.find('[data-testid="session-load-retry"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="session-loading"]').exists()).toBe(false);
    expect((window as any).__TEST_API__.getState().sentenceCount).toBe(0);
    expect(wrapper.findAll('.sentence').length).toBe(0);

    // 重試：錯誤清除並重新載入
    failNext = false;
    await wrapper.find('[data-testid="session-load-retry"]').trigger('click');
    await settle(wrapper);
    expect(wrapper.find('[data-testid="session-load-error"]').exists()).toBe(false);
    expect(wrapper.findAll('.sentence').length).toBeGreaterThan(0);
    wrapper.unmount();
  });

  it('V12 音檔失敗態：音源缺失時正文仍讀得（音檔失敗 ≠ 整頁失敗）', async () => {
    sessionResponder = (sessionId) => sessionPayload(sessionId, { audioUrl: '' });
    const wrapper = await mountReader('#session-01', true);

    expect(wrapper.find('[data-testid="audio-unavailable"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="audio-unavailable"]').text()).toContain('仍可閱讀逐字稿');
    expect(wrapper.find('[data-testid="session-load-error"]').exists()).toBe(false);
    expect((window as any).__TEST_API__.getState().sentenceCount).toBe(2);
    // 音源缺失代表不會有人回報時長，骨架不得卡住
    expect(wrapper.find('.fixed-player [data-testid="player-time-skeleton"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('V13 三態互斥：同一時刻不會同時出現 loading 與 error', async () => {
    const gate = new Promise<SessionPayload>((resolve) => setTimeout(() => resolve(sessionPayload('01')), 60));
    sessionResponder = () => gate;
    const wrapper = await mountReader('#session-01', true);
    const both = (w: any) =>
      w.find('[data-testid="session-loading"]').exists() && w.find('[data-testid="session-load-error"]').exists();
    expect(both(wrapper)).toBe(false);

    sessionResponder = () => Promise.reject(new Error('HTTP 500'));
    await wrapper.find('#next-session-btn').trigger('click');
    await settle(wrapper);
    expect(both(wrapper)).toBe(false);
    expect(wrapper.find('[data-testid="session-load-error"]').exists()).toBe(true);
    wrapper.unmount();
  });

  it('V14 切講清理：換講立即清掉上一講時間、當前句與 URL 的 t／segId', async () => {
    const wrapper = await mountReader('#session-01&t=120', true);
    expect((window as any).__TEST_API__.getState().sentenceCount).toBe(2);

    // 推進到第 2 句，製造「有進度」的狀態
    (window as any).__TEST_API__.tick(15);
    await settle(wrapper);
    expect((window as any).__TEST_API__.getState().activeSentenceId).not.toBeNull();

    let resolveSecond: (payload: SessionPayload) => void = () => {};
    sessionResponder = (sessionId) => new Promise<SessionPayload>((resolve) => { resolveSecond = resolve; });
    const switching = (window as any).__TEST_API__.loadSession('02');
    // loadSession 尚未 resolve（換講進行中）→ 上一講狀態必須已清空
    await flushPromises();
    const state = (window as any).__TEST_API__.getState();
    expect(state.currentTime).toBe(0);
    expect(state.activeSentenceId).toBeNull();
    expect(state.isUserScrolling).toBe(false);
    expect(wrapper.find('.compact-time-readout').text()).toContain('--:--');
    const url = new URL(window.location.href);
    expect(url.searchParams.has('t')).toBe(false);
    expect(url.searchParams.has('segId')).toBe(false);

    resolveSecond(sessionPayload('02'));
    await switching;
    await settle(wrapper);
    expect((window as any).__TEST_API__.getState().sessionId).toBe('02');
    expect(wrapper.findAll('.sentence').length).toBe(2);
    wrapper.unmount();
  });

  it('V15 reload 還原倍速：偏好寫回 store、按鈕文字與音訊元素 playbackRate', async () => {
    saveReaderPreferences({ playbackRate: 1.5 });
    const wrapper = await mountReader('#session-01', true);
    const player = usePlayerStore();
    expect(player.playbackRate).toBe(1.5);
    expect(wrapper.find('#playback-rate-btn').text()).toBe('1.5x');
    const audio = wrapper.find('#audio-element').element as HTMLAudioElement;
    expect(audio.playbackRate).toBe(1.5);
    wrapper.unmount();
  });

  it('V16 reload 還原位置：localStorage 位置在非同步恢復後成為 currentTime', async () => {
    savePlaybackPosition(COURSE_ID, '01', 12);
    const wrapper = await mountReader('#session-01', true);
    await settle(wrapper);
    const state = (window as any).__TEST_API__.getState();
    expect(state.sessionId).toBe('01');
    expect(state.currentTime).toBeCloseTo(12, 1);
    expect(wrapper.find('.compact-time-readout').text()).toContain('0:12');
    wrapper.unmount();
  });

  it('V17 靜音接手 YouTube：onReady 時對 player 呼叫 mute（reload 後不漏套）', async () => {
    const mute = vi.fn();
    const getDuration = vi.fn(() => 600);
    const player = { mute, getDuration, setPlaybackRate: vi.fn(), seekTo: vi.fn(), playVideo: vi.fn(), getCurrentTime: () => 0 };
    let readyCalls = 0;
    // 必須是可被 new 呼叫的 constructor（App 用 new YT.Player(...) 建立），並在建立時觸發 onReady。
    const Player = function PlayerCtor(_id: string, options: any) {
      readyCalls++;
      options?.events?.onReady?.({ target: player });
      return player;
    } as unknown as { new (_id: string, options: any): unknown };
    vi.stubGlobal('YT', { Player });
    courseMediaType = 'video/youtube';
    localStorage.setItem('transcriptions-reader:v1:compact-muted', 'true');
    sessionResponder = () => ({ ...sessionPayload('01'), mediaType: 'video/youtube', youtubeVideoId: 'abc123', audioUrl: '' });
    const wrapper = await mountReader('#session-01', true);
    // YT.Player 初始化走 100ms 輪詢＋100ms 排程，需等到 iframe 掛上並 ready
    await expect
      .poll(() => (wrapper.find('#youtube-iframe').exists() && readyCalls > 0), { timeout: 5000 })
      .toBe(true);
    expect(wrapper.find('#compact-mute-btn').attributes('aria-pressed')).toBe('true');
    expect(mute).toHaveBeenCalled();
    wrapper.unmount();
    vi.unstubAllGlobals();
  });
});
