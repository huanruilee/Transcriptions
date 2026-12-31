import {describe, it, expect, beforeEach, afterEach} from 'vitest';
import fs from 'node:fs';
import {setActivePinia, createPinia} from 'pinia';
import {useUIStore} from '../../src/stores/ui';
import {
  PURE_READING_MODE_KEY,
  applyPureReadingBodyFlag,
  captureReadingAnchor,
  loadPureReadingMode,
  restoreReadingAnchor,
  restoreReadingAnchorStably,
  savePureReadingMode,
} from '../../src/utils/pureReadingMode';

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
}

describe('純閱讀模式：狀態持久化', () => {
  it('使用獨立 key，不污染既有 transcriptions-reader:v1', () => {
    expect(PURE_READING_MODE_KEY).toBe('szyd-pure-reading-v1');
    const storage = fakeStorage();
    storage.setItem('transcriptions-reader:v1', '{"version":1,"preferences":{"theme":"sepia"}}');
    savePureReadingMode(true, storage);
    expect(storage.map.get('transcriptions-reader:v1')).toBe('{"version":1,"preferences":{"theme":"sepia"}}');
    expect(storage.map.get(PURE_READING_MODE_KEY)).toBe('true');
    expect(loadPureReadingMode(storage)).toBe(true);
  });

  it('預設 false；寫入 false 也能讀回 false', () => {
    const storage = fakeStorage();
    expect(loadPureReadingMode(storage)).toBe(false);
    savePureReadingMode(false, storage);
    expect(storage.map.get(PURE_READING_MODE_KEY)).toBe('false');
    expect(loadPureReadingMode(storage)).toBe(false);
  });

  it('壞值不視為 true，且不拋錯', () => {
    const storage = fakeStorage();
    storage.setItem(PURE_READING_MODE_KEY, 'TRUE');
    expect(loadPureReadingMode(storage)).toBe(false);
    const broken = {
      getItem: () => { throw new Error('boom'); },
      setItem: () => { throw new Error('boom'); },
      removeItem: () => { throw new Error('boom'); },
    };
    expect(loadPureReadingMode(broken)).toBe(false);
    expect(savePureReadingMode(true, broken)).toBe(false);
  });

  it('storage 傳 null 時回退到全域 localStorage（不拋）', () => {
    localStorage.clear();
    expect(loadPureReadingMode(null)).toBe(false);
    expect(savePureReadingMode(true, null)).toBe(true);
    expect(localStorage.getItem(PURE_READING_MODE_KEY)).toBe('true');
    localStorage.clear();
  });
});

describe('純閱讀模式：body 屬性開關', () => {
  beforeEach(() => { document.body.removeAttribute('data-pure-reading'); });
  afterEach(() => { document.body.removeAttribute('data-pure-reading'); });

  it('設定與移除 data-pure-reading', () => {
    applyPureReadingBodyFlag(true);
    expect(document.body.getAttribute('data-pure-reading')).toBe('true');
    applyPureReadingBodyFlag(false);
    expect(document.body.hasAttribute('data-pure-reading')).toBe(false);
  });

  it('body 不存在時不拋錯', () => {
    expect(() => applyPureReadingBodyFlag(true, {body: null})).not.toThrow();
    expect(() => applyPureReadingBodyFlag(true, null)).not.toThrow();
  });
});

describe('純閱讀模式：ui store', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
  });

  it('切換會寫入 localStorage 並回傳新狀態', () => {
    const ui = useUIStore();
    expect(ui.pureReadingMode).toBe(false);
    expect(ui.togglePureReadingMode()).toBe(true);
    expect(ui.pureReadingMode).toBe(true);
    expect(localStorage.getItem(PURE_READING_MODE_KEY)).toBe('true');
    expect(ui.togglePureReadingMode()).toBe(false);
    expect(localStorage.getItem(PURE_READING_MODE_KEY)).toBe('false');
  });

  it('setPureReadingMode(false) 也會寫回 false（供退出純閱讀持久化）', () => {
    const ui = useUIStore();
    ui.setPureReadingMode(true);
    ui.setPureReadingMode(false);
    expect(localStorage.getItem(PURE_READING_MODE_KEY)).toBe('false');
  });
});

