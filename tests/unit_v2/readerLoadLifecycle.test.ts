import { it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import fs from 'node:fs';
import App from '../../src/App.vue';
import { useCourseStore } from '../../src/stores/course';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

it('does not fetch overlays or write history when a rebuild body resolves after disposal', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const body = deferred<string>();
  let released = false;
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
    const url = String(input);
    const file = url.includes('catalog') ? 'courses/catalog.json' : url.replace(/^\//, '');
    if (file.endsWith('lecture_30_verbatim_rebuild.json')) {
      released = true;
      return { ok: true, text: () => body.promise } as Response;
    }
    return fs.existsSync(file) && fs.statSync(file).isFile()
      ? new Response(fs.readFileSync(file, 'utf8')) : new Response('{}', { status: 404 });
  });
  window.history.replaceState({}, '', '/?course=shi-liang-lun-er#session-30');
  const wrapper = mount(App, { global: { plugins: [createPinia()] } });
  let unmounted = false;
  try {
    for (let i = 0; i < 20 && !released; i++) await flushPromises();
    expect(released).toBe(true);
    wrapper.unmount(); unmounted = true;
    const calls = fetchMock.mock.calls.length;
    const history = vi.spyOn(window.history, 'replaceState');
    body.resolve(fs.readFileSync('courses/釋量論第二品/publications/lecture_30_verbatim_rebuild.json', 'utf8'));
    // Cryptographic projection is async; resolve/drain while the fetch mock still owns all requests.
    for (let i = 0; i < 30; i++) await flushPromises();
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock.mock.calls).toHaveLength(calls);
    expect(history).not.toHaveBeenCalled();
  } finally {
    if (!unmounted) wrapper.unmount();
    body.resolve('{}');
    await flushPromises();
    await (window as any).happyDOM.abort();
    vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
  }
});

it('a superseded initial rebuild preserves course switching and disposal clears deep-link timers and hash listeners', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const body = deferred<string>();
  let released = false;
  const frame = { postMessage: vi.fn() };
  vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue(frame as unknown as Window);
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
    const url = String(input);
    if (url.endsWith('/reader-load-fixture/course.json')) return new Response(JSON.stringify({ sessions: [{ sessionId: 'fresh', title: 'New course', mediaType: 'audio/mp3' }] }));
    if (url.endsWith('/reader-load-fixture/sessions/session_fresh.json')) return new Response(JSON.stringify({ paragraphs: [{ id: 'p1', sentences: [{ id: 'fresh-1', start: 0, end: 1, text: 'New course text.' }] }] }));
    const file = url.includes('catalog') ? 'courses/catalog.json' : url.replace(/^\//, '');
    if (file.endsWith('lecture_30_verbatim_rebuild.json')) {
      released = true;
      return { ok: true, text: () => body.promise } as Response;
    }
    return fs.existsSync(file) && fs.statSync(file).isFile()
      ? new Response(fs.readFileSync(file, 'utf8')) : new Response('{}', { status: 404 });
  });
  window.history.replaceState({}, '', '/?course=shi-liang-lun-er&t=99#session-30');
  const pinia = createPinia();
  const wrapper = mount(App, { global: { plugins: [pinia] } });
  let unmounted = false;
  try {
    for (let i = 0; i < 20 && !released; i++) await flushPromises();
    expect(released).toBe(true);
    const api = (window as any).__TEST_API__;
    await api.loadSession('31');
    const calls = fetchMock.mock.calls.length;
    body.resolve(fs.readFileSync('courses/釋量論第二品/publications/lecture_30_verbatim_rebuild.json', 'utf8'));
    for (let i = 0; i < 30; i++) await flushPromises();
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
    await flushPromises();
    await (window as any).happyDOM.abort();
    vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
  }
});
