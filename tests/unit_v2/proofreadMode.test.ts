import {loadReaderPreferences,saveReaderPreferences} from "../../src/utils/readerPersistence";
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