describe('純閱讀模式：視口錨點擷取／還原', () => {
  it('還原同一段落相對視口位置', () => {
    const el = {
      id: 'seg-0001',
      getBoundingClientRect: () => ({top: 40, bottom: 200}),
    };
    const doc = {
      querySelectorAll: () => [el],
      getElementById: (id: string) => (id === 'seg-0001' ? el : null),
    };
    const scrolled: number[] = [];
    const win = {scrollY: 900, scrollBy: (_x: number, y: number) => { scrolled.push(y); }};
    const anchor = captureReadingAnchor(win as any, doc as any);
    expect(anchor.id).toBe('seg-0001');
    expect(anchor.offset).toBe(40);
    expect(anchor.scrollY).toBe(900);
    // 版面變動後段落相對視口上移 120px（top 40 → -80）→ 往回捲 -120px 讓它回到 top=40
    el.getBoundingClientRect = () => ({top: -80, bottom: 80});
    restoreReadingAnchor(anchor, win as any, doc as any);
    expect(scrolled).toEqual([-120]);
  });

  it('錨點取跨過視口上緣的最後一段（top<=0 且 bottom>0），不是第一個可見段落', () => {
    // 三段：A 已完全在視口上（bottom<=0）、B 跨過視口上緣、C 在視口下方
    const a = {id: 'p-1', getBoundingClientRect: () => ({top: -900, bottom: -100})};
    const b = {id: 'p-2', getBoundingClientRect: () => ({top: -120, bottom: 300})};
    const c = {id: 'p-3', getBoundingClientRect: () => ({top: 320, bottom: 700})};
    const doc = {
      querySelectorAll: () => [a, b, c],
      getElementById: (id: string) => ({getBoundingClientRect: () => ({top: 0, bottom: 1})}),
    };
    const anchor = captureReadingAnchor({scrollY: 500} as any, doc as any);
    expect(anchor.id).toBe('p-2');
    expect(anchor.offset).toBe(-120);
  });

  it('找不到段落時退回 scrollY', () => {
    const doc = {querySelectorAll: () => [], getElementById: () => null};
    const calls: number[] = [];
    const win = {scrollY: 1234, scrollTo: (_x: number, y: number) => { calls.push(y); }};
    const anchor = captureReadingAnchor(win as any, doc as any);
    expect(anchor.id).toBeNull();
    restoreReadingAnchor(anchor, win as any, doc as any);
    expect(calls).toEqual([1234]);
  });

  it('anchor 為 null 或環境缺少捲動 API 時不拋錯', () => {
    expect(() => restoreReadingAnchor(null)).not.toThrow();
    expect(() => restoreReadingAnchor({id: 'x', offset: 0, scrollY: 0}, {} as any, {} as any)).not.toThrow();
  });
});

