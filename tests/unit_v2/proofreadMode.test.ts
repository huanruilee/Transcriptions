import {loadReaderPreferences,saveReaderPreferences} from "../../src/utils/readerPersistence";
import {isProgrammaticScrollWindow,resetProgrammaticScrollState} from "../../src/utils/programmaticScroll";
import {describe,it,expect,beforeEach,vi} from 'vitest';
import {mount} from '@vue/test-utils';
import ProofreadPanel from '../../src/components/ProofreadPanel.vue';
const sentences = [{id:'seg-1',rawText:'原始',text:'原校文',reviewNeeded:true,start_time:1,end_time:3},{id:'seg-2',text:'第二句',start_time:4,end_time:6}];
const props={course:'course-a',session:'01',sentences};
beforeEach(()=>localStorage.clear());
describe('reader proofreading',()=>{
 it('filters awaiting, persists scoped decisions and exports unchanged source with edits',async()=>{
  const wrapper=mount(ProofreadPanel,{props});
  await wrapper.get('[data-testid="proofread-filter"]').setValue(true);
  expect(wrapper.findAll('.proofread-row')).toHaveLength(1);
  await wrapper.get('[data-action="edit"]').trigger('click');
  await wrapper.get('textarea').setValue('修正文');
  await wrapper.get('[data-action="save"]').trigger('click');
  expect(wrapper.findAll('.proofread-row')).toHaveLength(0);
  wrapper.unmount();
  const restored=mount(ProofreadPanel,{props});
  expect(restored.get('.proofread-corrected').text()).toBe('修正文');
  await restored.get('[data-testid="proofread-json"]').trigger('click');
  const data=JSON.parse((restored.get('[data-testid="proofread-export"]').element as HTMLTextAreaElement).value);
  expect(data.version).toBe(1);
  expect(data.corrections[0]).toMatchObject({course:'course-a',session:'01',segId:'seg-1',originalText:'原校文',correctedText:'修正文',action:'edit'});
  expect(Number.isNaN(Date.parse(data.corrections[0].time))).toBe(false);
  expect(sentences[0].rawText).toBe('原始');expect(sentences[0].text).toBe('原校文');
  const other=mount(ProofreadPanel,{props:{...props,session:'02'}});
  expect(other.get('.proofread-corrected').text()).toBe('原校文');
 });
 it('accepts, reopens awaiting and emits exact sentence playback bounds',async()=>{
  const wrapper=mount(ProofreadPanel,{props});
  await wrapper.findAll('[data-action="accept"]')[0].trigger('click');
  expect(wrapper.get('[role="status"]').text()).toContain('已校 1');
  await wrapper.findAll('[data-action="awaiting"]')[0].trigger('click');
  expect(wrapper.get('[role="status"]').text()).toContain('待核 1');
  await wrapper.findAll('[data-action="play"]')[0].trigger('click');
  expect(wrapper.emitted('play')?.[0]).toEqual([sentences[0]]);
 });
 it('ignores stale local edits when the repository text changes',async()=>{
  const wrapper=mount(ProofreadPanel,{props});
  await wrapper.findAll('[data-action="accept"]')[0].trigger('click');wrapper.unmount();
  const next=mount(ProofreadPanel,{props:{...props,sentences:[{...sentences[0],text:'新版'}]}});
  expect(next.get('[role="status"]').text()).toContain('已校 0');
 });
});

