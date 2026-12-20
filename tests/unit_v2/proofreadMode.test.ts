import {describe,it,expect,beforeEach} from 'vitest';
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
  expect(localStorage.length).toBe(0);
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
  expect(localStorage.length).toBe(0);
  const editor=wrapper.get('textarea');
  await editor.trigger('compositionstart');
  await editor.trigger('keydown',{key:'Enter'});
  await editor.trigger('blur');
  expect(localStorage.length).toBe(0);
  await editor.trigger('compositionend');
  await editor.trigger('keydown',{key:'Enter'});
  expect(localStorage.length).toBe(0);
  await new Promise(resolve=>setTimeout(resolve,100));
  await editor.trigger('keydown',{key:'Enter',isComposing:true});
  expect(wrapper.find('[data-testid="proofread-inline"]').exists()).toBe(true);
  expect(localStorage.length).toBe(0);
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
  expect(localStorage.length).toBe(0);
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
