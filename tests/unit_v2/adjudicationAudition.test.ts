import {afterEach,describe,expect,it,vi} from 'vitest';
import {createAuditionController} from '../../src/utils/adjudicationAudition';
afterEach(()=>vi.useRealTimers());
describe('bounded audition',()=>{
 it('YouTube seeks, plays, auto pauses at end and cleans up',()=>{
  vi.useFakeTimers();const messages:string[]=[];let time=9;
  const youtube={seekTo:vi.fn(),playVideo:vi.fn(),pauseVideo:vi.fn(),getCurrentTime:()=>time,getPlayerState:()=>1};
  const control=createAuditionController(m=>messages.push(m));control.start({start:10,youtube});
  expect(youtube.seekTo).toHaveBeenCalledWith(9,true);expect(youtube.playVideo).toHaveBeenCalled();
  vi.advanceTimersByTime(50);time=12;vi.advanceTimersByTime(50);expect(youtube.pauseVideo).toHaveBeenCalledTimes(1);expect(messages.at(-1)).toContain('自動停止');expect(vi.getTimerCount()).toBe(0);
 });
 it('audio metadata, rate-independent media window and cancellation prevent late playback',()=>{
  vi.useFakeTimers();const audio=document.createElement('audio');let time=0;let paused=true;
  Object.defineProperties(audio,{readyState:{value:0},currentTime:{get:()=>time,set:v=>time=v},paused:{get:()=>paused}});
  audio.load=vi.fn();audio.play=vi.fn(async()=>{paused=false;});audio.pause=vi.fn(()=>{paused=true;});
  const control=createAuditionController(()=>{});control.start({start:10,audio});expect(audio.play).not.toHaveBeenCalled();
  audio.dispatchEvent(new Event('loadedmetadata'));expect(time).toBe(9);expect(audio.play).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(50);time=12;vi.advanceTimersByTime(50);expect(audio.pause).toHaveBeenCalled();expect(vi.getTimerCount()).toBe(0);
  control.start({start:10,audio});control.stop();audio.dispatchEvent(new Event('loadedmetadata'));expect(audio.play).toHaveBeenCalledTimes(1);
 });
 it('unavailable and stalled media report failures rather than success',()=>{
  vi.useFakeTimers();const status=vi.fn();const control=createAuditionController(status);control.start({start:10});expect(status).toHaveBeenLastCalledWith(expect.stringContaining('無法試聽'));
  const youtube={seekTo:vi.fn(),playVideo:vi.fn(),pauseVideo:vi.fn(),getCurrentTime:()=>0,getPlayerState:()=>-1};
  control.start({start:10,youtube});vi.advanceTimersByTime(10100);expect(status).toHaveBeenLastCalledWith(expect.stringContaining('無法完成試聽'));expect(youtube.pauseVideo).toHaveBeenCalled();expect(vi.getTimerCount()).toBe(0);
 });
});
