#!/usr/bin/env python3
"""faster-whisper GPU ASR server — OpenAI-compatible /v1/audio/transcriptions.

Runs ctranslate2 + faster-whisper on CUDA (GX10 GB10 sm_121 via sm_100 + PTX JIT).
Validated 2026-08-26: RTF ~0.017 (59x realtime, int8).
"""
import os
import time
import tempfile

from flask import Flask, request, jsonify

app = Flask(__name__)

MODEL_NAME = os.environ.get("WHISPER_MODEL", "faster-whisper-large-v3-turbo")
DEVICE = os.environ.get("WHISPER_DEVICE", "cuda")
COMPUTE = os.environ.get("WHISPER_COMPUTE", "int8")
PORT = int(os.environ.get("PORT", "8010"))

_model = None
_backend = "cuda" if DEVICE.startswith("cuda") else "cpu"


def _get_model():
    global _model
    if _model is None:
        from faster_whisper import WhisperModel
        _model = WhisperModel(MODEL_NAME, device=DEVICE, compute_type=COMPUTE)
        # warmup
    return _model


@app.get("/health")
@app.get("/healthz")
def health():
    gpu = None
    try:
        import ctranslate2
        gpu = ctranslate2.get_cuda_device_count()
    except Exception:
        pass
    loaded = _model is not None
    return jsonify({
        "status": "ok",
        "backend": _backend,
        "model": MODEL_NAME,
        "compute_type": COMPUTE,
        "device": DEVICE,
        "gpu_count": gpu,
        "model_loaded": loaded,
    })


@app.get("/v1/models")
def models():
    return jsonify({
        "object": "list",
        "data": [
            {
                "id": MODEL_NAME,
                "object": "model",
                "owned_by": "openai-compat",
            }
        ],
    })


@app.post("/v1/audio/transcriptions")
def transcriptions():
    # audio file
    audio_file = None
    if "file" in request.files:
        audio_file = request.files["file"]
    elif "file" in request.form:
        # server-side path form: {"file": "/tmp/foo.wav"}
        path = request.form["file"]
        if not os.path.exists(path):
            return jsonify({"error": {"message": f"file not found: {path}"}}), 400
        audio_file = path
    else:
        return jsonify({"error": {"message": "no audio file provided (multipart 'file' or form 'file' path)"}}), 400

    model = _get_model()
    t0 = time.perf_counter()

    # if in-memory upload, write to temp
    if hasattr(audio_file, "save"):
        suffix = os.path.splitext(audio_file.filename or "audio.wav")[1] or ".wav"
        tmp = tempfile.NamedTemporaryFile(suffix=suffix, delete=False)
        audio_file.save(tmp.name)
        audio_file = tmp.name

    language = request.form.get("language") or None
    task = request.form.get("task", "transcribe")
    response_format = request.form.get("response_format", "json")

    # --- Hallucination guard (2026-08-30, see audio-transcription SKILL §Whisper Hallucination 防護) ---
    # Whisper 在靜音段會 hallucinate 出 YouTube CTA / 亂碼英文。預設全開啟防護。
    # 注意：condition_on_previous_text=True 是 faster-whisper 預設；改 False 會犧牲長句 consistency
    # （如性法師影片實測：B 版「緣起性空」→「緣起信空」錯 3 次），故保留 True。
    vad_filter = request.form.get("vad_filter", "true").lower() in ("1", "true", "yes")
    condition_on_previous_text = request.form.get("condition_on_previous_text", "true").lower() in ("1", "true", "yes")
    no_speech_threshold = float(request.form.get("no_speech_threshold", "0.6"))
    vad_min_silence_ms = int(request.form.get("vad_min_silence_duration_ms", "500"))
    vad_speech_pad_ms = int(request.form.get("vad_speech_pad_ms", "200"))

    prompt = request.form.get("initial_prompt") or request.form.get("prompt")
    patience = request.form.get("patience")
    repetition_penalty = request.form.get("repetition_penalty")
    compression_ratio_threshold = request.form.get("compression_ratio_threshold")
    temperature = request.form.get("temperature")

    transcribe_kwargs = dict(
        language=language,
        task=task,
        beam_size=int(request.form.get("beam_size", "1")),
        vad_filter=vad_filter,
        condition_on_previous_text=condition_on_previous_text,
        no_speech_threshold=no_speech_threshold,
    )
    if prompt:
        transcribe_kwargs["initial_prompt"] = prompt
    if patience:
        transcribe_kwargs["patience"] = float(patience)
    if repetition_penalty:
        transcribe_kwargs["repetition_penalty"] = float(repetition_penalty)
    if compression_ratio_threshold:
        transcribe_kwargs["compression_ratio_threshold"] = float(compression_ratio_threshold)
    if temperature:
        try:
            transcribe_kwargs["temperature"] = float(temperature)
        except ValueError:
            pass
    if vad_filter:
        transcribe_kwargs["vad_parameters"] = {
            "min_silence_duration_ms": vad_min_silence_ms,
            "speech_pad_ms": vad_speech_pad_ms,
        }

    segments, info = model.transcribe(audio_file, **transcribe_kwargs)
    # === FIX (2026-09-02): materialise the segments generator ONCE ===
    # faster-whisper returns a generator; iterating it consumes the stream.
    # The original code consumed it twice — once for text_parts, once for
    # verbose_json — leaving the second pass with an empty list.
    seg_list = list(segments)
    text_parts = [s.text.strip() for s in seg_list if s.text and s.text.strip()]
    text = " ".join(text_parts)
    elapsed = time.perf_counter() - t0
    rtf = elapsed / max(info.duration, 1e-6)

    if response_format == "text":
        return text + "\n", 200, {"Content-Type": "text/plain; charset=utf-8"}
    elif response_format == "verbose_json":
        return jsonify({
            "task": task,
            "language": info.language,
            "duration": info.duration,
            "segments": [
                {"id": i, "start": s.start, "end": s.end, "text": s.text.strip()}
                for i, s in enumerate(seg_list)
            ],
            "server_elapsed_s": elapsed,
            "rtf": rtf,
        })
    else:  # json (default)
        return jsonify({"text": text, "server_elapsed_s": elapsed, "rtf": rtf})


@app.post("/v1/audio/translations")
def translations():
    request.form["task"] = "translate"
    return transcriptions()


if __name__ == "__main__":
    # eager load model so first request is fast
    try:
        _get_model()
        print(f"[whisper-gpu] model {MODEL_NAME} loaded on {DEVICE} ({COMPUTE})", flush=True)
    except Exception as e:
        print(f"[whisper-gpu] eager load failed: {e}", flush=True)
    app.run(host="0.0.0.0", port=PORT, threaded=True)
