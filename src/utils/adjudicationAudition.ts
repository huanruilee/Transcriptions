import {auditionWindow} from './adjudication';
export interface YoutubeAuditionPlayer {
  seekTo(time:number,allowSeekAhead:boolean):void; playVideo():void; pauseVideo():void;
  getCurrentTime():number; getPlayerState():number; unMute?:()=>void;
}
export function createAuditionController(status:(message:string)=>void) {
 let cleanup:(()=>void)|null=null;
 function stop(){const active=cleanup!==null;cleanup?.();cleanup=null;return active;}
 function start(input:{start:number;audio?:HTMLAudioElement|null;youtube?:YoutubeAuditionPlayer|null}) {
  stop();
  const window=auditionWindow(input.start);
  const {audio,youtube}=input;
  if(!audio&&!youtube){status('音檔不可用或 YouTube 尚未就緒，無法試聽。');return;}
  let disposed=false,playing=false,lastTime=window.start,lastProgress=Date.now();
  let interval:ReturnType<typeof setInterval>;
  const pause=()=>{try{if(audio)audio.pause();else youtube?.pauseVideo();}catch{}};
  const finish=(message:string)=>{if(disposed)return;stop();status(message);};
  const onError=()=>finish('音檔不可用，無法試聽；未標記為已聽。');
  const play=()=>{
   if(disposed)return;
   try{
    if(audio){audio.currentTime=window.start;void audio.play().catch(onError);}
    else {youtube!.unMute?.();youtube!.seekTo(window.start,true);youtube!.playVideo();}
   }catch{onError();}
  };
  cleanup=()=>{disposed=true;clearInterval(interval);audio?.removeEventListener('loadedmetadata',play);audio?.removeEventListener('error',onError);pause();};
  status(`試聽準備中：${window.start.toFixed(1)}–${window.end.toFixed(1)} 秒（不自動標記已聽）`);
  interval=setInterval(()=>{
   try{
    const time=audio?audio.currentTime:youtube!.getCurrentTime();
    const isPlaying=audio?!audio.paused:youtube!.getPlayerState()===1;
    // Require observed playback near the requested window before trusting a clock.
    if(isPlaying && time>=window.start-.5 && time<=window.end+.5)playing=true;
    if(isPlaying && time>window.end+.5){finish('已超出試聽範圍，自動停止；請重新試聽。');return;}
    if(playing && time>=window.end){finish('試聽已自動停止；裁決依據請自行選擇。');return;}
    if(time!==lastTime && isPlaying){lastTime=time;lastProgress=Date.now();}
    if(Date.now()-lastProgress>10000)finish('媒體未開始或已停滯，無法完成試聽；請確認音檔／YouTube 可用。');
   }catch{onError();}
  },50);
  if(audio){audio.addEventListener('error',onError);if(audio.readyState>=1)play();else{audio.addEventListener('loadedmetadata',play,{once:true});audio.load();}}
  else play();
 }
 return {start,stop};
}
