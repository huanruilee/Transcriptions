import { it, expect, vi, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import fs from 'node:fs';
import App from '../../src/App.vue';
import { useCourseStore } from '../../src/stores/course';

// Also restore globals when a failure-path drain rejects before its local cleanup finishes.
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

it('does not fetch overlays or write history when a rebuild body resolves after disposal', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const body = deferred<string>();
  const rebuildStarted = deferred<void>();
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
    const url = String(input);
    const file = url.includes('catalog') ? 'courses/catalog.json' : url.replace(/^\//, '');
    if (file.endsWith('lecture_30_verbatim_rebuild.json')) {
      rebuildStarted.resolve();
      return { ok: true, text: () => body.promise } as Response;
    }
    return fs.existsSync(file) && fs.statSync(file).isFile()
      ? new Response(fs.readFileSync(file, 'utf8')) : new Response('{}', { status: 404 });
  });
  window.history.replaceState({}, '', '/?course=shi-liang-lun-er#session-30');
  const wrapper = mount(App, { global: { plugins: [createPinia()] } });
  let unmounted = false;
  const initialLoad = (window as any).__TEST_API__.waitForInitialLoad();
  try {
    await rebuildStarted.promise;
    wrapper.unmount(); unmounted = true;
    const calls = fetchMock.mock.calls.length;
    const history = vi.spyOn(window.history, 'replaceState');
    body.resolve(fs.readFileSync('courses/釋量論第二品/publications/lecture_30_verbatim_rebuild.json', 'utf8'));
    // Cryptographic projection is async; resolve/drain while the fetch mock still owns all requests.
    await initialLoad;
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock.mock.calls).toHaveLength(calls);
    expect(history).not.toHaveBeenCalled();
  } finally {
    if (!unmounted) wrapper.unmount();
    body.resolve('{}');
    await initialLoad;
    await flushPromises();
    await (window as any).happyDOM.abort();
    vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
  }
});

it('a superseded initial rebuild preserves course switching and disposal clears deep-link timers and hash listeners', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const body = deferred<string>();
  const rebuildStarted = deferred<void>();
  const frame = { postMessage: vi.fn() };
  vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue(frame as unknown as Window);
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
    const url = String(input);
    if (url.endsWith('/reader-load-fixture/course.json')) return new Response(JSON.stringify({ sessions: [{ sessionId: 'fresh', title: 'New course', mediaType: 'audio/mp3' }] }));
    if (url.endsWith('/reader-load-fixture/sessions/session_fresh.json')) return new Response(JSON.stringify({ paragraphs: [{ id: 'p1', sentences: [{ id: 'fresh-1', start: 0, end: 1, text: 'New course text.' }] }] }));
    const file = url.includes('catalog') ? 'courses/catalog.json' : url.replace(/^\//, '');
    if (file.endsWith('lecture_30_verbatim_rebuild.json')) {
      rebuildStarted.resolve();
      return { ok: true, text: () => body.promise } as Response;
    }
    return fs.existsSync(file) && fs.statSync(file).isFile()
      ? new Response(fs.readFileSync(file, 'utf8')) : new Response('{}', { status: 404 });
  });
  window.history.replaceState({}, '', '/?course=shi-liang-lun-er&t=99#session-30');
  const pinia = createPinia();
  const wrapper = mount(App, { global: { plugins: [pinia] } });
  let unmounted = false;
  const initialLoad = (window as any).__TEST_API__.waitForInitialLoad();
  try {
    await rebuildStarted.promise;
    const api = (window as any).__TEST_API__;
    await api.loadSession('31');
    const calls = fetchMock.mock.calls.length;
    body.resolve(fs.readFileSync('courses/釋量論第二品/publications/lecture_30_verbatim_rebuild.json', 'utf8'));
    await initialLoad;
    expect(fetchMock.mock.calls).toHaveLength(calls);
    expect(api.getState().sessionId).toBe('31');
    expect(api.getState().currentTime).not.toBe(99);
    const course = useCourseStore(pinia);
    course.catalog.push({ id: 'reader-load-fixture', title: 'Lifecycle fixture', master: '', path: 'courses/reader-load-fixture', mediaType: 'audio/mp3' });
    course.currentCourseId = 'reader-load-fixture';
    await vi.waitFor(() => expect(api.getState().sessionId).toBe('fresh'));
    expect(api.getState().sentenceCount).toBe(1);
    api.tick(10);
    await flushPromises();
    await vi.advanceTimersByTimeAsync(500);
    expect(new URL(window.location.href).searchParams.get('t')).toBe('10');
    const disposedCalls = fetchMock.mock.calls.length;
    wrapper.unmount(); unmounted = true;
    const history = vi.spyOn(window.history, 'replaceState');
    const seeks = frame.postMessage.mock.calls.length;
    window.history.replaceState({}, '', '/?course=shi-liang-lun-er#session-30');
    history.mockClear();
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    api.seek(42);
    await vi.advanceTimersByTimeAsync(1000);
    await flushPromises();
    expect(fetchMock.mock.calls).toHaveLength(disposedCalls);
    expect(history).not.toHaveBeenCalled();
    expect(frame.postMessage.mock.calls).toHaveLength(seeks);
  } finally {
    if (!unmounted) wrapper.unmount();
    body.resolve('{}');
    await initialLoad;
    await flushPromises();
    await (window as any).happyDOM.abort();
    vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
  }
});