describe('double-click proofreading',()=>{
 it('opens the corrected sentence inline, confirms and restores scoped edits for export',async()=>{
  const wrapper=mount(ProofreadPanel,{props,attachTo:document.body});
  await wrapper.get('.proofread-corrected').trigger('dblclick');
  const editor=wrapper.get('[data-testid="proofread-inline"]');
  expect((editor.element as HTMLTextAreaElement).value).toBe('原校文');
  expect(document.activeElement).toBe(editor.element);
  await editor.setValue('雙擊修正文');
  await editor.trigger('keydown',{key:'Enter'});
  expect(wrapper.find('[data-testid="proofread-inline"]').exists()).toBe(false);
  expect(wrapper.get('[role="status"]').text()).toContain('已校 1／待核 0');
  const saved=localStorage.getItem('reader-proofread:v1:["course-a","01","seg-1"]');
  expect(JSON.parse(saved!)).toMatchObject({originalText:'原校文',correctedText:'雙擊修正文',action:'edit'});
  await wrapper.get('[data-testid="proofread-json"]').trigger('click');
  const data=JSON.parse((wrapper.get('[data-testid="proofread-export"]').element as HTMLTextAreaElement).value);
  expect(data.version).toBe(1);
  expect(data.corrections).toEqual([JSON.parse(saved!)]);
  expect(sentences[0]).toMatchObject({text:'原校文',rawText:'原始'});
  wrapper.unmount();
  const restored=mount(ProofreadPanel,{props});
  await restored.get('.proofread-corrected').trigger('dblclick');
  expect((restored.get('[data-testid="proofread-inline"]').element as HTMLTextAreaElement).value).toBe('雙擊修正文');
  restored.unmount();
 });
 it('cancels without changing a saved decision, even if blur follows Escape',async()=>{
  const wrapper=mount(ProofreadPanel,{props});
  expect(wrapper.findAll('textarea')).toHaveLength(0);
  await wrapper.get('.proofread-corrected').trigger('dblclick');
  const editor=wrapper.get('[data-testid="proofread-inline"]');
  await editor.setValue('取消此修正');
  await editor.trigger('keydown',{key:'Escape'});
  await editor.trigger('blur');
  expect(Object.keys(localStorage).filter(key=>key.startsWith('reader-proofread:v1:'))).toHaveLength(0);
  expect(wrapper.get('[role="status"]').text()).toContain('已校 0／待核 1');
  await wrapper.get('.proofread-corrected').trigger('dblclick');
  await wrapper.get('textarea').setValue('面板草稿');
  await wrapper.get('[data-action="save"]').trigger('click');
  const saved=localStorage.getItem('reader-proofread:v1:["course-a","01","seg-1"]');
  await wrapper.get('.proofread-corrected').trigger('dblclick');
  await wrapper.get('[data-testid="proofread-inline"]').setValue('再取消');
  await wrapper.get('[data-testid="proofread-inline"]').trigger('keydown',{key:'Escape'});
  expect(localStorage.getItem('reader-proofread:v1:["course-a","01","seg-1"]')).toBe(saved);
  wrapper.unmount();
 });
 it('retains changed text on blur, but only confirms unchanged text with Enter',async()=>{
  const wrapper=mount(ProofreadPanel,{props});
  await wrapper.get('.proofread-corrected').trigger('dblclick');
  await wrapper.get('[data-testid="proofread-inline"]').trigger('blur');
  expect(Object.keys(localStorage).filter(key=>key.startsWith('reader-proofread:v1:'))).toHaveLength(0);
  const editor=wrapper.get('textarea');
  await editor.trigger('compositionstart');
  await editor.trigger('keydown',{key:'Enter'});
  await editor.trigger('blur');
  expect(Object.keys(localStorage).filter(key=>key.startsWith('reader-proofread:v1:'))).toHaveLength(0);
  await editor.trigger('compositionend');
  await editor.trigger('keydown',{key:'Enter'});
  expect(Object.keys(localStorage).filter(key=>key.startsWith('reader-proofread:v1:'))).toHaveLength(0);
  await new Promise(resolve=>setTimeout(resolve,100));
  await editor.trigger('keydown',{key:'Enter',isComposing:true});
  expect(wrapper.find('[data-testid="proofread-inline"]').exists()).toBe(true);
  expect(Object.keys(localStorage).filter(key=>key.startsWith('reader-proofread:v1:'))).toHaveLength(0);
  await wrapper.get('[data-testid="proofread-inline"]').trigger('keydown',{key:'Enter'});
  expect(wrapper.get('[role="status"]').text()).toContain('已校 1');
  expect(JSON.parse(localStorage.getItem('reader-proofread:v1:["course-a","01","seg-1"]')!).action).toBe('accept');
  await wrapper.get('[data-action="awaiting"]').trigger('click');
  await wrapper.get('[data-testid="proofread-filter"]').setValue(true);
  await wrapper.get('.proofread-corrected').trigger('dblclick');
  await wrapper.get('[data-testid="proofread-inline"]').setValue('離焦儲存');
  await wrapper.get('[data-testid="proofread-inline"]').trigger('blur');
  expect(wrapper.findAll('textarea')).toHaveLength(1);
  await wrapper.get('[data-action="save"]').trigger('click');
  expect(wrapper.findAll('.proofread-row')).toHaveLength(0);
  expect(JSON.parse(localStorage.getItem('reader-proofread:v1:["course-a","01","seg-1"]')!).correctedText).toBe('離焦儲存');
  wrapper.unmount();
 });
 it('keeps focus in the open draft when another filtered sentence disappears',async()=>{
  const wrapper=mount(ProofreadPanel,{props:{...props,sentences:sentences.map(s=>({...s,reviewNeeded:true}))},attachTo:document.body});
  await wrapper.get('[data-testid=proofread-filter]').setValue(true);
  await wrapper.get('[data-action=edit]').trigger('click');
  const input=wrapper.get('textarea');
  await input.trigger('compositionstart');
  const accept=wrapper.get('#seg-2 [data-action=accept]');
  (accept.element as HTMLButtonElement).focus();
  await accept.trigger('click');
  expect(document.activeElement).toBe(input.element);
  await wrapper.get('[data-action=cancel]').trigger('click');
  expect(wrapper.find('textarea').exists()).toBe(false);
  expect(document.activeElement).toBe(wrapper.get('.proofread-corrected').element);
  wrapper.unmount();
 });
 it('rejects blank inline edits without checking the sentence',async()=>{
  const wrapper=mount(ProofreadPanel,{props});
  await wrapper.get('.proofread-corrected').trigger('dblclick');
  await wrapper.get('[data-testid="proofread-inline"]').setValue('  ');
  await wrapper.get('[data-testid="proofread-inline"]').trigger('keydown',{key:'Enter'});
  expect(Object.keys(localStorage).filter(key=>key.startsWith('reader-proofread:v1:'))).toHaveLength(0);
  expect(wrapper.get('.proofread-row [role=alert]').text()).toContain('校正文不可空白');
  expect(wrapper.get('textarea').attributes('aria-invalid')).toBe('true');
  expect(wrapper.get('[role="status"]').text()).toContain('已校 0');
  wrapper.unmount();
 });
});

