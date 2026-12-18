#!/usr/bin/env python3
"""第15講（大涅槃寺）新鮮重跑 ASR：faster-whisper full large-v3（非 turbo）。

在容器內執行；模型路徑為本地 snapshot（容器 HF_HUB_OFFLINE=1，不可給模型名）。
逐 chunk 快取到 CACHE_DIR，可中斷續跑；最後輸出單一 JSON（含 chunk 編號與全域時間）。

用法（容器內）：
  python3 /tmp/asr15.py <mp3> <out.json> <prompt_file>
"""
import json
import os
import sys
import time
from pathlib import Path

from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio

SR = 16000
CHUNK_SEC = 300
MODEL_PATH = os.environ.get(
    "ASR_MODEL_PATH",
    "/root/.cache/huggingface/hub/models--Systran--faster-whisper-large-v3/"
    "snapshots/edaa852ec7e145841d8ffdb056a99866b5f0a478",
)
CACHE_DIR = Path(os.environ.get("ASR_CACHE_DIR", "/tmp/asr15_chunks"))


def main():
    src, out, prompt_file = sys.argv[1], sys.argv[2], sys.argv[3]
    prompt = Path(prompt_file).read_text(encoding="utf-8").strip()
    compute = os.environ.get("WHISPER_COMPUTE_TYPE", "float16")
    CACHE_DIR.mkdir(parents=True, exist_ok=True)

    t0 = time.perf_counter()
    model = WhisperModel(MODEL_PATH, device="cuda", compute_type=compute)
    load_s = time.perf_counter() - t0

    t0 = time.perf_counter()
    audio = decode_audio(src, sampling_rate=SR)
    decode_s = time.perf_counter() - t0
    total = len(audio) / SR
    n_chunks = (len(audio) + CHUNK_SEC * SR - 1) // (CHUNK_SEC * SR)
    print(f"model={MODEL_PATH} load={load_s:.1f}s decode={decode_s:.1f}s "
          f"dur={total:.1f}s chunks={n_chunks}", flush=True)

    all_segs = []
    for i in [int(os.environ["ASR_PART"])]:
        cache = CACHE_DIR / f"chunk_{i:03d}.json"
        lo = i * CHUNK_SEC * SR
        hi = min(lo + CHUNK_SEC * SR, len(audio))
        offset = lo / SR
        if cache.exists():
            payload = json.loads(cache.read_text(encoding="utf-8"))
            print(f"[chunk {i+1}/{n_chunks}] cached segs={len(payload['segments'])}", flush=True)
        else:
            t1 = time.perf_counter()
            segments, info = model.transcribe(
                audio[lo:hi],
                language="zh",
                beam_size=10,
                temperature=0,
                initial_prompt=prompt,
                repetition_penalty=1.05,
                condition_on_previous_text=os.environ.get("ASR_PREVIOUS", "true") == "true",
                no_speech_threshold=0.6,
                compression_ratio_threshold=2.4,
                vad_filter=True,
                vad_parameters=dict(min_silence_duration_ms=900, speech_pad_ms=400),
            )
            segs = []
            for s in segments:
                txt = s.text or ""
                if not txt.strip():
                    continue
                segs.append({
                    "start": round(s.start, 3),
                    "end": round(s.end, 3),
                    "text": txt,
                    "no_speech_prob": round(float(getattr(s, "no_speech_prob", 0.0)), 4),
                    "avg_logprob": round(float(getattr(s, "avg_logprob", 0.0)), 4),
                    "compression_ratio": round(float(getattr(s, "compression_ratio", 0.0)), 3),
                })
            payload = {"chunk": i, "offset": offset, "segments": segs,
                       "elapsed": round(time.perf_counter() - t1, 1),
                       "duration": round((hi - lo) / SR, 3)}
            cache.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
            print(f"[chunk {i+1}/{n_chunks}] done segs={len(segs)} "
                  f"elapsed={payload['elapsed']}s", flush=True)
        for s in payload["segments"]:
            all_segs.append({**s,
                             "start": round(offset + s["start"], 3),
                             "end": round(offset + s["end"], 3),
                             "chunk": i})

    elapsed = time.perf_counter() - t0
    doc = {
        "source": src,
        "model": MODEL_PATH,
        "engine": f"faster-whisper large-v3 (Systran) cuda {compute}",
        "params": {"beam_size": 10, "temperature": 0, "repetition_penalty": 1.05,
                   "condition_on_previous_text": True, "no_speech_threshold": 0.6,
                   "compression_ratio_threshold": 2.4, "vad_filter": True,
                   "vad_min_silence_ms": 900, "vad_speech_pad_ms": 400,
                   "language": "zh", "chunk_seconds": CHUNK_SEC,
                   "initial_prompt": prompt},
        "duration": round(total, 3),
        "n_chunks": n_chunks,
        "total_segments": len(all_segs),
        "elapsed_seconds": round(elapsed, 1),
        "rtf": round(elapsed / max(total, 1e-6), 4),
        "segments": all_segs,
    }
    Path(out).write_text(json.dumps(doc, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"DONE segs={len(all_segs)} rtf={doc['rtf']} -> {out}", flush=True)


if __name__ == "__main__":
    main()
