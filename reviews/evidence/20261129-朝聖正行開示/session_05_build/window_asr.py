#!/usr/bin/env python3
"""Cut audio windows and re-run the existing GX10 Whisper service on them.

Used only for disputed passages (never to rewrite the whole lecture). Saves the
raw service response for each window so the machine output is auditable.

usage: window_asr.py <audio> <outdir> <label>:<start>:<end> [...]
"""
import json
import subprocess
import sys
from pathlib import Path

URL = 'http://100.113.144.100:8010/v1/audio/transcriptions'
MODEL = '/root/.cache/huggingface/hub/models--mobiuslabsgmbh--faster-whisper-large-v3-turbo/snapshots/0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf'
PROMPT = ('以下是台灣法師以繁體中文講述佛法開示的逐字稿，內容涉及緣起、四聖諦、菩提心、'
          '出離心、暇滿、無常、種姓、朝聖聖地。請以繁體中文輸出，只輸出聽到的內容。')


def run(audio, outdir, specs):
    outdir = Path(outdir)
    outdir.mkdir(parents=True, exist_ok=True)
    results = []
    for spec in specs:
        label, start, end = spec.split(':')
        start, end = float(start), float(end)
        wav = outdir / ('%s_%d_%d.wav' % (label, int(start), int(end)))
        subprocess.run(['ffmpeg', '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
                        '-i', audio, '-ss', str(start), '-to', str(end),
                        '-ac', '1', '-ar', '16000', str(wav)], check=True)
        r = subprocess.run(['curl', '-s', '-m', '600', '-X', 'POST', URL,
                            '-F', 'file=@%s' % wav, '-F', 'model=%s' % MODEL,
                            '-F', 'language=zh', '-F', 'response_format=verbose_json',
                            '-F', 'prompt=%s' % PROMPT], capture_output=True, text=True)
        try:
            data = json.loads(r.stdout)
        except Exception:
            data = {'error': 'non-json response', 'raw': r.stdout[:2000]}
        if isinstance(data, dict) and 'text' not in data and isinstance(data.get('segments'), list):
            data['text'] = ''.join(seg.get('text', '') for seg in data['segments'])
        rec = {'label': label, 'start': start, 'end': end, 'wav': str(wav),
               'engine': 'faster-whisper-large-v3-turbo @ gx10 whisper service 100.113.144.100:8010',
               'params': {'language': 'zh', 'response_format': 'verbose_json',
                          'prompt': PROMPT, 'sampleRate': 16000, 'channels': 1},
               'response': data}
        (outdir / ('%s.json' % label)).write_text(
            json.dumps(rec, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        text = data.get('text', data.get('error', ''))
        results.append({'label': label, 'start': start, 'end': end, 'text': text})
        print('[%s %.1f-%.1f] %s' % (label, start, end, text[:400]))
    (outdir / 'index.json').write_text(
        json.dumps(results, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return 0


if __name__ == '__main__':
    sys.exit(run(sys.argv[1], sys.argv[2], sys.argv[3:]))