describe('durable drafts and reviewed imports',()=>{
 it('restores changed drafts across sessions and warns before unloading',async()=>{
  const wrapper=mount(ProofreadPanel,{props});
  await wrapper.get('[data-action=edit]').trigger('click');
  await wrapper.get('[data-testid=proofread-inline]').setValue('尚未確認的草稿');
  expect(wrapper.text()).toContain('✎ 未儲存');
  const event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  await wrapper.setProps({session:'02'});expect(wrapper.find('[data-testid=proofread-inline]').exists()).toBe(false);
  await wrapper.setProps({session:'01'});
  expect((wrapper.get('[data-testid=proofread-inline]').element as HTMLTextAreaElement).value).toBe('尚未確認的草稿');
  await wrapper.get('[data-action=save]').trigger('click');
  expect(wrapper.text()).toContain('✓ 本機已存（尚未回寫 GitHub）');
  wrapper.unmount();
 });
 it('previews imports, cancels safely and switches retained conflict versions',async()=>{
  const wrapper=mount(ProofreadPanel,{props});
  await wrapper.get('[data-action=edit]').trigger('click');
  await wrapper.get('[data-testid=proofread-inline]').setValue('本機舊版');
  await wrapper.get('[data-action=save]').trigger('click');
  const data={version:1,corrections:[{course:'course-a',session:'01',segId:'seg-1',originalText:'原校文',correctedText:'匯入新版',action:'edit',time:new Date().toISOString()}]};
  // File reading uses the same public preview handler as pasted JSON.
  await (wrapper.vm as any).previewJson(JSON.stringify(data));
  expect(wrapper.get('[data-testid=import-preview]').text()).toContain('將覆蓋 1 句');
  await wrapper.get('[data-action=cancel-import]').trigger('click');
  expect(wrapper.get('.proofread-corrected').text()).toBe('本機舊版');
  await (wrapper.vm as any).previewJson(JSON.stringify(data));
  await wrapper.get('[data-testid=proofread-json]').trigger('click');
  await wrapper.get('[data-action=confirm-import]').trigger('click');
  expect(wrapper.find('[data-testid=proofread-export]').exists()).toBe(false);
  expect(wrapper.get('.proofread-corrected').text()).toBe('匯入新版');
  expect(wrapper.get('[data-testid=alternate-version]').text()).toContain('本機舊版');
  await wrapper.get('[data-action=switch-version]').trigger('click');
  expect(wrapper.get('.proofread-corrected').text()).toBe('本機舊版');
  expect(wrapper.get('.proofread-raw').text()).toBe('原始');wrapper.unmount();
 });
});

describe('offline durability and local storage errors',()=>{
 it('queues offline edits, retries locally on reconnect and keeps delivery data exportable',async()=>{
  const {vi}=await import('vitest');
  const online=vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
  const wrapper=mount(ProofreadPanel,{props});
  await wrapper.get('[data-action=edit]').trigger('click');await wrapper.get('[data-testid=proofread-inline]').setValue('離線修訂');
  await wrapper.get('[data-action=save]').trigger('click');
  expect(wrapper.text()).toContain('☷ 離線：已排入本機佇列');
  expect(JSON.parse(localStorage.getItem('reader-proofread-queue:v1')!).corrections[0].correctedText).toBe('離線修訂');
  online.mockReturnValue(true);window.dispatchEvent(new Event('online'));await new Promise(r=>setTimeout(r,0));
  expect(wrapper.text()).toContain('✓ 本機已存（尚未回寫 GitHub）');
  expect(JSON.parse(localStorage.getItem('reader-proofread-queue:v1')!).corrections).toHaveLength(1);
  expect(wrapper.text()).not.toContain('已存雲端');wrapper.unmount();online.mockRestore();
 });
 it('keeps failed edits and offers a working retry without losing the draft',async()=>{
  const {vi}=await import('vitest');
  const wrapper=mount(ProofreadPanel,{props});
  await wrapper.get('[data-action=edit]').trigger('click');await wrapper.get('[data-testid=proofread-inline]').setValue('失敗後重試');
  const write=vi.spyOn(localStorage,'setItem').mockImplementation(()=>{throw new Error('QuotaExceededError');});
  await wrapper.get('[data-action=save]').trigger('click');
  expect(wrapper.text()).toContain('⚠ 失敗');expect(wrapper.find('[data-testid=proofread-inline]').exists()).toBe(true);
  const event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);expect(event.defaultPrevented).toBe(true);
  write.mockRestore();await wrapper.get('[data-action=retry]').trigger('click');await new Promise(r=>setTimeout(r,0));
  expect(JSON.parse(localStorage.getItem('reader-proofread:v1:["course-a","01","seg-1"]')!).correctedText).toBe('失敗後重試');
  await wrapper.get('[data-action=save]').trigger('click');wrapper.unmount();
 });
 it('does not overwrite an unreadable queue',async()=>{
  localStorage.setItem('reader-proofread-queue:v1','unreadable backup');
  const wrapper=mount(ProofreadPanel,{props});await wrapper.get('[data-action=accept]').trigger('click');
  expect(localStorage.getItem('reader-proofread-queue:v1')).toBe('unreadable backup');
  expect(wrapper.text()).toContain('⚠ 失敗');wrapper.unmount();
 });
});

