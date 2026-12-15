import {it,expect} from 'vitest';
import {mount} from '@vue/test-utils';
import AdjudicationPanel from '../../src/components/AdjudicationPanel.vue';
const row:any={courseId:'c',sessionId:'07',sentenceId:'s',text:'樂壽',wrong:'樂壽',correct:'樂受',confidence:'unambiguous',start:10,end:15,expectedTextHash:'a'.repeat(64),offsets:[0],context:{before:'前',after:'後'},source:'fixture'};
it('defaults guarded unchecked, supports per row, bulk decisions, exports only explicit verdicts',async()=>{
 const wrapper=mount(AdjudicationPanel,{props:{candidates:[row,{...row,sentenceId:'s2',confidence:'context-guarded'}],auditionStatus:''}});
 const checkboxes=wrapper.findAll('input[type="checkbox"]');expect((checkboxes[0].element as HTMLInputElement).checked).toBe(true);expect((checkboxes[1].element as HTMLInputElement).checked).toBe(false);
 await wrapper.find('input[placeholder="請填姓名"]').setValue('Lee');
 await wrapper.findAll('button').find(b=>b.text()==='勾選項全改')!.trigger('click');
 await wrapper.findAll('button').find(b=>b.text()==='產生事件 JSON')!.trigger('click');
 let events=JSON.parse((wrapper.find('textarea').element as HTMLTextAreaElement).value);expect(events).toHaveLength(1);expect(events[0].decision).toBe('change');
 await wrapper.findAll('.adjudication-row')[1].findAll('button').find(b=>b.text()==='待聽')!.trigger('click');
 expect(wrapper.find('textarea').exists()).toBe(false);
 await wrapper.findAll('button').find(b=>b.text()==='產生事件 JSON')!.trigger('click');
 events=JSON.parse((wrapper.find('textarea').element as HTMLTextAreaElement).value);expect(events).toHaveLength(2);expect(events[1].decision).toBe('pending-listen');
});
