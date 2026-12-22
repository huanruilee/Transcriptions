import {createPinia,setActivePinia} from 'pinia';
import {readFileSync} from 'node:fs';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {defineComponent,ref} from 'vue';
import {mount,flushPromises} from '@vue/test-utils';
import {useAdjudication} from '../../src/composables/useAdjudication';

// Execute the actual App handler with its media dependencies, including synchronous cleanup.
const handler=readFileSync('src/App.vue','utf8')
 .split('function toggleMediaPlay() {')[1].split('\nfunction isSameAudioSrc')[0]
 .replace(/ as HTMLAudioElement/g,'');
function toggle(api:ReturnType<typeof useAdjudication>,type:string,playing:{value:boolean},play:()=>void,pause:()=>void){
 new Function('adjudication','activeMediaType','isMediaPlaying','playMedia','pauseMedia',handler.slice(0,handler.lastIndexOf('}')))(api,{value:type},playing,play,pause);
}
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();document.body.innerHTML='';});
describe('play/pause cancels bounded audition',()=>{
 it.each(['playing','paused','loading','session-loading'])('audio %s stays paused without restarting',async state=>{
  vi.useFakeTimers();
  const c={courseId:'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770',sessionId:'07',sentenceId:'s',text:'原文',start:10};
  vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({version:1,courseId:c.courseId,candidates:[c]})})));
  const audio=document.createElement('audio');audio.id='audio-element';document.body.append(audio);let paused=true;
  Object.defineProperties(audio,{readyState:{value:state==='loading'?0:1},paused:{get:()=>paused}});
  audio.play=vi.fn(async()=>{paused=false;});audio.pause=vi.fn(()=>{paused=true;});audio.load=vi.fn();
  let api!:ReturnType<typeof useAdjudication>;let complete=()=>{};
  const sessionId=ref(state==='session-loading'?'06':'07');
  const wrapper=mount(defineComponent({setup(){setActivePinia(createPinia());api=useAdjudication({courseId:()=>c.courseId,sessionId,sentences:()=>[{id:'s',text:c.text}],mediaType:()=> 'audio/mp3',audioUrl:()=> 'audio.mp3',youtube:()=>null,loadSession:()=>new Promise<void>(resolve=>{complete=()=>{sessionId.value='07';resolve();};})});return()=>null;}}));
  await flushPromises();const pending=api.playCandidate(c);
  if(state!=='session-loading')await pending;
  if(state==='paused')audio.pause();
  const calls=vi.mocked(audio.play).mock.calls.length;
  toggle(api,'audio/mp3',{value:!paused},vi.fn(),vi.fn());
  complete();await pending;audio.dispatchEvent(new Event('loadedmetadata'));vi.advanceTimersByTime(11000);
  expect(paused).toBe(true);expect(audio.play).toHaveBeenCalledTimes(calls);
  // Once cancelled, ordinary playback toggles in both directions.
  toggle(api,'audio/mp3',{value:false},vi.fn(),vi.fn());expect(paused).toBe(false);
  toggle(api,'audio/mp3',{value:true},vi.fn(),vi.fn());expect(paused).toBe(true);
  wrapper.unmount();
 });
 it.each([true,false])('YouTube playing=%s cancels without restarting, then toggles normally',async initiallyPlaying=>{
  vi.useFakeTimers();const c={courseId:'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770',sessionId:'07',sentenceId:'s',text:'原文',start:10};
  vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({version:1,courseId:c.courseId,candidates:[c]})})));
  const playing={value:false};const play=vi.fn(()=>{playing.value=true;});const pause=vi.fn(()=>{playing.value=false;});
  const youtube={seekTo:vi.fn(),playVideo:play,pauseVideo:pause,getCurrentTime:()=>9,getPlayerState:()=>playing.value?1:2};
  let api!:ReturnType<typeof useAdjudication>;
  const wrapper=mount(defineComponent({setup(){setActivePinia(createPinia());api=useAdjudication({courseId:()=>c.courseId,sessionId:ref('07'),sentences:()=>[{id:'s',text:c.text}],mediaType:()=> 'video/youtube',audioUrl:()=>'',youtube:()=>youtube,loadSession:async()=>{}});return()=>null;}}));
  await flushPromises();await api.playCandidate(c);playing.value=initiallyPlaying;
  toggle(api,'video/youtube',playing,play,pause);
  expect(playing.value).toBe(false);expect(play).toHaveBeenCalledTimes(1);expect(vi.getTimerCount()).toBe(0);
  toggle(api,'video/youtube',playing,play,pause);expect(playing.value).toBe(true);
  toggle(api,'video/youtube',playing,play,pause);expect(playing.value).toBe(false);
  wrapper.unmount();
 });
});