it('does not resurrect an earlier draft after the text is restored to its saved version',async()=>{
 const wrapper=mount(ProofreadPanel,{props});await wrapper.get('[data-action=edit]').trigger('click');
 await wrapper.get('[data-testid=proofread-inline]').setValue('暫時改字');
 expect(localStorage.getItem('reader-proofread-draft:v1:course-a:01')).not.toBeNull();
 await wrapper.get('[data-testid=proofread-inline]').setValue('原校文');
 wrapper.unmount();const restored=mount(ProofreadPanel,{props});
 expect(restored.find('[data-testid=proofread-inline]').exists()).toBe(false);restored.unmount();
});


describe('coordinator review regressions',()=>{
 it('shows a neutral untouched state and stops warning after a successful save',async()=>{
  const wrapper=mount(ProofreadPanel,{props});
  expect(wrapper.get('.proofread-row .proofread-save-status').text()).toBe('○ 未修改');
  await wrapper.get('[data-action=edit]').trigger('click');
  await wrapper.get('[data-testid=proofread-inline]').setValue('需要確認的草稿');
  let event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  await wrapper.get('[data-action=save]').trigger('click');
  event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
  expect(wrapper.emitted('pending')?.at(-1)).toEqual([false]);
  expect(wrapper.text()).toContain('尚未回寫 GitHub');wrapper.unmount();
 });
 it('allows double-click word selection but rejects a just-completed drag',async()=>{
  const wrapper=mount(ProofreadPanel,{props});
  const selection=window.getSelection()!;const range=document.createRange();
  range.selectNodeContents(wrapper.get('.proofread-corrected').element);selection.removeAllRanges();selection.addRange(range);
  await wrapper.get('.proofread-corrected').trigger('dblclick');
  expect(wrapper.find('[data-testid=proofread-inline]').exists()).toBe(true);
  await wrapper.get('[data-action=cancel]').trigger('click');
  await wrapper.get('.proofread-corrected').trigger('pointerdown',{clientX:10,clientY:10,pointerId:1,button:0});
  window.dispatchEvent(new PointerEvent('pointermove',{clientX:40,clientY:10,pointerId:1}));
  window.dispatchEvent(new PointerEvent('pointerup',{clientX:40,clientY:10,pointerId:1}));
  await wrapper.get('.proofread-corrected').trigger('dblclick');
  expect(wrapper.find('[data-testid=proofread-inline]').exists()).toBe(false);
  // An intentional new click sequence clears the drag suppression.
  await wrapper.get('.proofread-corrected').trigger('pointerdown',{clientX:10,clientY:10,pointerId:1,button:0});
  window.dispatchEvent(new PointerEvent('pointerup',{clientX:10,clientY:10,pointerId:1}));
  await wrapper.get('.proofread-corrected').trigger('dblclick');
  expect(wrapper.find('[data-testid=proofread-inline]').exists()).toBe(true);
  selection.removeAllRanges();wrapper.unmount();
 });
});

describe('B proofreading workflow',()=>{
 it('advances awaiting, shows progress and restores the last decision with Undo',async()=>{
  const wrapper=mount(ProofreadPanel,{props:{...props,sentences:sentences.map(s=>({...s,reviewNeeded:true}))}});
  await wrapper.get('#seg-1 [data-action=accept]').trigger('click');
  expect(wrapper.get('[role=status]').text()).toContain('已處理 1/2');
  expect(wrapper.get('.proofread-bottom').text()).toContain('seg-2');
  await wrapper.findAll('.proofread-bottom button').find(b=>b.text()==='Undo 復原')!.trigger('click');
  expect(wrapper.get('[role=status]').text()).toContain('待核 2');
  expect(localStorage.getItem('reader-proofread:v1:["course-a","01","seg-1"]')).toBeNull();
  wrapper.unmount();
 });
 it('persists a separate resume record, filter and speed without changing correction schema',async()=>{
  const wrapper=mount(ProofreadPanel,{props});
  await wrapper.get('[data-testid=proofread-filter]').setValue(true);
  await wrapper.get('select').setValue('0.75');
  expect(wrapper.emitted('rate')?.at(-1)).toEqual([.75]);
  wrapper.unmount();
  const restored=mount(ProofreadPanel,{props});
  expect(restored.get('[data-testid=proofread-resume]').text()).toBe('繼續');
  await restored.get('[data-testid=proofread-resume]').trigger('click');
  expect(restored.find(".proofread-linked").exists()).toBe(false);
  expect((restored.get('[data-testid=proofread-filter]').element as HTMLInputElement).checked).toBe(true);
  expect((restored.get('select').element as HTMLSelectElement).value).toBe('0.75');
  expect(restored.text()).toContain('尚未送出');restored.unmount();
 });
 it('replays, moves between sentences, emits loop mode and displays inline retry',async()=>{
  const wrapper=mount(ProofreadPanel,{props:{...props,currentTime:2,playing:true,audioError:'音檔失敗'}});
  expect(wrapper.get('#seg-1').classes()).toContain('proofread-playing');
  await wrapper.get('#seg-1 [role=alert] button').trigger('click');
  expect(wrapper.emitted('play')?.at(-1)).toEqual([sentences[0]]);
  const bottom=wrapper.get('.proofread-bottom');
  await bottom.findAll('button').find(b=>b.text()==='下一句')!.trigger('click');
  expect(wrapper.emitted('play')?.at(-1)).toEqual([sentences[1]]);
  await bottom.findAll('input')[0].setValue(true);
  expect(wrapper.emitted('mode')?.at(-1)).toEqual([{loop:true,continuous:false}]);
  wrapper.unmount();
 });
});

