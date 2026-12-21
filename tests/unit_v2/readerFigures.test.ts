import { it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import fs from 'node:fs';
import App from '../../src/App.vue';
import { useCourseStore } from '../../src/stores/course';
const root = 'courses/三主要道/';
const source = JSON.parse(fs.readFileSync(root + 'sessions/session_26.json', 'utf8'));
const figure = { id: 'test-figure', image: 'figures/session_26/fig-26-001.webp', width: 1280, height: 720, caption: '第26講課程架構投影片', videoTimeSec: 31.61, transcriptTimeSec: 10.81, source: { videoId: 'HAiJ0WAWB_s', label: '來源：YouTube 如來法性影音頻道 第26講' }, frameSha256: 'a'.repeat(64) };
function fixture() {
 const data = structuredClone(source);
 for (const paragraph of data.paragraphs) for (const sentence of paragraph.sentences) delete sentence.figures;
 return data;
}
async function reader(data: any) {
 setActivePinia(createPinia());
 window.history.replaceState({}, '', '/?course=san-zhu-yao-dao#session-26');
 const mock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
  const file = String(input).replace(/^\//, '');
  if (file === root + 'sessions/session_26.json') return new Response(JSON.stringify(data));
  if (fs.existsSync(file) && fs.statSync(file).isFile()) return new Response(fs.readFileSync(file, 'utf8'));
  return new Response('{}', { status: 404 });
 });
 const wrapper = mount(App);
 await flushPromises();
 await vi.waitFor(() => expect(wrapper.findAll('.paragraph-block > .sentence').length).toBeGreaterThan(0));
 return { wrapper, cleanup() { wrapper.unmount(); mock.mockRestore(); } };
}
it('renders multiple figures immediately after their sentence, with accessible images and video source timestamps', async () => {
 const data = fixture();
 data.paragraphs[0].sentences[0].figures = [figure, { ...figure, id: 'second-figure' }];
 const { wrapper, cleanup } = await reader(data);
 try {
  const sentence = wrapper.find('.paragraph-block > .sentence').element;
  expect(sentence.nextElementSibling?.tagName).toBe('FIGURE');
  expect(sentence.nextElementSibling?.nextElementSibling?.tagName).toBe('FIGURE');
  const image = wrapper.find('figure img');
  expect(image.attributes()).toMatchObject({ src: '/courses/三主要道/figures/session_26/fig-26-001.webp', width: '1280', height: '720', loading: 'lazy', decoding: 'async', alt: figure.caption });
  const link = wrapper.find('figure a');
  expect(link.attributes()).toMatchObject({ href: 'https://www.youtube.com/watch?v=HAiJ0WAWB_s&t=31s', target: '_blank', rel: 'noopener noreferrer' });
  expect(link.text()).toContain('00:31');
  expect(wrapper.find('figure').text()).toContain('版權屬原作者，此處僅自學參考用，禁止轉載。');
  const expected = source.paragraphs.flatMap((p: any) => p.sentences);
  expect(wrapper.findAll('.paragraph-block > .sentence').map(s => s.attributes('id'))).toEqual(expected.map((s: any) => s.id));
  const frame = wrapper.find('#youtube-iframe').attributes('src');
  await link.trigger('click');
  expect(wrapper.find('#youtube-iframe').attributes('src')).toBe(frame);
 } finally { cleanup(); }
});
it('keeps invalid figure metadata inert without hiding the transcript', async () => {
 const data = fixture();
 data.paragraphs[0].sentences[0].figures = [null, {}, ...['../x.webp','figures/../x.webp','figures/%2e%2e/x.webp','https://evil/x.webp','//evil/x.webp','javascript:alert(1)','figures/\\evil.webp','figures/x.webp?x=1','figures/x.svg'].map(image => ({...figure, image})), {...figure, source: {videoId:'bad&x=1', label:'source'}}, {...figure, width:0}, {...figure, videoTimeSec: -1}, {...figure, caption: ''}];
 const { wrapper, cleanup } = await reader(data);
 try { expect(wrapper.findAll('figure')).toHaveLength(0); } finally { cleanup(); }
});
it('shows a broken image fallback while preserving caption and source', async () => {
 const data = fixture(); data.paragraphs[0].sentences[0].figures = [figure];
 const { wrapper, cleanup } = await reader(data);
 try {
  await wrapper.find('figure img').trigger('error');
  expect(wrapper.find('figure img').exists()).toBe(false);
  expect(wrapper.find('figure').text()).toContain('圖片暫時無法載入');
  expect(wrapper.find('figure a').exists()).toBe(true);
 } finally { cleanup(); }
});
it('removes figures when switching to a session without figures', async () => {
 const data = fixture(); data.paragraphs[0].sentences[0].figures = [figure];
 const { wrapper, cleanup } = await reader(data);
 try {
  expect(wrapper.findAll('figure')).toHaveLength(1);
  await wrapper.find('#prev-session-btn').trigger('click');
  await flushPromises();
  await vi.waitFor(() => expect(wrapper.findAll('figure')).toHaveLength(0));
  expect(useCourseStore().currentCourseId).toBe('san-zhu-yao-dao');
 } finally { cleanup(); }
});
it('retains 17 complete pages at the supplied anchors, including the final beyond-audio frame', () => {
 const figures = source.paragraphs.flatMap((p: any) => p.sentences.flatMap((s: any) => (s.figures || []).map((f: any) => ({...f, sentenceId:s.id}))));
 expect(figures).toHaveLength(17);
 expect(figures.filter((f: any) => f.sentenceId === 'seg-0002')).toHaveLength(2);
 expect(figures.some((f: any) => f.id === 'fig-26-015')).toBe(false);
 expect(figures.find((f: any) => f.id === 'fig-26-006')).toMatchObject({sentenceId:'seg-0013',videoTimeSec:780});
 expect(figures.find((f: any) => f.id === 'fig-26-008')).toMatchObject({sentenceId:'seg-0036',videoTimeSec:1260});
 expect(figures.find((f: any) => f.id === 'fig-26-016')).toMatchObject({sentenceId:'seg-0113',videoTimeSec:2235});
 expect(figures.at(-1)).toMatchObject({sentenceId:'seg-0129', videoTimeSec:2460, transcriptTimeSec:2439.2});
 for (const f of figures) {
  expect(f.videoTimeSec - f.transcriptTimeSec).toBeCloseTo(20.8);
  expect(f.source.videoId).toBe('HAiJ0WAWB_s');
  expect(f.frameSha256).toMatch(/^[a-f0-9]{64}$/);
  expect(fs.existsSync(root + f.image)).toBe(true);
 }
});

it('renders the 17 complete figures in sentence order with no gallery or lost text', async () => {
 const { wrapper, cleanup } = await reader(source);
 try {
  expect(wrapper.findAll('.paragraph-block > figure')).toHaveLength(17);
  expect(wrapper.findAll('.sentence figure')).toHaveLength(0);
  for (const paragraph of source.paragraphs) for (const sentence of paragraph.sentences) {
   const span = wrapper.find(`.paragraph-block > .sentence[id="${sentence.id}"]`);
   expect(span.text()).toContain(sentence.text);
   let sibling = span.element.nextElementSibling;
   for (const f of sentence.figures || []) {
    expect(sibling?.getAttribute('data-figure-id')).toBe(f.id);
    sibling = sibling?.nextElementSibling || null;
   }
  }
  expect(wrapper.find('figure[data-figure-id="fig-26-018"] a').attributes('href')).toBe('https://www.youtube.com/watch?v=HAiJ0WAWB_s&t=2460s');
 } finally { cleanup(); }
});
