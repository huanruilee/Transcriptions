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

Rebuilding after delivery
-------------------------
Once the corrected body is delivered there are no shared starts left, so the
window plan cannot be re-derived from the body.  `--from-ledger
split_timing_ledger.json` rebuilds the same 38 windows from the ledger's `before`
times (the pre-pass state), verifies them against the committed `words.json`
(and the ledger's own `groups[].window`), and only then collects.  `--plan-only`
stops after that verification, so the plan can be reproduced without a GPU.

Usage
-----
    python3 collect_split_word_timings.py --audio /var/www/remote-audio/.../session_05.mp3
    python3 collect_split_word_timings.py --from-ledger session_05_build/split_timing_ledger.json \
        --audio /var/www/remote-audio/.../session_05.mp3
    python3 collect_split_word_timings.py --from-ledger session_05_build/split_timing_ledger.json \
        --plan-only
    python3 collect_split_word_timings.py --compact-existing      # old per-window files -> words.json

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
DEFAULT_LEDGER = B / 'split_timing_ledger.json'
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
        '共同欄位記於 index.json，逐窗檔只留該窗的資料。收集時逐段驗證 segment.text 等於其 '
        'words 串接（408/408），故邊界計算不依賴 text。')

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


def plan_from_ledger(ledger_path: Path, session, pad: float = PAD):
    """Rebuild the window plan from the ledger's pre-pass (`before`) timecodes.

    After delivery the body has no shared starts left, so this is the only way to
    reproduce the 38 windows.  `before.start` is the coarse ASR segment start of
    the group and `before.end` the segment end, so the window is exactly the one
    the original collection used.
    """
    ledger = json.loads(Path(ledger_path).read_text(encoding='utf-8'))
    duration = float(session['_meta']['audioSource']['durationSec'])
    groups, order = {}, []
    for entry in ledger.get('sentences') or []:
        gid = str(entry['evidence']).split('#')[-1]
        if gid not in groups:
            groups[gid] = {'groupId': gid, 'sentenceIds': [],
                           'start': float(entry['before']['start']),
                           'end': float(entry['before']['end'])}
            order.append(gid)
        g = groups[gid]
        g['sentenceIds'].append(entry['id'])
        g['start'] = min(g['start'], float(entry['before']['start']))
        g['end'] = max(g['end'], float(entry['before']['end']))
    plan = []
    for gid in order:
        g = groups[gid]
        start = round(max(0.0, g['start'] - pad), 3)
        end = round(min(duration, g['end'] + pad), 3)
        plan.append({'groupId': gid, 'sentenceIds': g['sentenceIds'], 'start': start,
                     'end': end, 'clipSeconds': round(end - start, 3)})
    return ledger, plan


def verify_plan(plan, ledger, out_dir: Path):
    """The rebuilt plan must equal the ledger's recorded windows and words.json."""
    mismatches = []
    recorded = {g['groupId']: g.get('window') for g in ledger.get('groups') or []}
    words_path = Path(out_dir) / 'words.json'
    committed = {}
    if words_path.exists():
        doc = json.loads(words_path.read_text(encoding='utf-8'))
        committed = {g['groupId']: g for g in doc.get('groups') or []}
    for item in plan:
        gid = item['groupId']
        want = recorded.get(gid)
        if want is not None:
            if (abs(float(want['start']) - item['start']) > 1e-6
                    or abs(float(want['end']) - item['end']) > 1e-6):
                mismatches.append('%s: ledger window %s != rebuilt %s'
                                  % (gid, (want['start'], want['end']),
                                     (item['start'], item['end'])))
        if committed:
            rec = committed.get(gid)
            if rec is None:
                mismatches.append('%s: missing from committed words.json' % gid)
                continue
            win = rec['window']
            if (abs(float(win['start']) - item['start']) > 1e-6
                    or abs(float(win['end']) - item['end']) > 1e-6):
                mismatches.append('%s: committed window %s != rebuilt %s'
                                  % (gid, (win['start'], win['end']),
                                     (item['start'], item['end'])))
            if rec.get('sentenceIds') != item['sentenceIds']:
                mismatches.append('%s: committed sentenceIds differ' % gid)
    return mismatches, bool(committed)


