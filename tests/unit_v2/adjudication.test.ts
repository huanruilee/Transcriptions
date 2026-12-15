import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import TransitionNote from '../../src/components/TransitionNote.vue';
import { auditionWindow, createCorrectionEvents, cleanSelectionCopy, issueLink } from '../../src/utils/adjudication';
const row:any={courseId:'c',sessionId:'07',sentenceId:'s',text:'樂壽',wrong:'樂壽',correct:'樂受',confidence:'unambiguous',start:0.5,end:9,expectedTextHash:'a'.repeat(64),offsets:[0],context:{before:'前',after:'後'}};
describe('Stage 4a',()=>{
 it('candidate notes preserve original and fail closed for all other tiers',()=>{
  for(const tier of ['初稿','已發布','定稿','unknown']) expect(mount(TransitionNote,{props:{text:'樂壽',candidates:[row],tier,hidden:false}}).find('[data-note]').exists()).toBe(false);
  const w=mount(TransitionNote,{props:{text:'樂壽',candidates:[row],tier:'待閱校版',hidden:false}});
  expect(w.text()).toBe('樂壽');expect(w.find('[data-note]').attributes('data-note')).toBe('[疑:樂受]');
 });
 it('hidden and guarded candidates never annotate',()=>{
  expect(mount(TransitionNote,{props:{text:'樂壽',candidates:[row],tier:'待閱校版',hidden:true}}).find('[data-note]').exists()).toBe(false);
  expect(mount(TransitionNote,{props:{text:'樂壽',candidates:[{...row,confidence:'context-guarded'}],tier:'待閱校版',hidden:false}}).find('[data-note]').exists()).toBe(false);
 });
 it('selection copy strips only transition notes and preserves newlines',()=>{
  expect(cleanSelectionCopy('原詞[疑:樂受]\n後句')).toBe('原詞\n後句');
 });
 it('audition clamps the start, stops at start+2 and rejects invalid times',()=>{
  expect(auditionWindow(0.5)).toEqual({start:0,end:2.5});
  expect(auditionWindow(10)).toEqual({start:9,end:12});
  expect(()=>auditionWindow(NaN)).toThrow();
 });
 it('exports immutable exact hash, explicit decisions and identity; issue uses actual JSON',()=>{
  const events=createCorrectionEvents([{candidate:row,decision:'change',basis:'lexicon'}],'Lee');
  expect(events[0]).toMatchObject({courseId:'c',sessionId:'07',sentenceId:'s',start:.5,wrong:'樂壽',correct:'樂受',expectedTextHash:'a'.repeat(64),decision:'change',basis:'lexicon',decidedBy:'Lee'});
  expect(events[0].eventId).toBeTruthy();expect(Date.parse(events[0].decidedAt)).not.toBeNaN();
  expect(new URL(issueLink(events)!).searchParams.get('body')).toContain(JSON.stringify(events,null,2));
  expect(()=>createCorrectionEvents([{candidate:row,decision:'change',basis:'lexicon'}],' ')).toThrow();
  expect(issueLink(Array(100).fill(events[0]))).toBeNull();
 });
});
