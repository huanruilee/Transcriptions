import { it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import ReaderFigure from '../../src/components/ReaderFigure.vue';
import { readerFigures } from '../../src/utils/readerFigures';
const f = { id: 'figure-1', image:'figures/session_26/a.webp', width:1280, height:720, caption:'第26講投影片', videoTimeSec:2460, transcriptTimeSec:2439.2, source:{videoId:'HAiJ0WAWB_s',label:'影片來源'},frameSha256:'a'.repeat(64) };
it('uses the deployed base and same course only; permits honest beyond-audio mapping', () => {
 expect(readerFigures([f], 'courses/三主要道', '/Transcriptions/')[0]).toMatchObject({imageUrl:'/Transcriptions/courses/三主要道/figures/session_26/a.webp',sourceUrl:'https://www.youtube.com/watch?v=HAiJ0WAWB_s&t=2460s'});
 for (const course of ['../courses/x','courses/../x','courses/x/y','https://evil/x','courses/x%2f..','courses/x?y']) expect(readerFigures([f],course)).toEqual([]);
 for (const base of ['//evil/','https://evil/','/../','/%2f/']) expect(readerFigures([f],'courses/三主要道',base)).toEqual([]);
 for (const value of [undefined,null,{},'x']) expect(readerFigures(value,'courses/三主要道')).toEqual([]);
});
it('rejects malformed scalar metadata and source injection', () => {
 for (const patch of [{width:Infinity},{height:1.5},{height:10001},{videoTimeSec:NaN},{transcriptTimeSec:-1},{frameSha256:'bad'},{id:'x/y'},{source:null},{source:{videoId:'javascript:',label:'x'}},{source:{videoId:'HAiJ0WAWB_s',label:''}}]) expect(readerFigures([{...f,...patch}],'courses/三主要道')).toEqual([]);
});
it('deduplicates figure IDs within a sentence', () => {
 expect(readerFigures([f, f], 'courses/三主要道')).toHaveLength(1);
});
it('formats hour-long source timestamps', () => {
 const figure = readerFigures([{...f, videoTimeSec:3661}], 'courses/三主要道')[0];
 const wrapper = mount(ReaderFigure, {props:{figure}});
 try { expect(wrapper.find('a').text()).toContain('01:01:01'); } finally { wrapper.unmount(); }
});
it('resets the broken-image state when its asset changes', async () => {
 const first = readerFigures([f],'courses/三主要道')[0];
 const wrapper = mount(ReaderFigure,{props:{figure:first}});
 try {
  await wrapper.find('img').trigger('error');
  expect(wrapper.find('img').exists()).toBe(false);
  await wrapper.setProps({figure:{...first,imageUrl:'/courses/三主要道/figures/session_26/b.webp'}});
  expect(wrapper.find('img').attributes('src')).toContain('/b.webp');
 } finally { wrapper.unmount(); }
});