describe('純閱讀模式：DOM 契約', () => {
  const appSource = fs.readFileSync('src/App.vue', 'utf8');
  const indexHtml = fs.readFileSync('index.html', 'utf8');
  const pureCss = fs.readFileSync('src/styles/pureReading.css', 'utf8');

  it('App.vue 提供純閱讀切換鈕與工具列', () => {
    expect(appSource).toContain('data-testid="pure-reading-toggle"');
    expect(appSource).toContain('PureReadingToolbar');
    expect(appSource).toContain("'pure-reading': uiStore.pureReadingMode");
    expect(appSource).toContain('togglePureReadingMode');
  });

  it('純閱讀暫停校核模式（不丟草稿）且手機控制列可換行（codex P2）', () => {
    expect(appSource).toContain('proofreadSuspendedByPureReading');
    expect(appSource).toContain('pureReadingAnchorCancel');
    expect(appSource).toContain('markProgrammaticScroll(3200)');
    expect(appSource).toContain('freezeAutoScroll(3200)');
    const mobileSource = fs.readFileSync('src/components/MobileReaderControls.vue', 'utf8');
    expect(mobileSource).toMatch(/\.mobile-reader-controls\s*\{[^}]*flex-wrap:\s*wrap/);
  });

  it('防白閃 script 位於 body 開 tag 之後且讀新 key', () => {
    const bodyIndex = indexHtml.indexOf('<body');
    const scriptIndex = indexHtml.indexOf('szyd-pure-reading-v1');
    expect(bodyIndex).toBeGreaterThan(-1);
    expect(scriptIndex).toBeGreaterThan(bodyIndex);
    expect(indexHtml).toContain("document.body.setAttribute('data-pure-reading', 'true')");
  });

  it('純閱讀 CSS 以 body[data-pure-reading="true"] 為前綴且無硬編碼色', () => {
    expect(pureCss).toContain('body[data-pure-reading="true"]');
    expect(pureCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});

describe('純閱讀模式：錨點校正的 listener 清理（codex P2）', () => {
  function fakeWindow() {
    const listeners = new Map<string, Set<() => void>>();
    const win = {
      scrollY: 0,
      scrollBy: () => {},
      addEventListener: (type: string, fn: () => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: () => void) => {
        listeners.get(type)?.delete(fn);
      },
    };
    const total = () => [...listeners.values()].reduce((n, set) => n + set.size, 0);
    return {win, listeners, total};
  }

  function withFakeRaf(run: (flush: () => void) => void) {
    const original = {raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame};
    let queue: Array<{id: number; fn: FrameRequestCallback}> = [];
    let nextId = 1;
    (globalThis as any).requestAnimationFrame = (fn: FrameRequestCallback) => {
      const id = nextId++;
      queue.push({id, fn});
      return id;
    };
    (globalThis as any).cancelAnimationFrame = (id: number) => {
      queue = queue.filter((entry) => entry.id !== id);
    };
    const flush = () => {
      const pending = queue;
      queue = [];
      for (const entry of pending) entry.fn(0);
    };
    try {
      run(flush);
    } finally {
      (globalThis as any).requestAnimationFrame = original.raf;
      (globalThis as any).cancelAnimationFrame = original.caf;
    }
  }

  it('使用者捲動（wheel）後三個 listener 全部移除', () => {
    withFakeRaf(() => {
      const {win, listeners, total} = fakeWindow();
      restoreReadingAnchorStably({id: null, offset: 0, scrollY: 0}, win, null, 3000);
      expect(total()).toBe(3);
      expect(listeners.get('wheel')!.size).toBe(1);
      for (const fn of listeners.get('wheel')!) fn();
      expect(total()).toBe(0);
    });
  });

  it('逾時收斂後三個 listener 全部移除', () => {
    withFakeRaf((flush) => {
      const {win, total} = fakeWindow();
      const realNow = Date.now;
      let now = 1_000_000;
      Date.now = () => now;
      try {
        restoreReadingAnchorStably({id: null, offset: 0, scrollY: 0}, win, null, 100);
        expect(total()).toBe(3);
        flush();
        expect(total()).toBe(3);
        now += 1000;
        flush();
        expect(total()).toBe(0);
      } finally {
        Date.now = realNow;
      }
    });
  });

  it('重複呼叫後取消前一次，不會累積 listener', () => {
    withFakeRaf(() => {
      const {win, total} = fakeWindow();
      const anchor = {id: null, offset: 0, scrollY: 0};
      const first = restoreReadingAnchorStably(anchor, win, null, 3000);
      expect(total()).toBe(3);
      first();
      expect(total()).toBe(0);
      restoreReadingAnchorStably(anchor, win, null, 3000);
      expect(total()).toBe(3);
    });
  });
});