it('Undo restores awaiting and saved edits, and bottom save preserves an active draft',async()=>{
 const wrapper=mount(ProofreadPanel,{props});
 const undo=()=>wrapper.findAll('.proofread-bottom button').find(b=>b.text()==='Undo 復原')!.trigger('click');
 await wrapper.get('#seg-1 [data-action=awaiting]').trigger('click');
 await wrapper.get('#seg-1 [data-action=edit]').trigger('click');
 await wrapper.get('[data-testid=proofread-inline]').setValue('改後');
 await wrapper.get('#seg-2 [data-action=awaiting]').trigger('click');
 await wrapper.get('[data-testid=bottom-save]').trigger('click');
 expect(wrapper.get('#seg-1 .proofread-corrected').text()).toBe('改後');
 await undo();
 expect(wrapper.get('#seg-1 .proofread-corrected').text()).toBe('原校文');
 expect(JSON.parse(localStorage.getItem('reader-proofread:v1:["course-a","01","seg-1"]')!).action).toBe('awaiting');
 await wrapper.get('#seg-1 [data-action=accept]').trigger('click');
 await wrapper.get('#seg-1 [data-action=awaiting]').trigger('click');
 await undo();
 expect(JSON.parse(localStorage.getItem('reader-proofread:v1:["course-a","01","seg-1"]')!).action).toBe('accept');
 wrapper.unmount();
});

it('does not bypass blocked audio when moving to an adjacent sentence',async()=>{
 const wrapper=mount(ProofreadPanel,{props:{...props,sentences:[sentences[0],{...sentences[1],playbackBlockedReason:'沒有可靠時間軸'}]}});
 await wrapper.findAll('.proofread-bottom button').find(b=>b.text()==='下一句')!.trigger('click');
 expect(wrapper.emitted('play')).toBeUndefined();wrapper.unmount();
});

it('keeps the storage failure warning visible when completing the last awaiting sentence',async()=>{
 const wrapper=mount(ProofreadPanel,{props});
 const storage=vi.spyOn(localStorage,'setItem').mockImplementation(()=>{throw new Error('quota');});
 try{
  await wrapper.get('#seg-1 [data-action=accept]').trigger('click');
  expect(wrapper.text()).toContain('本機儲存失敗');
 }finally{storage.mockRestore();wrapper.unmount();}
});

