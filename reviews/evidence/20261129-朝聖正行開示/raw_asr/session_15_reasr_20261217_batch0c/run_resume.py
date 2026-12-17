from pathlib import Path
import subprocess,json,time,datetime
p=Path.home()/'repair15-batch0c-evidence-20261217';runs=[]
for i in range(8,12):
 for attempt,prev in enumerate(['true','false']):
  t=time.monotonic();start=datetime.datetime.now(datetime.timezone.utc).isoformat()
  cmd=['docker','exec','-e',f'ASR_PART={i}','-e',f'ASR_PREVIOUS={prev}','-e','ASR_CACHE_DIR=/tmp/repair15-batch0c-20261217/chunks','whisper-gpu-service','timeout','--signal=TERM','--kill-after=10','900','python3','/tmp/repair15-batch0c-20261217/resume.py','/tmp/repair15-batch0b-20261217/audio.mp3',f'/tmp/repair15-batch0c-20261217/part{i}.json','/tmp/repair15-batch0b-20261217/prompt.txt']
  with (p/f'part{i}-attempt{attempt}.log').open('w') as f:r=subprocess.run(cmd,stdout=f,stderr=subprocess.STDOUT)
  runs.append(dict(part=i,start=start,seconds=time.monotonic()-t,exit_code=r.returncode,condition_on_previous_text=prev=='true'))
  (p/'resume-runs.json').write_text(json.dumps(runs,indent=2))
  print(runs[-1],flush=True)
  if r.returncode==0:break
  if r.returncode!=124 or attempt==1:raise SystemExit('BLOCKED')
 else:raise SystemExit('BLOCKED')
 subprocess.run(['docker','cp',f'whisper-gpu-service:/tmp/repair15-batch0c-20261217/chunks/chunk_{i:03d}.json',str(p/f'chunk_{i:03d}.json')],check=True)
print('COMPLETE',flush=True)
