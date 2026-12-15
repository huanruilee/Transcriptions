import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import fs from 'node:fs';
import App from '../../src/App.vue';
import SessionLoadError from '../../src/components/SessionLoadError.vue';
import TrustStatusLabel from '../../src/components/TrustStatusLabel.vue';
import CopyrightNotice from '../../src/components/CopyrightNotice.vue';
import MobileReaderControls from '../../src/components/MobileReaderControls.vue';
import ReviewRatingModal from '../../src/components/ReviewRatingModal.vue';

const read = (path: string) => fs.readFileSync(path, 'utf8');

describe('UX Stage 1 trust safeguards', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('load error is persistent, announced, and retryable', async () => {
    const wrapper = mount(SessionLoadError, {
      props: { message: '第 01 堂載入失敗，未顯示其他講次內容。請檢查網路後重試。' },
    });
    expect(wrapper.attributes('role')).toBe('alert');
    expect(wrapper.text()).toContain('未顯示其他講次內容');
    await wrapper.find('[data-testid="session-load-retry"]').trigger('click');
    expect(wrapper.emitted('retry')).toHaveLength(1);
  });

  it('status label and copyright notice render verbatim', () => {
    const label = mount(TrustStatusLabel, { props: { tier: '待閱校版', label: '文字狀態：待閱校版' } });
    expect(label.text()).toBe('△ 文字狀態：待閱校版');
    expect(label.attributes('data-trust-tier')).toBe('待閱校版');
    const notice = mount(CopyrightNotice);
    expect(notice.text()).toBe('版權屬原作者，此處僅自學參考用，禁止轉載。');
  });

  it('mobile controls emit real font and theme changes (no fake tabs)', async () => {
    const wrapper = mount(MobileReaderControls, {
      props: { theme: 'parchment', fontSizeRatio: 1 },
    });
    await wrapper.find('[data-testid="mobile-font-increase"]').trigger('click');
    await wrapper.find('[data-testid="mobile-theme-zen"]').trigger('click');
    expect(wrapper.emitted('zoom-font')).toEqual([[0.1]]);
    expect(wrapper.emitted('set-theme')).toEqual([['zen-dark']]);

    const app = read('src/App.vue');
    expect(app).not.toContain('mobile-segmented-tabs');
    expect(app).not.toContain('課文原典');
    expect(app).not.toContain('雙讀對照');
    expect(read('src/stores/ui.ts')).not.toContain('mobileActiveTab');
  });

  it('correction and rating wording never implies a report was sent', () => {
    const editor = read('src/components/modals/SentenceEditorModal.vue');
    expect(editor).toContain('僅存本機並套用');
    expect(editor).toContain('尚未送出');
    expect(editor).not.toContain('💾 儲存並套用');

    const rating = mount(ReviewRatingModal, { props: { courseId: 'x', sessionId: '01' } });
    expect(rating.find('[data-testid="rating-local-only-notice"]').text()).toContain('尚未送出');
    expect(rating.text()).toContain('僅存本機評分');
    expect(rating.text()).not.toContain('儲存並提交審核');
    expect(rating.text()).not.toContain('已成功提交');
    expect(rating.text()).not.toContain('自動指派');
  });

  it('failed session load shows the error instead of stale text, retry recovers', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    window.history.replaceState({}, '', '/?course=ru-zhong-lun#session-01');
    let failSession = true;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
      const url = String(input);
      if (url.includes('sessions/session_01.json')) {
        if (failSession) return new Response('{}', { status: 404 });
        return new Response(fs.readFileSync('courses/入中論善顯密意疏/sessions/session_01.json', 'utf8'));
      }
      const file = url.includes('catalog') ? 'courses/catalog.json' : url.replace(/^\//, '');
      return fs.existsSync(file) && fs.statSync(file).isFile()
        ? new Response(fs.readFileSync(file, 'utf8'))
        : new Response('{}', { status: 404 });
    });

    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } });
    try {
      await flushPromises();
      await vi.waitFor(() => expect(wrapper.find('[data-testid="session-load-error"]').exists()).toBe(true));
      expect(wrapper.find('[data-testid="session-load-error"]').text()).toContain('載入失敗');
      expect(wrapper.findAll('.paragraph-block > .sentence')).toHaveLength(0);
      expect(wrapper.find('[data-testid="copyright-notice"]').text())
        .toBe('版權屬原作者，此處僅自學參考用，禁止轉載。');
      expect(wrapper.find('.transcript-article [data-testid="trust-status-label"]').text()).toMatch(/文字狀態：/);

      failSession = false;
      await wrapper.find('[data-testid="session-load-retry"]').trigger('click');
      await flushPromises();
      await vi.waitFor(() => expect(wrapper.findAll('.paragraph-block > .sentence').length).toBeGreaterThan(0));
      expect(wrapper.find('[data-testid="session-load-error"]').exists()).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });
});