const twoPending={...props,sentences:sentences.map(s=>({...s,reviewNeeded:true}))};
it('targets only visible rows and removes bottom actions when the filter empties',async()=>{
 const w=mount(ProofreadPanel,{props});
 await w.get('#seg-2 .proofread-corrected').trigger('focusin');
 await w.get('[data-testid=proofread-filter]').setValue(true);
 expect(w.get('.proofread-bottom span').text()).toBe('seg-1');
 await w.findAll('.proofread-bottom button').find(b=>b.text()==='✓ 接受本句')!.trigger('click');
 expect(w.get('.proofread-bottom span').text()).toBe('沒有待核句');
 expect(w.get('.proofread-bottom').text()).not.toContain('接受本句');
 w.unmount();
});
it('reflects player rate on mount and subsequent changes and allows returning to 1x',async()=>{
 const w=mount(ProofreadPanel,{props:{...props,playbackRate:.75}});
 const rate=w.get('select');
 expect(rate.element.value).toBe('0.75');
 await rate.setValue('1');
 expect(w.emitted('rate')?.at(-1)).toEqual([1]);
 await w.setProps({playbackRate:1.5});
 expect(rate.element.value).toBe('1.5');
 expect(w.emitted('rate')).toHaveLength(1);
 w.unmount();
});
it('moves focus with inline save and undo without inventing a URL target',async()=>{
 const w=mount(ProofreadPanel,{props:twoPending,attachTo:document.body});
 try{
  await w.get('#seg-1 [data-action=edit]').trigger('click');
  await w.get('[data-action=save]').trigger('click');
  await w.vm.$nextTick();
  expect(document.activeElement).toBe(w.get('#seg-2 .proofread-corrected').element);
  await w.findAll('button').find(b=>b.text()==='Undo 復原')!.trigger('click');
  expect(document.activeElement).toBe(w.get('#seg-1 .proofread-corrected').element);
  expect(w.find('.proofread-linked').exists()).toBe(false);
 }finally{w.unmount();}
});
it('does not pin adjacent rows as deep links after accepting them',async()=>{
 const w=mount(ProofreadPanel,{props:twoPending});
 await w.get('[data-testid=proofread-filter]').setValue(true);
 await w.findAll('button').find(b=>b.text()==='下一句')!.trigger('click');
 expect(w.text()).not.toContain('深連結');
 await w.get('#seg-2 [data-action=accept]').trigger('click');
 expect(w.find('#seg-2').exists()).toBe(false);
 w.unmount();
});
it.each(['accept','save'])('prioritizes failed %s and undo over position failures with two pending rows',async action=>{
 const w=mount(ProofreadPanel,{props:twoPending});
 const fail=()=>{throw new Error('quota');};
 const write=vi.spyOn(localStorage,'setItem').mockImplementation(fail);
 const remove=vi.spyOn(localStorage,'removeItem').mockImplementation(fail);
 try{
  if(action==='save')await w.get('#seg-1 [data-action=edit]').trigger('click');
  await w.get('#seg-1 [data-action='+action+']').trigger('click');
  await w.vm.$nextTick();
  expect(w.get('.proofread-bottom span').text()).toBe('seg-2');
  expect(w.text()).toContain('本機儲存失敗');
  await w.findAll('button').find(b=>b.text()==='Undo 復原')!.trigger('click');
  expect(w.text()).toContain('復原未能存於本機');
 }finally{write.mockRestore();remove.mockRestore();w.unmount();}
});
it.each([.75,1.25])('preserves proofread speed %s in reader preferences',playbackRate=>{
 saveReaderPreferences({playbackRate});
 expect(loadReaderPreferences().playbackRate).toBe(playbackRate);
});

describe('combined pipeline Undo and P0 persistence',()=>{
 const undo=(w:ReturnType<typeof mount>)=>w.findAll('.proofread-bottom button').find(b=>b.text()==='Undo 復原')!.trigger('click');
 it('removes the undone first correction from its queue while retaining other courses',async()=>{
  const other={course:'other',session:'01',segId:'seg-1',originalText:'原校文',correctedText:'別課',action:'edit',time:new Date().toISOString()};
  localStorage.setItem('reader-proofread-queue:v1',JSON.stringify({version:1,corrections:[other]}));
  const w=mount(ProofreadPanel,{props});
  await w.get('#seg-1 [data-action=accept]').trigger('click');await undo(w);
  expect(localStorage.getItem('reader-proofread:v1:["course-a","01","seg-1"]')).toBeNull();
  expect(JSON.parse(localStorage.getItem('reader-proofread-queue:v1')!).corrections).toEqual([other]);
  expect(w.get('#seg-1 .proofread-save-status').text()).toBe('○ 未修改');w.unmount();
 });
 it('restores an imported-over local edit, queue and alternate slot together',async()=>{
  const w=mount(ProofreadPanel,{props});
  await w.get('[data-action=edit]').trigger('click');await w.get('[data-testid=proofread-inline]').setValue('本機舊版');
  await w.get('[data-action=save]').trigger('click');
  await (w.vm as any).previewJson(JSON.stringify({version:1,corrections:[{course:'course-a',session:'01',segId:'seg-1',originalText:'原校文',correctedText:'匯入新版',action:'edit',time:new Date().toISOString()}]}));
  await w.get('[data-action=confirm-import]').trigger('click');await undo(w);
  expect(w.get('#seg-1 .proofread-corrected').text()).toBe('本機舊版');
  expect(JSON.parse(localStorage.getItem('reader-proofread-queue:v1')!).corrections[0].correctedText).toBe('本機舊版');
  expect(w.find('[data-testid=alternate-version]').exists()).toBe(false);
  expect(w.get('#seg-1 .proofread-save-status').text()).toContain('本機已存');w.unmount();
 });
 it('retains a failed Undo deletion for retry and clears its failed state on success',async()=>{
  const w=mount(ProofreadPanel,{props});await w.get('[data-action=accept]').trigger('click');
  const remove=vi.spyOn(localStorage,'removeItem').mockImplementation(()=>{throw new Error('quota');});
  await undo(w);expect(w.text()).toContain('復原未能存於本機');
  expect(w.get('.proofread-toolbar .proofread-save-status').text()).toContain('⚠ 失敗');
  expect(w.get('#seg-1 .proofread-save-status').text()).toContain('失敗');
  remove.mockRestore();await w.get('[data-action=retry]').trigger('click');await new Promise(r=>setTimeout(r,0));
  expect(localStorage.getItem('reader-proofread:v1:["course-a","01","seg-1"]')).toBeNull();
  expect(JSON.parse(localStorage.getItem('reader-proofread-queue:v1')!).corrections).toEqual([]);
  expect(w.get('#seg-1 .proofread-save-status').text()).toBe('○ 未修改');w.unmount();
 });
});

