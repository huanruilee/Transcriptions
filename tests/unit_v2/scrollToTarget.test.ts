import {describe,it,expect,vi,afterEach} from 'vitest';
import {scrollToTarget} from '../../src/utils/scrollToTarget';
afterEach(()=>vi.restoreAllMocks());
describe('reader scrolling',()=>{
 it('animates nearby targets but jumps instantly across distant paragraphs',()=>{
  const target=document.createElement('div');target.scrollIntoView=vi.fn();
  vi.spyOn(window,'matchMedia').mockReturnValue({matches:false} as MediaQueryList);
  vi.spyOn(target,'getBoundingClientRect').mockReturnValue({top:innerHeight/2,height:0} as DOMRect);
  scrollToTarget(target);expect(target.scrollIntoView).toHaveBeenLastCalledWith({block:'center',behavior:'smooth'});
  vi.spyOn(target,'getBoundingClientRect').mockReturnValue({top:10000,height:20} as DOMRect);
  scrollToTarget(target);expect(target.scrollIntoView).toHaveBeenLastCalledWith({block:'center',behavior:'instant'});
 });
 it('respects reduced motion and explicit cross-session jumps',()=>{
  const target=document.createElement('div');target.scrollIntoView=vi.fn();
  vi.spyOn(window,'matchMedia').mockReturnValue({matches:true} as MediaQueryList);
  scrollToTarget(target);expect(target.scrollIntoView).toHaveBeenLastCalledWith({block:'center',behavior:'instant'});
  vi.spyOn(window,'matchMedia').mockReturnValue({matches:false} as MediaQueryList);
  scrollToTarget(target,{forceInstant:true});expect(target.scrollIntoView).toHaveBeenLastCalledWith({block:'center',behavior:'instant'});
  expect(()=>scrollToTarget(null)).not.toThrow();
 });
});
