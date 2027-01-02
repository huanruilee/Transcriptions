import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ReaderNotice from '../../src/components/ReaderNotice.vue';

let height = 90;
let resize: () => void;
let disconnect: ReturnType<typeof vi.fn>;
beforeEach(() => {
  height = 90;
  disconnect = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect = disconnect;
  });
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => height);
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({ lineHeight: '20px', getPropertyValue: () => '' } as unknown as CSSStyleDeclaration);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('collapses long notices, toggles accessibly, and preserves text and review link', async () => {
  const wrapper = mount(ReaderNotice, { props: { notice: '完整待核清單', reviewUrl: '/review' } });
  await nextTick();
  const button = wrapper.get('button');
  expect(button.text()).toBe('展開');
  expect(button.attributes('aria-expanded')).toBe('false');
  expect(wrapper.get('.reader-notice-text').classes()).toContain('is-collapsed');
  expect(button.attributes('aria-controls')).toBe(wrapper.get('.reader-notice-text').attributes('id'));
  expect(wrapper.get('a').attributes('tabindex')).toBe('-1');
  await button.trigger('click');
  expect(button.text()).toBe('收合');
  expect(button.attributes('aria-expanded')).toBe('true');
  expect(wrapper.get('a').attributes('href')).toBe('/review');
  expect(wrapper.get('a').attributes('tabindex')).toBeUndefined();
  expect(wrapper.text()).toContain('閱讀提醒：完整待核清單');
  await button.trigger('click');
  expect(button.attributes('aria-expanded')).toBe('false');
  wrapper.unmount();
  expect(disconnect).toHaveBeenCalled();
});

it('hides the control at two lines and remeasures when width changes', async () => {
  height = 40;
  const wrapper = mount(ReaderNotice, { props: { notice: '短提醒' } });
  await nextTick();
  expect(wrapper.find('button').exists()).toBe(false);
  height = 60;
  resize();
  await nextTick();
  expect(wrapper.get('button').attributes('aria-expanded')).toBe('false');
  height = 20;
  resize();
  await nextTick();
  expect(wrapper.find('button').exists()).toBe(false);
  wrapper.unmount();
});

it('resets expansion and measures new session content', async () => {
  const wrapper = mount(ReaderNotice, { props: { notice: '第一講' } });
  await nextTick();
  await wrapper.get('button').trigger('click');
  await wrapper.setProps({ notice: '第二講' });
  await nextTick();
  expect(wrapper.get('button').attributes('aria-expanded')).toBe('false');
  height = 20;
  await wrapper.setProps({ notice: '短提醒', reviewUrl: '/new' });
  await nextTick();
  expect(wrapper.find('button').exists()).toBe(false);
  wrapper.unmount();
});

it('measures against the effective CSS line clamp (--notice-lines) so a two-line notice on mobile still offers 展開', async () => {
  height = 60;
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({
    lineHeight: '20px',
    getPropertyValue: (name: string) => (name === '--notice-lines' ? '1' : ''),
  } as unknown as CSSStyleDeclaration);
  const wrapper = mount(ReaderNotice, { props: { notice: '手機窄視口下會換成兩行的閱讀提醒' } });
  await nextTick();
  expect(wrapper.get('button').attributes('aria-expanded')).toBe('false');
  wrapper.unmount();
});
