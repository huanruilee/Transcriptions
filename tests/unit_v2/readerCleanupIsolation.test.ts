import { afterEach, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import App from '../../src/App.vue';
import { usePlayerStore } from '../../src/stores/player';
import { readerTestCleanup } from './helpers/readerTestCleanup';

let activeCleanup: (() => Promise<void>) | undefined;
let releasePending: (() => void) | undefined;
afterEach(async () => {
  releasePending?.();
  try { await activeCleanup?.(); } finally {
    activeCleanup = undefined;
    releasePending = undefined;
    vi.useRealTimers();
  }
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

it('drains a cancelled mount once and its late cleanup cannot restore a successor transport', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const rebuildText = fs.readFileSync('courses/釋量論第二品/publications/lecture_30_verbatim_rebuild.json', 'utf8');
  const body = deferred<string>();
  const started = deferred<void>();
  releasePending = () => body.resolve(rebuildText);
  const scopes: Array<{ cleanup: () => Promise<void>; restores: () => number }> = [];

  function makeScope(holdRebuild: boolean) {
    const settings = (window as any).happyDOM.settings;
    const original = {
      enableIframePageLoading: settings.enableIframePageLoading,
      disableJavaScriptFileLoading: settings.disableJavaScriptFileLoading,
      handleDisabledFileLoadingAsSuccess: settings.handleDisabledFileLoadingAsSuccess,
    };
    let wrapper: ReturnType<typeof mount> | undefined;
    let initialLoad: Promise<void> | undefined;
    let restoreCount = 0;
    const cleanup = readerTestCleanup(
      () => { wrapper?.unmount(); },
      async () => {
        await initialLoad;
        await flushPromises();
        await (window as any).happyDOM.abort();
        await flushPromises();
      },
      () => {
        restoreCount++;
        vi.clearAllTimers();
        vi.restoreAllMocks();
        Object.assign(settings, original);
      },
    );
    activeCleanup = cleanup;
    scopes.push({ cleanup, restores: () => restoreCount });
    settings.enableIframePageLoading = false;
    settings.disableJavaScriptFileLoading = true;
    settings.handleDisabledFileLoadingAsSuccess = true;
    vi.spyOn(globalThis.crypto.subtle, 'digest').mockImplementation(async (algorithm, input) => {
      const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
      if (name.toUpperCase() !== 'SHA-256') throw new Error(`Unsupported isolation digest: ${name}`);
      const bytes = ArrayBuffer.isView(input)
        ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
        : new Uint8Array(input);
      return Uint8Array.from(createHash('sha256').update(bytes).digest()).buffer;
    });
    const frame = { postMessage: vi.fn() };
    vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue(frame as unknown as Window);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
      const url = String(input);
      const file = url.includes('catalog') ? 'courses/catalog.json' : url.replace(/^\//, '');
      if (holdRebuild && file.endsWith('lecture_30_verbatim_rebuild.json')) {
        return { ok: true, text: () => { started.resolve(); return body.promise; } } as Response;
      }
      return fs.existsSync(file) && fs.statSync(file).isFile()
        ? new Response(fs.readFileSync(file, 'utf8')) : new Response('{}', { status: 404 });
    });
    window.history.replaceState({}, '', '/?course=shi-liang-lun-er#session-30');
    const pinia = createPinia();
    wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } });
    const api = (window as any).__TEST_API__;
    initialLoad = api.waitForInitialLoad();
    return { cleanup, initialLoad, api, fetchMock, frame, player: usePlayerStore(pinia), wrapper, restores: () => restoreCount };
  }

  try {
    const first = makeScope(true);
    await started.promise;
    const history = vi.spyOn(window.history, 'replaceState');
    const disposed = first.cleanup();
    const fetchCount = first.fetchMock.mock.calls.length;
    const seekCount = first.frame.postMessage.mock.calls.length;
    history.mockClear();
    expect(first.restores()).toBe(0);
    await flushPromises();
    expect(first.restores()).toBe(0);
    body.resolve(rebuildText);
    await disposed;
    expect(first.restores()).toBe(1);
    expect(first.fetchMock.mock.calls).toHaveLength(fetchCount);
    expect(history).not.toHaveBeenCalled();
    expect(first.frame.postMessage.mock.calls).toHaveLength(seekCount);
    expect(first.api.getState().sentenceCount).toBe(0);

    const second = makeScope(false);
    await second.initialLoad;
    await flushPromises();
    expect(second.player.sentences[0]?.id).toBe('sent-1');
    expect(second.player.sentences[0]?.start_time).toBe(19.332124999999998);
    const successorFetch = globalThis.fetch;
    const staleCleanup = first.cleanup();
    await staleCleanup;
    expect(globalThis.fetch).toBe(successorFetch);
    expect(staleCleanup).toBe(disposed);
    expect(first.restores()).toBe(1);
    expect(globalThis.fetch).toBe(second.fetchMock);
    expect(vi.isMockFunction(globalThis.fetch)).toBe(true);
    const before = second.fetchMock.mock.calls.length;
    await second.api.loadSession('30');
    await flushPromises();
    expect(second.fetchMock.mock.calls.length).toBeGreaterThan(before);
    expect(second.player.sentences[0]?.start_time).toBe(19.332124999999998);
    await second.wrapper.find('.sentence[id="sent-1"]').trigger('click');
    const seeks = second.frame.postMessage.mock.calls.map(([value]) => typeof value === 'string' ? JSON.parse(value) : value)
      .filter(value => value?.func === 'seekTo');
    expect(seeks.at(-1)?.args).toEqual([19.332124999999998, true]);
    await second.cleanup();
    expect(second.restores()).toBe(1);
  } finally {
    body.resolve(rebuildText);
    // Reverse ownership order; stale cleanup must be inert after successor restore.
    for (const scope of [...scopes].reverse()) await scope.cleanup();
  }
});
