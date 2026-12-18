import json
from faster_whisper.audio import decode_audio
from faster_whisper.vad import get_speech_timestamps,VadOptions
a=decode_audio('/tmp/repair15-batch0b-20261217/audio.mp3',sampling_rate=16000)
r={}
for lo,hi in [(1.9,45.78),(3256,3363.135)]:
 ss=get_speech_timestamps(a[int(lo*16000):int(hi*16000)],VadOptions(min_silence_duration_ms=900,speech_pad_ms=400))
 r[f'{lo}-{hi}']=[{'start':lo+x['start']/16000,'end':lo+x['end']/16000} for x in ss]
print(json.dumps(r))
