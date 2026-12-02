#!/usr/bin/env python3
"""Collect word-level audio timings for sentences that share one ASR segment.

Why this exists
---------------
`build_session.py` cuts sentences on the punctuation layer and then copies the
covering ASR segment's start/end onto every sentence it produced.  When a coarse
whisper.cpp segment (28-30 s, whisper.cpp falls back to that length when it does
not find a pause) carries several sentences, those sentences all inherit the same
start, so the reader's synchronised playback can only ever land on the last one
(`src/composables/useTimeSync.ts::findSentenceIndexByTime` is an upper-bound
search).

The ASR evidence in `raw_asr/session_05.raw_asr.json` only has segment-level
timestamps, so a sub-segment boundary cannot be taken from it.  This collector
re-runs the *same audio* through the GX10 faster-whisper service with
`word_timestamps=True` (the service endpoint does not expose word timings, so the
model is driven directly inside the service container) and stores the raw word
timings as evidence.  `apply_split_timing.py` then aligns the stored words to the
delivered sentence texts and gives every sentence its own boundary.

Nothing here rewrites text: the collector only reads the session JSON to learn
which windows to cut, and writes evidence under `timings/`.

Usage
-----
    python3 collect_split_word_timings.py --audio /var/www/remote-audio/.../session_05.mp3 \
        [--session <session_05.json>] [--out timings] [--only seg-0401 ...]

Requires docker access to the `whisper-gpu-service` container (the same host
service `window_asr.py` posts to) and ffmpeg on the host.  Re-running is safe:
every window is rewritten from the audio and the audio sha256 is recorded.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

B = Path(__file__).resolve().parent
DEFAULT_SESSION = B.parents[3] / 'courses/20261129-朝聖正行開示/sessions/session_05.json'
CONTAINER = 'whisper-gpu-service'
MODEL_PATH = ('/root/.cache/huggingface/hub/'
              'models--mobiuslabsgmbh--faster-whisper-large-v3-turbo/'
              'snapshots/0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf')
PAD = 0.75          # seconds of context on each side of the coarse segment
RATE = 16000
ENGINE = 'faster-whisper large-v3-turbo (int8, cuda) @ GX10 whisper-gpu-service container'
PARAMS = {'language': 'zh', 'beam_size': 1, 'vad_filter': False,
          'condition_on_previous_text': True, 'word_timestamps': True,
          'sampleRate': RATE, 'channels': 1}
NOTE = ('詞級時間戳僅用於取得子句邊界；不改任何字詞。時間為相對於 window.start 的秒數；'
        'words 為 [詞, 起, 訖]，保留模型的逐段文字與逐詞時間，未保留逐詞機率（未用於邊界計算）。'
        '共同欄位記於 index.json，逐窗檔只留該窗的資料。')

CONTAINER_SCRIPT = r'''
import json, sys
from faster_whisper import WhisperModel
model = WhisperModel(sys.argv[1], device="cuda", compute_type="int8")
for wav in sys.argv[2:]:
    segs, info = model.transcribe(wav, language="zh", beam_size=1, vad_filter=False,
                                  condition_on_previous_text=True, word_timestamps=True)
    out = {"language": info.language, "duration": round(info.duration, 3), "segments": []}
    for s in segs:
        out["segments"].append({
            "start": round(s.start, 3), "end": round(s.end, 3), "text": s.text,
            "words": [{"w": w.word, "s": round(w.start, 3), "e": round(w.end, 3),
                       "p": round(float(w.probability), 3)} for w in (s.words or [])],
        })
    with open(wav.rsplit(".", 1)[0] + ".words.json", "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False)
    print("done", wav)
'''


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as fh:
        for block in iter(lambda: fh.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def load_groups(session_path: Path):
    """Return consecutive sentences that share one start, keyed by first id."""
    session = json.loads(session_path.read_text(encoding='utf-8'))
    rows = [s for p in session['paragraphs'] for s in p['sentences']]
    groups, run = [], []
    for row in rows:
        if run and round(row['start'], 2) == round(run[-1]['start'], 2):
            run.append(row)
            continue
        if len(run) > 1:
            groups.append(run)
        run = [row]
    if len(run) > 1:
        groups.append(run)
    return session, groups


def compact_segments(raw):
    """Project the container output onto what the boundary pass consumes.

    Kept: the per-segment transcript and every word's text/start/end.  Dropped:
    the per-word probability (not used by the alignment) and the container's
    JSON formatting.  The record is written minified because the review/commit
    budget for one transcription review batch is 256 KB of staged diff.
    """
    return [{'start': round(s['start'], 3), 'end': round(s['end'], 3),
             'text': s.get('text', ''),
             'words': [[w['w'], round(w['s'], 3), round(w['e'], 3)]
                       for w in (s.get('words') or [])]}
            for s in raw['segments']]


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--audio')
    ap.add_argument('--session', default=str(DEFAULT_SESSION))
    ap.add_argument('--out', default=str(B / 'timings'))
    ap.add_argument('--only', nargs='*', default=None,
                    help='collect only these group ids (first sentence id of the group)')
    ap.add_argument('--compact-existing', action='store_true',
                    help='merge existing per-window records (incl. the full container response) '
                         'into the committed single-file form; no audio/GPU needed')
    args = ap.parse_args(argv)

    out_dir = Path(args.out)
    if args.compact_existing:
        index_path = out_dir / 'index.json'
        meta = json.loads(index_path.read_text(encoding='utf-8')) if index_path.exists() else {}
        groups_out = []
        for path in sorted(out_dir.glob('seg-*.json')):
            record = json.loads(path.read_text(encoding='utf-8'))
            if 'response' in record:
                record['segments'] = compact_segments(record.pop('response'))
            groups_out.append({'groupId': record['groupId'],
                               'sentenceIds': record['sentenceIds'],
                               'window': record['window'],
                               'segments': record['segments']})
            path.unlink()
        if index_path.exists():
            index_path.unlink()
        doc = {'schema': 'chaosheng-split-word-timings/v3',
               'source': meta.get('source') or {},
               'engine': meta.get('engine') or ENGINE,
               'model': meta.get('model') or MODEL_PATH,
               'params': meta.get('params') or PARAMS,
               'note': NOTE,
               'groups': groups_out}
        (out_dir / 'words.json').write_text(
            json.dumps(doc, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
        print('compacted %d record(s) into %s' % (len(groups_out), out_dir / 'words.json'))
        return 0

    if not args.audio:
        raise SystemExit('--audio is required unless --compact-existing is given')
    audio = Path(args.audio)
    session_path = Path(args.session)
    out_dir.mkdir(parents=True, exist_ok=True)
    audio_sha = sha256_file(audio)

    session, groups = load_groups(session_path)
    duration = float(session['_meta']['audioSource']['durationSec'])
    if args.only:
        wanted = set(args.only)
        groups = [g for g in groups if g[0]['id'] in wanted]
        missing = wanted - {g[0]['id'] for g in groups}
        if missing:
            raise SystemExit('unknown group ids: %s' % sorted(missing))
    if not groups:
        print('no shared-start groups; nothing to collect')
        return 0

    work = Path(tempfile.mkdtemp(prefix='s05tim_'))
    try:
        plan = []
        for group in groups:
            gid = group[0]['id']
            start = max(0.0, min(s['start'] for s in group) - PAD)
            end = min(duration, max(s['end'] for s in group) + PAD)
            wav = work / ('%s.wav' % gid)
            subprocess.run(['ffmpeg', '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
                            '-i', str(audio), '-ss', '%.3f' % start, '-to', '%.3f' % end,
                            '-ac', '1', '-ar', str(RATE), str(wav)], check=True)
            plan.append({'groupId': gid, 'start': round(start, 3), 'end': round(end, 3),
                         'clipSeconds': round(end - start, 3), 'wav': wav})

        script = work / 'run_words.py'
        script.write_text(CONTAINER_SCRIPT, encoding='utf-8')
        subprocess.run(['docker', 'exec', CONTAINER, 'mkdir', '-p', '/tmp/s05tim'], check=True)
        subprocess.run(['docker', 'cp', str(script), '%s:/tmp/s05tim/run_words.py' % CONTAINER],
                       check=True)
        names = [p['wav'].name for p in plan]
        subprocess.run(['docker', 'cp', '%s/.' % work, '%s:/tmp/s05tim/' % CONTAINER], check=True)
        subprocess.run(['docker', 'exec', CONTAINER, 'python3', '/tmp/s05tim/run_words.py',
                        MODEL_PATH] + ['/tmp/s05tim/%s' % n for n in names], check=True)
        subprocess.run(['docker', 'cp', '%s:/tmp/s05tim/.' % CONTAINER, str(work)], check=True)

        groups_out = []
        for item in plan:
            gid = item['groupId']
            words_path = work / ('%s.words.json' % gid)
            raw = json.loads(words_path.read_text(encoding='utf-8'))
            groups_out.append({
                'groupId': gid,
                'sentenceIds': [s['id'] for s in groups[[g[0]['id'] for g in groups].index(gid)]],
                'window': {'start': item['start'], 'end': item['end'],
                           'clipSeconds': item['clipSeconds'], 'padSeconds': PAD},
                'segments': compact_segments(raw),
            })
        doc = {'schema': 'chaosheng-split-word-timings/v3',
               'source': {'path': str(audio), 'sha256': audio_sha},
               'engine': ENGINE, 'model': MODEL_PATH, 'params': PARAMS, 'note': NOTE,
               'groups': groups_out}
        (out_dir / 'words.json').write_text(
            json.dumps(doc, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
        print('collected %d windows -> %s' % (len(groups_out), out_dir))
        return 0
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
