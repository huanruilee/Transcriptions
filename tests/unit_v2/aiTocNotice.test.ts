import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { shouldShowAiTocNotice } from '../../src/composables/aiTocNotice';
import TOCBottomSheet from '../../src/components/TOCBottomSheet.vue';
import TOCAccordion from '../../src/components/TOCAccordion.vue';
import { useCourseStore } from '../../src/stores/course';

const ai = (reviewStatus?: string, sessionId = '01') => ({
  title: '科判', sessionId, start_time: 10, outlineSource: 'ai-generated', reviewStatus,
});
describe('AI TOC notice', () => {
  it.each([
    [[ai('pending-review')], true],
    [[ai('verified')], false],
    [[{ title: 'canonical', sessionId: '01' }], false],
    [[ai()], true],
    [[ai('verified'), ai('pending-review', '02')], false],
    [[{ title: 'root', children: [ai('verified'), ai()] }], true],
    [[], false],
  ])('aggregates current-session review status %#', (nodes, expected) => {
    expect(shouldShowAiTocNotice(nodes, '01')).toBe(expected);
  });

  it('lists AI children once, shows one notice, and seeks to zero', async () => {
    const nodes = [{ ...ai('pending-review'), title: '講名', children: [
      { ...ai('pending-review'), start_time: 0 },
      { title: '無時間', sessionId: '01' },
    ] }];
    const wrapper = mount(TOCBottomSheet, { props: { tocNodes: nodes, activeSessionId: '01', isOpen: true } });
    expect(wrapper.findAll('.sheet-node-item')).toHaveLength(2);
    expect(wrapper.findAll('[data-testid="ai-toc-notice"]')).toHaveLength(1);
    expect(wrapper.find('.sheet-timestamp-btn').text()).toContain('0:00');
    expect(wrapper.findAll('.sheet-ts-pending')).toHaveLength(1);
    await wrapper.find('.sheet-timestamp-btn').trigger('click');
    expect(wrapper.emitted('seek')).toEqual([['01', 0]]);
    wrapper.unmount();
  });

  it('preserves canonical parent rows and hides verified notices in both drawers', () => {
    for (const component of [TOCBottomSheet, TOCAccordion]) {
      const wrapper = mount(component, { props: {
        tocNodes: [{ ...ai('verified'), children: [ai('verified')] }],
        activeSessionId: '01', isOpen: true,
      } });
      expect(wrapper.find('[data-testid="ai-toc-notice"]').exists()).toBe(false);
      wrapper.unmount();
    }
    const wrapper = mount(TOCBottomSheet, { props: {
      tocNodes: [{ title: 'parent', sessionId: '01', children: [{ title: 'child', sessionId: '01' }] }],
      activeSessionId: '01', isOpen: true,
    } });
    expect(wrapper.findAll('.sheet-node-item')).toHaveLength(2);
    wrapper.unmount();
  });

  it('does not highlight a future accordion node and shows one notice above scope toggle', () => {
    const wrapper = mount(TOCAccordion, { props: { tocNodes: [ai()], activeSessionId: '01', currentTime: 0 } });
    expect(wrapper.find('.toc-current-position').exists()).toBe(false);
    expect(wrapper.findAll('[data-testid="ai-toc-notice"]')).toHaveLength(1);
    expect(wrapper.find('.toc-scope-toggle').element.previousElementSibling?.getAttribute('data-testid')).toBe('ai-toc-notice');
    wrapper.unmount();
  });

  it('highlights the zero-second AI section until the next section starts', async () => {
    const wrapper = mount(TOCAccordion, { props: {
      tocNodes: [
        { ...ai(), id: 'first', title: '首節', start_time: 0 },
        { ...ai(), id: 'second', title: '次節', start_time: 20 },
      ],
      activeSessionId: '01', currentTime: 0,
    } });
    for (const time of [0, 10, 19]) {
      await wrapper.setProps({ currentTime: time });
      expect(wrapper.findAll('.toc-current-position')).toHaveLength(1);
      expect(wrapper.find('.toc-current-position').attributes('data-toc-position-id')).toBe('first');
    }
    await wrapper.setProps({ currentTime: 20 });
    expect(wrapper.find('.toc-current-position').attributes('data-toc-position-id')).toBe('second');
    wrapper.unmount();
  });

  it('keeps canonical zero timestamp placeholders pending and unhighlighted', () => {
    const nodes = [
      { title: '待標註科判', sessionId: '01', timestamp: 0 },
      { title: '已標註科判', sessionId: '01', timestamp: 20 },
    ];
    const accordion = mount(TOCAccordion, { props: {
      tocNodes: nodes, activeSessionId: '01', currentTime: 10,
    } });
    expect(accordion.find('.toc-current-position').exists()).toBe(false);
    accordion.unmount();
    const sheet = mount(TOCBottomSheet, { props: {
      tocNodes: nodes, activeSessionId: '01', isOpen: true,
    } });
    const rows = sheet.findAll('.sheet-node-item');
    expect(rows[0].find('.sheet-ts-pending').text()).toBe('待標註');
    expect(rows[0].find('.sheet-timestamp-btn').exists()).toBe(false);
    expect(rows[1].find('.sheet-timestamp-btn').attributes('data-timestamp')).toBe('20');
    sheet.unmount();
  });

  it('returns no chain before the first AI section', () => {
    setActivePinia(createPinia());
    const store = useCourseStore();
    store.setTOC([{ ...ai(), children: [{ ...ai(), start_time: 20 }] }]);
    expect(store.computeActiveTOCChain(0, '01')).toEqual([]);
  });

  it('skips unrelated ranged sections but preserves cross-session ancestors', () => {
    setActivePinia(createPinia());
    const store = useCourseStore();
    store.setTOC([
      { title: 'other', sessionId: '02', start_time: 0, end_time: 100 },
      { title: 'ancestor', sessionId: '03', start_time: 0, end_time: 100, children: [
        { title: 'other child', sessionId: '04', start_time: 0, end_time: 100 },
        { title: 'current', sessionId: '01', start_time: 5, end_time: 90 },
      ] },
    ]);
    expect(store.computeActiveTOCChain(10, '01').map(n => n.title)).toEqual(['ancestor', 'current']);
  });
});
