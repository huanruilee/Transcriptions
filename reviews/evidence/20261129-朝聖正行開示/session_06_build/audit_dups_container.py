#!/usr/bin/env python3
"""Step 6b (runs inside whisper-gpu-service): re-decode each duplication candidate window.

Same model, deliberately different decode settings (greedy, no VAD, no cross-window
conditioning) so a whisper loop that produced the duplication is unlikely to reproduce
itself the same way. Same-source re-decoding is evidence about the audio, not proof.
"""
import json
import subprocess
import sys

from faster_whisper import WhisperModel

AUDIO = '/tmp/s06.mp3'
CAND = json.load(open(sys.argv[1], encoding='utf-8'))
MODEL = '/root/.cache/huggingface/hub/models--mobiuslabsgmbh--faster-whisper-large-v3-turbo/snapshots/0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf'

model = WhisperModel(MODEL, device="cuda", compute_type="int8")
out = []
for cand in CAND:
    st = max(0.0, cand['start'] - 0.6)
    dur = (cand['end'] - cand['start']) + 1.4
    wav = '/tmp/dup_win.wav'
    subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(st), '-t', str(dur), '-i', AUDIO,
                    '-ar', '16000', '-ac', '1', wav, '-y'], check=True)
    segs, info = model.transcribe(wav, language='zh', beam_size=1, vad_filter=False,
                                  condition_on_previous_text=False, word_timestamps=False)
    text = ''.join(s.text for s in segs).strip()
    out.append({'ids': cand['ids'], 'kind': cand['kind'], 'start': st, 'dur': round(dur, 2),
                'transcript': cand.get('unit') or cand.get('repeat'), 'asr2': text})
    print(json.dumps({cand['ids'][0]: text[:70]}, ensure_ascii=False), flush=True)
json.dump(out, open('/tmp/dup_audit.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
