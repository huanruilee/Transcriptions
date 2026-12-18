import pathlib,json,subprocess,requests,re,hashlib,time
E=pathlib.Path('/home/henry/repair25-asr-evidence-20261218')
params=dict(language='zh',response_format='verbose_json',condition_on_previous_text='false',repetition_penalty='1.15',temperature='0',initial_prompt='朝聖、領隊、結行、前行、法師、如性法師、歡喜遇見、憶念不忘、生戀慕心、正覺大塔、靈鷲山')
(E/'parameters.json').write_text(json.dumps({'endpoint':'http://127.0.0.1:8010/v1/audio/transcriptions','params':params,'capability':'Read running /app/server.py; all specified fields forwarded to model. First chunk is one live parameter probe. /openapi.json returned 404; no blind unsupported parameters.'},ensure_ascii=False,indent=2))
(E/'health.json').write_text(requests.get('http://127.0.0.1:8010/health').text)
def norm(t):return re.sub(r'[^\w]','',t)
def loops(segs):
 issues=[];last=None;run=0
 for s in segs:
  t=norm(s['text']);run=run+1 if t==last else 1;last=t
  if run>=5 or re.search(r'(.)\1{9,}',t) or re.search(r'(.{1,8})\1{5,}',t):issues.append(s)
 return issues
def trans(name,start,duration,parent=None):
 wav=E/(name+'.wav')
 subprocess.run(['ffmpeg','-nostdin','-v','error','-y','-ss',str(start),'-i','/home/henry/session25-clip2100-3060.mp3','-t',str(duration),'-ar','16000','-ac','1',str(wav)],check=True)
 t=time.time()
 with wav.open('rb') as f:r=requests.post('http://127.0.0.1:8010/v1/audio/transcriptions',data=params,files={'file':(wav.name,f,'audio/wav')},timeout=600)
 (E/(name+'.verbose_json')).write_bytes(r.content)
 r.raise_for_status();d=r.json();assert d.get('segments')
 item=dict(name=name,clipStart=start,originalStart=2100+start,duration=duration,parent=parent,httpStatus=r.status_code,elapsed=time.time()-t,loopIssues=loops(d['segments']))
 (E/(name+'.request.json')).write_text(json.dumps(dict(item,params=params),ensure_ascii=False,indent=2));print(json.dumps(item,ensure_ascii=False),flush=True)
 return item
manifest=[]
for i,start in enumerate(range(0,801,160)):
 item=trans(f'chunk{i+1:02}',start,min(165,960.026-start));manifest.append(item)
 if item['loopIssues']:
  end=start+item['duration'];substart=start;j=0
  while substart<end:
   j+=1;manifest.append(trans(f'chunk{i+1:02}-retry{j:02}',substart,min(60,end-substart),item['name']))
   if substart+60>=end:break
   substart+=55
 (E/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2))
print('DONE',flush=True)