def compact_segments(raw):
    """Project the container output onto what the boundary pass consumes.

    Kept: the per-segment transcript and every word's text/start/end.  Dropped:
    the per-word probability (not used by the alignment) and the container's JSON
    formatting.  The record is written minified because the review/commit budget
    for one transcription review batch is 256 KB of staged diff.  The segment text
    is verified to be the concatenation of that segment's words, so the boundary
    pass does not depend on it.
    """
    out = []
    for s in raw['segments']:
        words = [[w['w'], round(w['s'], 3), round(w['e'], 3)] for w in (s.get('words') or [])]
        joined = ''.join(w[0] for w in words).replace(' ', '')
        if s.get('text') is not None and joined != str(s['text']).replace(' ', ''):
            raise SystemExit('BLOCKED: segment text is not the concatenation of its words: %r'
                             % (s.get('text'),))
        out.append({'start': round(s['start'], 3), 'end': round(s['end'], 3),
                    'text': s.get('text', ''), 'words': words})
    return out


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--audio')
    ap.add_argument('--session', default=str(DEFAULT_SESSION))
    ap.add_argument('--out', default=str(B / 'timings'))
    ap.add_argument('--only', nargs='*', default=None,
                    help='collect only these group ids (first sentence id of the group)')
    ap.add_argument('--from-ledger', default=None,
                    help='rebuild the window plan from split_timing_ledger.json (before values) '
                         'instead of scanning the delivered body for shared starts')
    ap.add_argument('--plan-only', action='store_true',
                    help='with --from-ledger: verify the rebuilt plan against the ledger and the '
                         'committed words.json, print it, and exit (no audio/GPU)')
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

    session_path = Path(args.session)
    session = json.loads(session_path.read_text(encoding='utf-8'))

    if args.from_ledger:
        ledger_path = Path(args.from_ledger)
        ledger, plan = plan_from_ledger(ledger_path, session)
        if args.only:
            wanted = set(args.only)
            plan = [p for p in plan if p['groupId'] in wanted]
            missing = wanted - {p['groupId'] for p in plan}
            if missing:
                raise SystemExit('unknown group ids: %s' % sorted(missing))
        mismatches, had_committed = verify_plan(plan, ledger, out_dir)
        print(json.dumps({'planSource': str(ledger_path), 'windows': len(plan),
                          'verifiedAgainstCommittedWords': had_committed,
                          'mismatches': mismatches}, ensure_ascii=False))
        if mismatches:
            raise SystemExit('BLOCKED: rebuilt plan disagrees with the evidence: %s'
                             % '; '.join(mismatches[:3]))
        if args.plan_only:
            print(json.dumps({'plan': plan}, ensure_ascii=False, indent=1))
            return 0
        if not args.audio:
            raise SystemExit('--audio is required unless --plan-only/--compact-existing is given')
        groups = [{'_gid': p['groupId'], '_ids': p['sentenceIds'], '_start': p['start'],
                   '_end': p['end']} for p in plan]
    else:
        if not args.audio:
            raise SystemExit('--audio is required unless --plan-only/--compact-existing is given')
        _, shared = load_groups(session_path)
        if args.only:
            wanted = set(args.only)
            shared = [g for g in shared if g[0]['id'] in wanted]
            missing = wanted - {g[0]['id'] for g in shared}
            if missing:
                raise SystemExit('unknown group ids: %s' % sorted(missing))
        if not shared:
            print('no shared-start groups; nothing to collect (use --from-ledger to rebuild the '
                  'plan for an already-corrected body)')
            return 0
        groups = [{'_gid': g[0]['id'], '_ids': [s['id'] for s in g],
                   '_start': max(0.0, min(s['start'] for s in g) - PAD),
                   '_end': min(float(session['_meta']['audioSource']['durationSec']),
                               max(s['end'] for s in g) + PAD)} for g in shared]

    audio = Path(args.audio)
    out_dir.mkdir(parents=True, exist_ok=True)
    audio_sha = sha256_file(audio)
    duration = float(session['_meta']['audioSource']['durationSec'])

    work = Path(tempfile.mkdtemp(prefix='s05tim_'))
    try:
        plan = []
        for group in groups:
            gid = group['_gid']
            start = max(0.0, group['_start'])
            end = min(duration, group['_end'])
            wav = work / ('%s.wav' % gid)
            subprocess.run(['ffmpeg', '-nostdin', '-y', '-hide_banner', '-loglevel', 'error',
                            '-i', str(audio), '-ss', '%.3f' % start, '-to', '%.3f' % end,
                            '-ac', '1', '-ar', str(RATE), str(wav)], check=True)
            plan.append({'groupId': gid, 'sentenceIds': group['_ids'],
                         'start': round(start, 3), 'end': round(end, 3),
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
                'sentenceIds': item['sentenceIds'],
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