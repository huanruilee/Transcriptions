#!/usr/bin/env python3
"""Cut windows from session_01.mp3 and ask local whisper service (large-v3-turbo)."""
import json, subprocess, sys, urllib.request, uuid, os, pathlib

AUDIO = "/home/henry/.hermes/cache/scratch/s01/session_01.mp3"
OUT = pathlib.Path("/home/henry/.hermes/cache/scratch/s01/asr")
OUT.mkdir(exist_ok=True)
URL = "http://127.0.0.1:8010/v1/audio/transcriptions"

def mmss(s):
    return f"{int(s)//60}:{int(s)%60:02d}"

def run(label, a, b, prompt=None):
    wav = OUT / f"{label}.wav"
    subprocess.run(["ffmpeg","-y","-v","error","-ss",str(a),"-t",str(b-a),"-i",AUDIO,
                    "-ar","16000","-ac","1",str(wav)], check=True)
    cmd = ["curl","-sS","--max-time","300","-X","POST",URL,
           "-F",f"file=@{wav}","-F","language=zh","-F","response_format=verbose_json",
           "-F","beam_size=10","-F","temperature=0","-F","vad_filter=true",
           "-F","condition_on_previous_text=false"]
    if prompt:
        cmd += ["-F", f"initial_prompt={prompt}"]
    raw = subprocess.run(cmd, capture_output=True, text=True, check=True).stdout
    try:
        d = json.loads(raw)
    except Exception:
        print(label, "BAD", raw[:300]); return
    segs = d.get("segments", [])
    print(f"### {label} [{mmss(a)}-{mmss(b)}] {d.get('text','').strip()}")
    for s in segs:
        print(f"   {a+s.get('start',0):.1f}-{a+s.get('end',0):.1f}: {s.get('text','').strip()}")
    (OUT / f"{label}.json").write_text(json.dumps(d, ensure_ascii=False, indent=1))

if __name__ == "__main__":
    wins = json.load(open(sys.argv[1]))
    for w in wins:
        run(w["label"], w["a"], w["b"], w.get("prompt"))