it('exposes the exact initial load completion while approval work is controlled and drains it after disposal', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const approvalStarted = deferred<void>();
  const releaseApproval = deferred<void>();
  const digest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle);
  const pending = new Set<Promise<ArrayBuffer>>();
  vi.spyOn(globalThis.crypto.subtle, 'digest').mockImplementation((...args: Parameters<typeof digest>) => {
    const task = (async () => {
      approvalStarted.resolve();
      await releaseApproval.promise;
      return digest(...args);
    })();
    pending.add(task);
    void task.then(() => pending.delete(task), () => pending.delete(task));
    return task;
  });
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
    const url = String(input);
    const file = url.includes('catalog') ? 'courses/catalog.json' : url.replace(/^\//, '');
    return fs.existsSync(file) && fs.statSync(file).isFile()
      ? new Response(fs.readFileSync(file, 'utf8')) : new Response('{}', { status: 404 });
  });
  window.history.replaceState({}, '', '/?course=shi-liang-lun-er#session-30');
  const wrapper = mount(App, { global: { plugins: [createPinia()] } });
  let unmounted = false;
  let completion: Promise<void> | undefined;
  try {
    await approvalStarted.promise;
    const api = (window as any).__TEST_API__;
    // The DOM/source shape is not proof that publication approval and timing have finished.
    expect(api.waitForInitialLoad).toBeTypeOf('function');
    completion = api.waitForInitialLoad();
    let completed = false;
    void completion!.then(() => { completed = true; });
    await flushPromises();
    expect(completed).toBe(false);
    wrapper.unmount(); unmounted = true;
    const calls = fetchMock.mock.calls.length;
    const history = vi.spyOn(window.history, 'replaceState');
    releaseApproval.resolve();
    await completion;
    await flushPromises();
    await vi.advanceTimersByTimeAsync(1000);
    expect(pending.size).toBe(0);
    expect(fetchMock.mock.calls).toHaveLength(calls);
    expect(history).not.toHaveBeenCalled();
    expect(api.getState().sentenceCount).toBe(0);
  } finally {
    if (!unmounted) wrapper.unmount();
    releaseApproval.resolve();
    if (completion) await completion;
    while (pending.size) await Promise.all([...pending]);
    await flushPromises();
    await (window as any).happyDOM.abort();
    vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
  }
});


it('does not begin timing verification when a disposed request releases its body', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const timingBody = deferred<string>();
  const timingStarted = deferred<void>();
  const digest = vi.spyOn(globalThis.crypto.subtle, 'digest');
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
    const url = String(input);
    if (url.endsWith('lecture_30_timing_overlay.json')) {
      return { ok: true, text: () => { timingStarted.resolve(); return timingBody.promise; } } as Response;
    }
    const file = url.includes('catalog') ? 'courses/catalog.json' : url.replace(/^\//, '');
    return fs.existsSync(file) && fs.statSync(file).isFile()
      ? new Response(fs.readFileSync(file, 'utf8')) : new Response('{}', { status: 404 });
  });
  window.history.replaceState({}, '', '/?course=shi-liang-lun-er#session-30');
  const wrapper = mount(App, { global: { plugins: [createPinia()] } });
  let unmounted = false;
  const api = (window as any).__TEST_API__;
  const completion = api.waitForInitialLoad?.();
  try {
    await timingStarted.promise;
    wrapper.unmount(); unmounted = true;
    const digestCalls = digest.mock.calls.length;
    const fetchCalls = fetchMock.mock.calls.length;
    timingBody.resolve(fs.readFileSync('courses/釋量論第二品/publications/lecture_30_timing_overlay.json', 'utf8'));
    if (completion) await completion;
    // Baseline has no completion task, so explicitly let its native verification finish.
    else for (let i = 0; i < 30; i++) await flushPromises();
    expect(digest.mock.calls).toHaveLength(digestCalls);
    expect(fetchMock.mock.calls).toHaveLength(fetchCalls);
  } finally {
    if (!unmounted) wrapper.unmount();
    timingBody.resolve('{}');
    if (completion) await completion;
    await flushPromises();
    await (window as any).happyDOM.abort();
    vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
  }
});