it('does not replay a failed Undo deletion after a newer decision supersedes it',async()=>{
 const w=mount(ProofreadPanel,{props});await w.get('[data-action=accept]').trigger('click');
 const remove=vi.spyOn(localStorage,'removeItem').mockImplementation(()=>{throw new Error('quota');});
 await w.findAll('.proofread-bottom button').find(b=>b.text()==='Undo 復原')!.trigger('click');
 remove.mockRestore();await w.get('#seg-1 [data-action=accept]').trigger('click');
 const retryRemove=vi.spyOn(localStorage,'removeItem');
 await w.get('[data-testid=proofread-filter]').setValue(false);
 window.dispatchEvent(new Event('online'));await new Promise(r=>setTimeout(r,0));
 expect(retryRemove).not.toHaveBeenCalled();
 retryRemove.mockRestore();w.unmount();
});

it('retries an alternate-version restoration when Undo could not remove its backup',async()=>{
 const w=mount(ProofreadPanel,{props});
 await w.get('[data-action=edit]').trigger('click');await w.get('[data-testid=proofread-inline]').setValue('本機舊版');await w.get('[data-action=save]').trigger('click');
 await (w.vm as any).previewJson(JSON.stringify({version:1,corrections:[{course:'course-a',session:'01',segId:'seg-1',originalText:'原校文',correctedText:'匯入新版',action:'edit',time:new Date().toISOString()}]}));
 await w.get('[data-action=confirm-import]').trigger('click');
 const original=localStorage.removeItem.bind(localStorage);
 const remove=vi.spyOn(localStorage,'removeItem').mockImplementation(key=>{if(key.startsWith('reader-proofread-alt:'))throw new Error('quota');original(key);});
 await w.findAll('.proofread-bottom button').find(b=>b.text()==='Undo 復原')!.trigger('click');
 expect(w.get('#seg-1 .proofread-save-status').text()).toContain('失敗');
 remove.mockRestore();await w.get('[data-action=retry]').trigger('click');await new Promise(r=>setTimeout(r,0));
 expect(localStorage.getItem('reader-proofread-alt:v1:["course-a","01","seg-1"]')).toBeNull();
 expect(w.get('#seg-1 .proofread-save-status').text()).toContain('本機已存');w.unmount();
});


it('keeps an earlier retry failure visible after a later sentence saves successfully',async()=>{
 const w=mount(ProofreadPanel,{props});
 await w.get('#seg-1 [data-action=accept]').trigger('click');
 await w.get('#seg-2 [data-action=accept]').trigger('click');
 const original=localStorage.setItem.bind(localStorage);
 const write=vi.spyOn(localStorage,'setItem').mockImplementation((key,value)=>{
  if(key==='reader-proofread:v1:["course-a","01","seg-1"]')throw new Error('quota');
  original(key,value);
 });
 try{
  window.dispatchEvent(new Event('online'));await new Promise(r=>setTimeout(r,0));
  expect(w.get('#seg-1 .proofread-save-status').text()).toContain('⚠ 失敗');
  expect(w.get('#seg-2 .proofread-save-status').text()).toContain('本機已存');
  expect(w.get('.proofread-toolbar').text()).toContain('⚠ 部分句子本機儲存仍失敗');
  expect(w.find('[data-action=retry]').exists()).toBe(true);
  expect(w.find('#seg-1 [data-action=retry-row]').exists()).toBe(true);
 }finally{write.mockRestore();w.unmount();}
});

it('retains a durable draft through a failed correction write and unmount, restores it, and clears it after retry',async()=>{
 const draftKey='reader-proofread-draft:v1:course-a:01';
 const original=localStorage.setItem.bind(localStorage);
 const write=vi.spyOn(localStorage,'setItem').mockImplementation((key,value)=>{
  if(key.startsWith('reader-proofread:v1:'))throw new DOMException('Quota exceeded','QuotaExceededError');
  original(key,value);
 });
 let w=mount(ProofreadPanel,{props});
 try{
  await w.get('[data-action=edit]').trigger('click');
  await w.get('[data-testid=proofread-inline]').setValue('保留持久草稿');
  expect(JSON.parse(localStorage.getItem(draftKey)!)).toMatchObject({text:'保留持久草稿'});
  await w.get('[data-action=save]').trigger('click');
  expect((w.vm as any).dirty).toBe(true);
  expect((w.vm as any).pendingWork).toBe(true);
  expect(w.emitted('pending')?.at(-1)).toEqual([true]);
  expect(JSON.parse(localStorage.getItem(draftKey)!)).toMatchObject({text:'保留持久草稿'});
  w.unmount();
  expect(JSON.parse(localStorage.getItem(draftKey)!)).toMatchObject({text:'保留持久草稿'});
  w=mount(ProofreadPanel,{props});
  expect((w.get('[data-testid=proofread-inline]').element as HTMLTextAreaElement).value).toBe('保留持久草稿');
  await w.get('[data-action=save]').trigger('click');
  write.mockRestore();
  await w.get('[data-action=retry]').trigger('click');
  await new Promise(r=>setTimeout(r,0));
  expect(localStorage.getItem(draftKey)).toBeNull();
  expect((w.vm as any).dirty).toBe(false);
  expect((w.vm as any).pendingWork).toBe(false);
 }finally{write.mockRestore();w.unmount();}
});

