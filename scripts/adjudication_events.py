#!/usr/bin/env python3
"""Deterministic local adjudication writer shared by CLI and HTTP bridge."""
import argparse
import datetime as dt
import fcntl
import hashlib
import ipaddress
import json
import math
import os
from pathlib import Path
import re
import tempfile
import uuid
from urllib.parse import urlsplit

LEDGER = 'reviews/adjudication-events/applied-events.jsonl'
MAX_EVENTS = 200
MAX_BYTES = 262144
FIELDS = set('eventId courseId sessionId sentenceId start wrong correct expectedTextHash decision basis decidedBy decidedAt'.split())
RECOMPUTE = ['Review and synchronize contentOverview evidence quotes and sourceDigest with scripts/content_overview_pipeline.mjs (do not update digest alone)', 'Regenerate adjudication sidecars with scripts/adjudication_sidecar.mjs', 'Rebuild reader search data and publication exports with npm run build:v2; review study-guide and source-alignment artifacts before publication', 'Review correction dates and publication metadata with scripts/course_correction_dates.mjs']

def digest(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()

def allowed_origin(origin):
    if origin == 'https://huanruilee.github.io':
        return True
    try:
        url = urlsplit(origin or '')
        return (url.scheme == 'http' and url.hostname in ('localhost', '127.0.0.1', '::1')
                and url.path == '' and not url.query and not url.fragment
                and not url.username and not url.password and (url.port is None or 1 <= url.port <= 65535))
    except ValueError:
        return False

def authorized(peer, origin):
    try:
        return ipaddress.ip_address(peer).is_loopback and allowed_origin(origin)
    except ValueError:
        return False

def safe_path(root, relative, boundary):
    path = root / relative
    # Reject symlinks even when their destination happens to remain in the tree.
    if any(p.is_symlink() for p in (path, *path.parents)):
        raise ValueError('symlink path rejected')
    path = path.resolve()
    if not path.is_relative_to(boundary.resolve()) or path == boundary.resolve():
        raise ValueError('path escapes allowed directory')
    return path

def validate(event):
    if not isinstance(event, dict) or set(event) != FIELDS:
        raise ValueError('exact event schema required; unknown fields rejected')
    for key in FIELDS - {'start'}:
        if not isinstance(event[key], str):
            raise ValueError(f'{key} must be a string')
    uuid.UUID(event['eventId'])
    if not event['decidedBy'].strip():
        raise ValueError('decidedBy must not be empty')
    date = dt.datetime.fromisoformat(event['decidedAt'].replace('Z', '+00:00'))
    if date.tzinfo is None:
        raise ValueError('decidedAt timezone required')
    if type(event['start']) not in (int, float) or not math.isfinite(event['start']) or event['start'] < 0:
        raise ValueError('start must be a finite nonnegative number')
    if event['decision'] not in ('change', 'keep', 'pending-listen') or event['basis'] not in ('listened', 'lexicon', 'text'):
        raise ValueError('invalid decision or basis')
    if not re.fullmatch(r'[A-Za-z0-9_-]+', event['sessionId']):
        raise ValueError('invalid sessionId')
    if not event['sentenceId'] or not re.fullmatch(r'[a-f0-9]{64}', event['expectedTextHash']):
        raise ValueError('invalid sentenceId or expectedTextHash')

def replace_file(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix='.adjudication-', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        if path.exists():
            os.chmod(name, path.stat().st_mode & 0o777)
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)

def process_events(root, events, apply=False):
    root = Path(root).resolve()
    # One lock for both entry points, outside the repo; dry-run never writes repo files.
    lock = Path(tempfile.gettempdir()) / ('transcriptions-adjudication-' + digest(str(root)) + '.lock')
    with lock.open('a') as stream:
        fcntl.flock(stream, fcntl.LOCK_EX)
        return _process(root, events, apply)

def _process(root, events, apply):
    results = []
    current_id = None
    try:
        if not isinstance(events, list) or not 1 <= len(events) <= MAX_EVENTS:
            raise ValueError(f'events must be an array of 1..{MAX_EVENTS} items')
        ledger = safe_path(root, LEDGER, root / 'reviews')
        ledger_bytes = ledger.read_bytes() if ledger.exists() else b''
        seen = {}
        for line in ledger_bytes.splitlines():
            row = json.loads(line)
            key = str(uuid.UUID(row['eventId']))
            if key in seen:
                raise ValueError('ledger contains duplicate eventId')
            seen[key] = row['event']
        catalog = json.loads((root / 'courses/catalog.json').read_text(encoding='utf-8'))['courses']
        originals, documents, changed, changes, records = {}, {}, set(), set(), []
        for ev in events:
            current_id = ev.get('eventId') if isinstance(ev, dict) else None
            validate(ev)
            key = str(uuid.UUID(ev['eventId']))
            if key in seen:
                if seen[key] != ev:
                    raise ValueError('eventId conflicts with different content')
                results.append({'eventId':ev['eventId'], 'status':'skipped-duplicate'})
                continue
            matches = [c for c in catalog if c.get('id') == ev['courseId']]
            if len(matches) != 1 or not isinstance(matches[0].get('path'), str):
                raise ValueError('unknown or ambiguous courseId/path')
            course = safe_path(root, matches[0]['path'], root / 'courses')
            path = safe_path(root, str(course / 'sessions' / ('session_' + ev['sessionId'] + '.json')), root / 'courses')
            if path not in documents:
                originals[path] = path.read_bytes()
                documents[path] = json.loads(originals[path])
            sentences = [s for p in documents[path].get('paragraphs', []) for s in p.get('sentences', []) if s.get('id') == ev['sentenceId']]
            if len(sentences) != 1 or not isinstance(sentences[0].get('text'), str):
                raise ValueError('unknown or ambiguous sentenceId')
            sentence = sentences[0]
            # Validate every event against the original sentence, never an intermediate replacement.
            original = json.loads(originals[path])
            text = next(s['text'] for p in original['paragraphs'] for s in p['sentences'] if s['id'] == ev['sentenceId'])
            before = digest(text)
            if before != ev['expectedTextHash']:
                raise ValueError('expectedTextHash mismatch: text was revised')
            if ev['decision'] == 'change':
                lock_config = root / 'config/locked-sessions.json'
                if lock_config.exists():
                    locked = json.loads(lock_config.read_text(encoding='utf-8'))['locked']
                    if any(item.get('relativePath') == str(path.relative_to(root)) for item in locked):
                        raise ValueError('session is locked by config/locked-sessions.json')
                target = (path, ev['sentenceId'])
                if target in changes:
                    raise ValueError('multiple change events for one sentence rejected')
                if not ev['wrong'] or ev['wrong'] == ev['correct'] or ev['wrong'] not in text:
                    raise ValueError('wrong must occur and differ from correct')
                sentence['text'] = text.replace(ev['wrong'], ev['correct'])
                changes.add(target)
                changed.add(path)
            records.append({'eventId':ev['eventId'], 'event':ev, 'result':'applied', 'appliedAt':dt.datetime.now(dt.timezone.utc).isoformat(), 'beforeTextHash':before, 'afterTextHash':digest(sentence['text']) if ev['decision'] == 'change' else before})
            seen[key] = ev
            results.append({'eventId':ev['eventId'], 'status':'applied'})
        current_id = None
        if apply and records:
            if ledger_bytes and not ledger_bytes.endswith(b'\n'):
                ledger_bytes += b'\n'
            writes = {p:json.dumps(documents[p], ensure_ascii=False, indent=2).encode('utf-8') for p in changed}
            writes[ledger] = ledger_bytes + b''.join((json.dumps(r, ensure_ascii=False) + '\n').encode('utf-8') for r in records)
            backups = {p:p.read_bytes() if p.exists() else None for p in writes}
            completed = []
            try:
                for path, data in writes.items():
                    replace_file(path, data)
                    completed.append(path)
            except OSError:
                for path in reversed(completed):
                    if backups[path] is None:
                        path.unlink()
                    else:
                        replace_file(path, backups[path])
                raise
        return {'success':True, 'dryRun':not apply, 'results':results, 'recomputeRequired':RECOMPUTE if changed else [], 'changedFiles':[str(p.relative_to(root)) for p in sorted(changed)]}
    except (ValueError, KeyError, TypeError, OSError, StopIteration, OverflowError) as exc:
        # Nothing is reported as applied when validation aborts the transaction.
        return {'success':False, 'dryRun':not apply, 'results':[{'eventId':e.get('eventId') if isinstance(e, dict) else None,'status':'rejected','reason':str(exc) if (not current_id or isinstance(e,dict) and e.get('eventId')==current_id) else 'batch aborted'} for e in events] if isinstance(events,list) else [], 'error':str(exc), 'recomputeRequired':[]}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('events', type=Path)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    try:
        payload = json.loads(args.events.read_text(encoding='utf-8'))
        if isinstance(payload, dict) and set(payload) == {'events'}:
            payload = payload['events']
        result = process_events(args.root, payload, args.apply)
    except (ValueError, OSError) as exc:
        result = {'success':False,'error':str(exc),'results':[]}
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result['success'] else 1

if __name__ == '__main__':
    raise SystemExit(main())
