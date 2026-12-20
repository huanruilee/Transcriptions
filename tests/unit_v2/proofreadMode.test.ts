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
  await wrapper.get('textarea').setValue('修正文');
  await wrapper.get('[data-action="edit"]').trigger('click');
  expect(wrapper.findAll('.proofread-row')).toHaveLength(0);
  wrapper.unmount();
  const restored=mount(ProofreadPanel,{props});
  expect((restored.findAll('textarea')[0].element as HTMLTextAreaElement).value).toBe('修正文');
  await restored.get('[data-testid="proofread-json"]').trigger('click');
  const data=JSON.parse((restored.get('[data-testid="proofread-export"]').element as HTMLTextAreaElement).value);
  expect(data.version).toBe(1);
  expect(data.corrections[0]).toMatchObject({course:'course-a',session:'01',segId:'seg-1',originalText:'原校文',correctedText:'修正文',action:'edit'});
  expect(Number.isNaN(Date.parse(data.corrections[0].time))).toBe(false);
  expect(sentences[0].rawText).toBe('原始');expect(sentences[0].text).toBe('原校文');
  const other=mount(ProofreadPanel,{props:{...props,session:'02'}});
  expect((other.findAll('textarea')[0].element as HTMLTextAreaElement).value).toBe('原校文');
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