for(const method of ['save','Enter']){
 it(`retains the durable draft and pending editor through repeated failed ${method} saves until retry succeeds`,async()=>{
  const draftKey='reader-proofread-draft:v1:course-a:01';
  const original=localStorage.setItem.bind(localStorage);
  const write=vi.spyOn(localStorage,'setItem').mockImplementation((key,value)=>{
   if(key.startsWith('reader-proofread:v1:'))throw new DOMException('Quota exceeded','QuotaExceededError');
   original(key,value);
  });
  const w=mount(ProofreadPanel,{props});
  try{
   await w.get('[data-action=edit]').trigger('click');
   await w.get('[data-testid=proofread-inline]').setValue('連續失敗仍保留');
   for(let attempt=0;attempt<3;attempt++){
    if(method==='save')await w.get('[data-action=save]').trigger('click');
    else await w.get('[data-testid=proofread-inline]').trigger('keydown',{key:'Enter'});
    expect(w.find('[data-testid=proofread-inline]').exists()).toBe(true);
    expect(JSON.parse(localStorage.getItem(draftKey)!)).toMatchObject({text:'連續失敗仍保留'});
    expect((w.vm as any).dirty).toBe(true);
    expect((w.vm as any).pendingWork).toBe(true);
    expect(w.emitted('pending')?.at(-1)).toEqual([true]);
   }
   write.mockRestore();
   await w.get('[data-action=retry]').trigger('click');
   await new Promise(r=>setTimeout(r,0));
   expect(localStorage.getItem(draftKey)).toBeNull();
   expect((w.vm as any).dirty).toBe(false);
   expect((w.vm as any).pendingWork).toBe(false);
   await w.get('[data-action=save]').trigger('click');
   expect(w.find('[data-testid=proofread-inline]').exists()).toBe(false);
  }finally{write.mockRestore();w.unmount();}
 });
}

it('preserves the last valid durable draft when a failed editor is cleared and rejects blank saves',async()=>{
 const draftKey='reader-proofread-draft:v1:course-a:01';
 const original=localStorage.setItem.bind(localStorage);
 const write=vi.spyOn(localStorage,'setItem').mockImplementation((key,value)=>{
  if(key.startsWith('reader-proofread:v1:'))throw new DOMException('Quota exceeded','QuotaExceededError');
  original(key,value);
 });
 const w=mount(ProofreadPanel,{props});
 try{
  await w.get('[data-action=edit]').trigger('click');
  await w.get('[data-testid=proofread-inline]').setValue('最後有效草稿');
  await w.get('[data-action=save]').trigger('click');
  const draft=localStorage.getItem(draftKey);
  for(const blank of ['', '  ']){
   await w.get('[data-testid=proofread-inline]').setValue(blank);
   expect(localStorage.getItem(draftKey)).toBe(draft);
   await w.get('[data-action=save]').trigger('click');
   expect(w.get('textarea').attributes('aria-invalid')).toBe('true');
   expect(w.get('.proofread-row [role=alert]').text()).toContain('校正文不可空白');
   expect(localStorage.getItem(draftKey)).toBe(draft);
   expect((w.vm as any).dirty).toBe(true);
   expect((w.vm as any).pendingWork).toBe(true);
  }
  w.unmount();
  expect(localStorage.getItem(draftKey)).toBe(draft);
 }finally{write.mockRestore();if(w.exists())w.unmount();}
});

describe('P2 remediation: proofread panel scroll markers',()=>{
 it('continueReview and showJson mark the programmatic scroll window so the reader does not treat them as manual scrolls',async()=>{
  resetProgrammaticScrollState();
  localStorage.setItem('reader-proofread-position:v1',JSON.stringify({course:'course-a',session:'01',segId:'seg-1',onlyAwaiting:false,scrollY:120,speed:1,exportedAt:''}));
  const w=mount(ProofreadPanel,{props});
  await w.get('[data-testid="proofread-resume"]').trigger('click');
  await new Promise(r=>setTimeout(r,0));
  expect(isProgrammaticScrollWindow()).toBe(true);
  // accept 走 select() 自己也會標記；先清乾淨再單獨驗 showJson。
  await w.get('#seg-1 [data-action=accept]').trigger('click');
  await new Promise(r=>setTimeout(r,0));
  resetProgrammaticScrollState();
  expect(isProgrammaticScrollWindow()).toBe(false);
  await w.get('[data-testid="proofread-json"]').trigger('click');
  await new Promise(r=>setTimeout(r,0));
  expect(isProgrammaticScrollWindow()).toBe(true);
  w.unmount();
  resetProgrammaticScrollState();
 });
});
