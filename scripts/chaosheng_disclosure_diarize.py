#!/usr/bin/env python
"""diar_full.py — 對整檔音訊跑 pyannote 說話者分離，輸出 turns JSON。
用法: python diar_full.py <audio> <out_json>
環境: 強制 CPU（主機 torch cu126 不支援 GB10 的 sm_121；容器 ctranslate2 無 torch）
"""
import sys, os, json, time

os.environ["CUDA_VISIBLE_DEVICES"] = ""
audio, out_json = sys.argv[1], sys.argv[2]

from pyannote.audio import Pipeline
import torch

t0 = time.time()
pipe = Pipeline.from_pretrained("pyannote/speaker-diarization-3.1")
pipe.to(torch.device("cpu"))

import tempfile, subprocess
tmp = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
tmp.close()
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", audio,
                "-ac", "1", "-ar", "16000", tmp.name], check=True)

out = pipe(tmp.name)
# pyannote.audio 4.x 回傳 DiarizeOutput；3.x 直接回 Annotation
diar = getattr(out, "speaker_diarization", out)
rows = []
for turn, _, spk in diar.itertracks(yield_label=True):
    rows.append([round(turn.start, 2), round(turn.end, 2), spk])
rows.sort()
os.unlink(tmp.name)

os.makedirs(os.path.dirname(out_json), exist_ok=True)
with open(out_json, "w", encoding="utf-8") as f:
    json.dump({"audio": audio, "elapsedSec": round(time.time() - t0, 1),
               "turns": rows}, f, ensure_ascii=False)
print(json.dumps({"out": out_json, "turns": len(rows),
                  "elapsedSec": round(time.time() - t0, 1)}, ensure_ascii=False))
