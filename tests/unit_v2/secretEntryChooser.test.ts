import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import App from '../../src/App.vue';
import { SECRET_ENTRY_HASH, SECRET_ENTRY_STORAGE_KEY } from '../../src/utils/secretEntry';

let wrapper: any;

beforeEach(() => {
  setActivePinia(createPinia());
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    ok: true,
    json: async () =>
      url.includes('/sessions/')
        ? { paragraphs: [{ id: 'p', sentences: [{ id: 's', start: 1, end: 2, text: 'Opening' }] }] }
        : { sessions: [{ sessionId: '01', title: 'Lesson 01' }] },
  })));
});

afterEach(() => {
  wrapper?.unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('首頁暗語入口 UI', () => {
  it('未解鎖：顯示 8 門公開課程與暗語輸入，文案不宣稱密碼保護', async () => {
    wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    expect(wrapper.find('#course-chooser').exists()).toBe(true);
    expect(wrapper.findAll('.course-choice')).toHaveLength(8);
    expect(wrapper.find('[data-testid="secret-entry-input"]').exists()).toBe(true);
    const note = wrapper.find('.chooser-secret-note').text();
    expect(note).toContain('不是密碼保護');
    expect(wrapper.find('#course-chooser').text()).not.toMatch(/密碼保護(?!；)/);
  });

  it('輸入錯誤暗語：提示不符、不寫入 localStorage、仍為 8 門', async () => {
    wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    await wrapper.find('[data-testid="secret-entry-input"]').setValue('definitely-wrong');
    await wrapper.find('form.chooser-secret-form').trigger('submit');
    await flushPromises();
    expect(wrapper.find('[data-testid="secret-entry-error"]').text()).toContain('暗語不符');
    expect(window.localStorage.getItem(SECRET_ENTRY_STORAGE_KEY)).toBeNull();
    expect(wrapper.findAll('.course-choice')).toHaveLength(8);
  });

  it('已記住暗語的裝置：首頁顯示 10 門（含兩門隱藏講次），清除後回到 8 門並移除 localStorage', async () => {
    window.localStorage.setItem(SECRET_ENTRY_STORAGE_KEY, SECRET_ENTRY_HASH);
    window.localStorage.setItem(
      'szyd-recent-courses',
      JSON.stringify(['cs-31a390d2b7f08ec2edb01da1b97e4b314d997111', 'si-fa-yin']),
    );
    wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    expect(wrapper.findAll('.course-choice')).toHaveLength(10);
    const text = wrapper.find('#course-chooser').text();
    expect(text).toContain('朝聖前行課程');
    expect(text).toContain('20261129-朝聖正行開示');
    expect(wrapper.find('[data-testid="secret-entry-unlocked"]').text()).toContain('2 門');

    await wrapper.find('[data-testid="secret-entry-clear"]').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('.course-choice')).toHaveLength(8);
    expect(window.localStorage.getItem(SECRET_ENTRY_STORAGE_KEY)).toBeNull();
    expect(wrapper.find('[data-testid="secret-entry-input"]').exists()).toBe(true);
    // 清除後隱藏講次不該繼續佔用最近觀看名額
    expect(JSON.parse(window.localStorage.getItem('szyd-recent-courses') || '[]')).toEqual(['si-fa-yin']);
  });
});
