import { it, expect, vi, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { readerTestCleanup } from './helpers/readerTestCleanup';
import App from '../../src/App.vue';
import { useAnnotationStore } from '../../src/stores/annotation';
import { usePlayerStore } from '../../src/stores/player';

let activeCleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  const cleanup = activeCleanup;
  try { await cleanup?.(); } finally {
    if (activeCleanup === cleanup) activeCleanup = undefined;
    vi.useRealTimers();
  }
});

// Command routing uses the published overlay when present; acoustic acceptance is tested separately.
for (const sid of ['30','31']) for (const rapid of [false,true]) {
  it(`session ${sid} ${rapid?'rapidly routes different':'routes'} clicked approved sentence IDs to the same video and exact stored seconds`, async()=>{
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout','setInterval','clearInterval']});
    const settings=(window as any).happyDOM.settings;
    const oldIframe=settings.enableIframePageLoading, oldScripts=settings.disableJavaScriptFileLoading, oldSuccess=settings.handleDisabledFileLoadingAsSuccess;
    let wrapper: ReturnType<typeof mount> | undefined;
    let initialLoad: Promise<void> | undefined;
    let cancelled = false;
    const cleanup = readerTestCleanup(
      () => { cancelled = true; wrapper?.unmount(); },
      async () => {
        await initialLoad;
        await flushPromises();
        await (window as any).happyDOM.abort();
        await flushPromises();
      },
      () => {
        vi.clearAllTimers();
        vi.restoreAllMocks();
        settings.enableIframePageLoading=oldIframe;settings.disableJavaScriptFileLoading=oldScripts;settings.handleDisabledFileLoadingAsSuccess=oldSuccess;
      },
    );
    activeCleanup = cleanup;
    try {
      // Routing owns scheduling. Compute genuine SHA-256 bytes without dispatching
      // work to WebCrypto's native worker pool while fake browser time is paused.
      // shiliangRebuildReader and approval unit tests retain real WebCrypto coverage.
      vi.spyOn(globalThis.crypto.subtle, 'digest').mockImplementation(async (algorithm, input) => {
        const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
        if (name.toUpperCase() !== 'SHA-256') throw new Error(`Unsupported routing digest: ${name}`);
        const bytes = ArrayBuffer.isView(input)
          ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
          : new Uint8Array(input);
        return Uint8Array.from(createHash('sha256').update(bytes).digest()).buffer;
      });
      settings.enableIframePageLoading=false;settings.disableJavaScriptFileLoading=true;settings.handleDisabledFileLoadingAsSuccess=true;
      const frameWindow={postMessage:vi.fn()};
      vi.spyOn(HTMLIFrameElement.prototype,'contentWindow','get').mockReturnValue(frameWindow as unknown as Window);
      const pinia=createPinia();setActivePinia(pinia);
      const annotation=useAnnotationStore(pinia);
      const player=usePlayerStore(pinia);
      window.history.replaceState({},'',`/?course=shi-liang-lun-er#session-${sid}`);
      const source=JSON.parse(fs.readFileSync(`courses/釋量論第二品/sessions/session_${sid}.json`,'utf8'));
      const timing=JSON.parse(fs.readFileSync(`courses/釋量論第二品/publications/lecture_${sid}_timing_overlay.json`,'utf8'));
      const rows=source.paragraphs.flatMap((p:any)=>p.sentences).map((s:any)=>({...s,...(timing.items.find((r:any)=>r.id===s.id)||{})}));
      vi.spyOn(globalThis,'fetch').mockImplementation(async(input:any)=>{
        const url=String(input);const file=url.includes('catalog')?'courses/catalog.json':url.replace(/^\//,'');
        return fs.existsSync(file)&&fs.statSync(file).isFile()?new Response(fs.readFileSync(file,'utf8')):new Response('{}',{status:404});
      });
      let now=100000;vi.spyOn(Date,'now').mockImplementation(()=>now);
      wrapper=mount(App,{attachTo:document.body,global:{plugins:[pinia]}});
      // Verify the effective happy-dom setting, not an ignored ad-hoc property.
      expect(settings.disableJavaScriptFileLoading).toBe(true);
      initialLoad = (window as any).__TEST_API__.waitForInitialLoad();
      await initialLoad;
      if (cancelled) return;
      await flushPromises();
      if (cancelled) return;
      // Completion includes approval and timing verification; fake time does not poll native crypto.
      const testedIndices = [0,8,34,Math.floor(rows.length/2),rows.length-1];
      for (const index of testedIndices) {
        expect(player.sentences[index]?.id).toBe(rows[index].id);
        expect(player.sentences[index]?.start_time).toBe(rows[index].start);
      }
      expect(wrapper.findAll('.paragraph-block > .sentence')).toHaveLength(rows.length);
      for (const index of testedIndices) {
        const row=rows[index];now+=rapid?100:1000;
        const win=(wrapper.find('#youtube-iframe').element as HTMLIFrameElement).contentWindow!;
        const post=vi.spyOn(win,'postMessage');
        const sentence=wrapper.find(`.paragraph-block > .sentence[id="${row.id}"]`);
        const child=sentence.find('span');
        await (child.exists()?child:sentence).trigger('click');
        const url=new URL(wrapper.find('#youtube-iframe').attributes('src'));
        expect(url.pathname).toBe(`/embed/${source.youtubeVideoId}`);
        expect(Number(url.searchParams.get('start'))).toBe(Math.floor(row.start));
        const commands=post.mock.calls.map(([value])=>typeof value==='string'?JSON.parse(value):value).filter(value=>value?.func==='seekTo');
        expect(commands.at(-1)?.args).toEqual([row.start,true]);
        post.mockRestore();
        expect(annotation.isEditorOpen).toBe(false);
      }
      // A selected range from a real pointer drag must not seek or edit.
      const target=wrapper.find(`.sentence[id="${rows.at(-1).id}"]`);
      const selection=vi.spyOn(window,'getSelection').mockReturnValue({isCollapsed:false} as Selection);
      const pointer=(type:string,x:number)=>new PointerEvent(type,{bubbles:true,button:0,pointerId:1,clientX:x,clientY:10});
      await target.element.dispatchEvent(pointer('pointerdown',10));
      window.dispatchEvent(pointer('pointermove',30));
      window.dispatchEvent(pointer('pointerup',30));
      const postCount=frameWindow.postMessage.mock.calls.length;
      now+=1000;
      await target.trigger('click');
      expect(frameWindow.postMessage.mock.calls.length).toBe(postCount);
      expect(annotation.isEditorOpen).toBe(false);
      // A new click resets drag suppression; native double-click selection is allowed.
      await target.element.dispatchEvent(pointer('pointerdown',10));
      window.dispatchEvent(pointer('pointerup',10));
      await target.trigger('click');
      expect(annotation.isEditorOpen).toBe(false);
      // The same sentence still supports double-click editing with a selected word.
      const last=rows.at(-1); now+=100;
      await target.element.dispatchEvent(pointer('pointerdown',10));
      window.dispatchEvent(pointer('pointerup',10));
      await wrapper.find(`.sentence[id="${last.id}"]`).trigger('click');
      expect(annotation.isEditorOpen).toBe(true);
      selection.mockRestore();
    } finally {
      await cleanup();
    }
  });
}
