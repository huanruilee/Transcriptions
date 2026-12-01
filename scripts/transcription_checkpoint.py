#!/usr/bin/env python3
"""Local, immutable provenance checkpoints; not audio/content/release certification."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import sys

PHASES = ('source-ready', 'asr-usable', 'edited', 'body-frozen', 'review-ready', 'released')
SCHEMA = 'transcription-checkpoint/v1'


class Blocked(ValueError):
    pass


def require(ok, message):
    if not ok:
        raise Blocked(message)


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True,
                      separators=(',', ':'), allow_nan=False).encode('utf-8')


def digest(value):
    return hashlib.sha256(canonical(value)).hexdigest()


def nonempty(path):
    p = Path(path).resolve(strict=True)
    require(p.is_file() and p.stat().st_size > 0, f'missing/empty file: {p}')
    return p


def load(path):
    def pairs(items):
        result = {}
        for key, value in items:
            require(key not in result, f'duplicate JSON key: {key}')
            result[key] = value
        return result
    value = json.loads(nonempty(path).read_text(encoding='utf-8'), object_pairs_hook=pairs,
                       parse_constant=lambda x: (_ for _ in ()).throw(Blocked(f'nonfinite JSON: {x}')))
    return value


def file_ref(path):
    p = nonempty(path)
    h = hashlib.sha256()
    with p.open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            h.update(block)
    return {'path': str(p), 'sha256': h.hexdigest(), 'bytes': p.stat().st_size}


def check_ref(ref):
    require(file_ref(ref['path']) == ref, f'changed evidence: {ref["path"]}')


def write_new(path, value, text=False):
    """Never overwrite even an existing symlink; private local outputs only."""
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    data = value if text else json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + '\n'
    fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        f.write(data)


def text(value):
    return isinstance(value, str) and bool(value.strip())


def source_manifest(spec_path):
    spec = load(spec_path)
    require(isinstance(spec, dict), 'source spec must be object')
    for k in ('taskId', 'sessionId', 'engine', 'origin'):
        require(text(spec.get(k)), f'source spec requires {k}')
    require(spec['origin'] in ('gx10', 'mac-fallback', 'other-local'), 'unknown origin')
    require(isinstance(spec.get('params'), dict) and spec['params'], 'explicit nonempty params required')
    require(isinstance(spec.get('chunks'), list) and spec['chunks'], 'explicit chunks required')
    # Paths in the input spec are relative to the spec, never caller cwd.
    base = Path(spec_path).resolve().parent
    audio = file_ref(base / spec['audio'])
    raw = spec.get('rawAsr')
    require(isinstance(raw, list) and raw, 'raw ASR required (including Mac fallback)')
    raw_refs = [file_ref(base / p) for p in raw]
    require(len({r['path'] for r in [audio] + raw_refs}) == len(raw_refs) + 1,
            'audio/raw paths must be distinct')
    for r in raw_refs:
        try:
            raw_text = nonempty(r['path']).read_text(encoding='utf-8-sig')
        except UnicodeDecodeError as exc:
            raise Blocked(f"raw ASR must be UTF-8 text: {r['path']}") from exc
        require(text(raw_text), 'raw ASR is whitespace only')
    for chunk in spec['chunks']:
        require(isinstance(chunk, dict), 'chunk must be object')
        valid_range(chunk)
        require(isinstance(chunk.get('rawIndex'), int) and not isinstance(chunk['rawIndex'], bool)
                and 0 <= chunk['rawIndex'] < len(raw_refs), 'chunk rawIndex out of range')
    return {'schema': 'transcription-source/v1', 'claim': 'provenance-only-not-content-correctness',
            'spec': file_ref(spec_path), 'metadata': spec, 'audio': audio, 'rawAsr': raw_refs}


def verify_source(manifest):
    require(manifest.get('schema') == 'transcription-source/v1', 'unsupported source schema')
    check_ref(manifest['spec'])
    require(source_manifest(manifest['spec']['path']) == manifest, 'source manifest mismatch')


def valid_range(obj):
    a, b = obj.get('start'), obj.get('end')
    require(all(isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)
                for x in (a, b)) and 0 <= a <= b, 'invalid start/end range')


def sentences(session):
    """Explicit adapters: root paragraphs, transcript.paragraphs, root sentences."""
    require(isinstance(session, dict), 'session must be object')
    containers = []
    if 'paragraphs' in session:
        containers.append(session)
    if 'transcript' in session:
        require(isinstance(session['transcript'], dict) and 'paragraphs' in session['transcript'],
                'unsupported transcript body schema: requires paragraphs')
        containers.append(session['transcript'])
    if 'sentences' in session:
        containers.append({'paragraphs': [{'sentences': session['sentences']}]})
    require(len(containers) == 1, 'unsupported/ambiguous session body schema')
    paragraphs = containers[0]['paragraphs']
    require(isinstance(paragraphs, list) and paragraphs, 'empty paragraphs')
    rows = []
    for paragraph in paragraphs:
        require(isinstance(paragraph, dict) and isinstance(paragraph.get('sentences'), list)
                and paragraph['sentences'], 'paragraph requires nonempty sentences array')
        rows.extend(paragraph['sentences'])
    require(rows, 'empty sentences')
    ids = set()
    for row in rows:
        require(isinstance(row, dict) and text(row.get('id')), 'sentence id required')
        require(row['id'] not in ids, f'duplicate sentence id: {row["id"]}')
        ids.add(row['id'])
        require(text(row.get('text')), 'empty sentence text')
        valid_range(row)
        for key in ('reviewNeeded', 'reviewRequired'):
            require(key not in row or isinstance(row[key], bool), f'{key} must be boolean')
    return rows


def json_deep_equal(left, right):
    """JSON structural equality, with JS number semantics but distinct booleans."""
    if isinstance(left, bool) or isinstance(right, bool):
        return type(left) is type(right) and left == right
    if isinstance(left, (int, float)) and isinstance(right, (int, float)):
        return left == right
    if type(left) is not type(right):
        return False
    if isinstance(left, dict):
        return left.keys() == right.keys() and all(json_deep_equal(left[k], right[k]) for k in left)
    if isinstance(left, list):
        return len(left) == len(right) and all(json_deep_equal(a, b) for a, b in zip(left, right))
    return left == right


def source_divergences(qr):
    """Explicit nested/legacy adapter; neither spelling may hide invalid metadata."""
    review = qr.get('consolidatedReview', {})
    require(isinstance(review, dict), 'consolidatedReview must be object')
    has_nested = 'sourceDivergences' in review
    has_legacy = 'sourceDivergences' in qr
    for container in (review, qr):
        if 'sourceDivergences' in container:
            require(isinstance(container['sourceDivergences'], list), 'sourceDivergences must be array')
    if has_nested and has_legacy:
        require(json_deep_equal(review['sourceDivergences'], qr['sourceDivergences']),
                'sourceDivergences conflict between consolidatedReview and legacy field')
    return review['sourceDivergences'] if has_nested else qr['sourceDivergences'] if has_legacy else []


def pending(session):
    rows = sentences(session)
    items = []
    for row in rows:
        if row.get('reviewNeeded') is True or row.get('reviewRequired') is True:
            notes = list(dict.fromkeys(row[k] for k in ('reviewNote', 'uncertainty') if text(row.get(k))))
            items.append({'id': row['id'], 'start': row['start'], 'end': row['end'], 'notes': notes})
    qr = session.get('qualityReview', {})
    meta = session.get('_meta', {})
    require(isinstance(qr, dict) and isinstance(meta, dict), 'qualityReview/_meta must be objects')
    speaker = meta.get('speakerMarking', {})
    require(isinstance(speaker, dict), 'speaker metadata must be object')
    divergences = source_divergences(qr)
    gaps = speaker.get('untranscribedGaps', [])
    require(isinstance(divergences, list) and isinstance(gaps, list), 'divergences/gaps must be arrays')
    for entry in divergences + gaps:
        require(isinstance(entry, dict), 'divergence/gap must be object')
        valid_range(entry)
    # Explicit flags only: uncertainty without reviewNeeded is disclosed separately.
    unflagged = [{'id': r['id'], 'start': r['start'], 'end': r['end'], 'note': r['uncertainty']}
                 for r in rows if text(r.get('uncertainty')) and not
                 (r.get('reviewNeeded') is True or r.get('reviewRequired') is True)]
    return {'schema': 'transcription-pending/v1', 'sessionId': session.get('sessionId'),
            'session_sha256': digest(session), 'sentenceCount': len(rows),
            'pendingCount': len(items), 'pending': items, 'sourceDivergenceCount': len(divergences),
            'sourceDivergences': divergences, 'untranscribedGapCount': len(gaps),
            'untranscribedGaps': gaps, 'unflaggedUncertainty': unflagged,
            'humanFlags': {k: qr.get(k) for k in ('humanProofread', 'humanListened')},
            'claim': 'explicit-flags-only; not-human-confirmation'}


def markdown(report):
    # JSON blocks retain exact notes and prevent note text from becoming HTML/Markdown instructions.
    lines = ['# 待核清單（由 session 自動衍生）', '',
             f'待核句數：{report["pendingCount"]}；來源分歧：{report["sourceDivergenceCount"]}',
             f'句數：{report["sentenceCount"]}；缺文區間：{report["untranscribedGapCount"]}',
             '', '此為明示旗標彙整，不代表人工聽核、內容正確或發布許可。', '']
    for key in ('pending', 'sourceDivergences', 'untranscribedGaps', 'unflaggedUncertainty', 'humanFlags'):
        # Indented JSON (not fences) cannot be escaped by embedded backticks.
        lines += ['## ' + key, '']
        lines += ['    ' + line for line in json.dumps(report[key], ensure_ascii=False, indent=2).splitlines()]
        lines += ['']
    return '\n'.join(lines)


def snapshot(session_path, ledger_path):
    session, ledger = load(session_path), load(ledger_path)
    sentences(session)
    require(isinstance(ledger, (dict, list)) and bool(ledger), 'empty ledger')
    # Body identity includes all non-summary metadata, rawText and flags: conservative invalidation.
    body = {k: v for k, v in session.items() if k != 'contentOverview'}
    return {'session_path': str(Path(session_path).resolve()), 'ledger_path': str(Path(ledger_path).resolve()),
            'session_sha256': digest(session), 'body_sha256': digest(body), 'ledger_sha256': digest(ledger)}


def check_snapshot(snap, session_path=None, ledger_path=None):
    current = snapshot(session_path or snap['session_path'], ledger_path or snap['ledger_path'])
    require(current == snap, 'stale freeze/session/body/ledger: regenerate affected derivatives and review')


def raw_track(session):
    rows = sentences(session)
    require(all(isinstance(r.get('rawText'), str) for r in rows), 'every sentence requires rawText')
    return {'schema': 'transcription-raw-track/v1',
            'rows': [{'id': r['id'], 'rawText': r['rawText'], 'start': r['start'], 'end': r['end']}
                     for r in rows],
            'concatenated_sha256': hashlib.sha256(''.join(r['rawText'] for r in rows).encode()).hexdigest()}


def verify_raw(track, session, allow_resegment=False):
    require(track.get('schema') == 'transcription-raw-track/v1', 'unsupported raw track')
    current = raw_track(session)
    if allow_resegment:
        require(current['concatenated_sha256'] == track['concatenated_sha256'], 'raw text changed/lost/reordered')
    else:
        require(current == track, 'raw rows changed')


def verify_checkpoint(path, seen=None):
    seen = set() if seen is None else seen
    p = str(Path(path).resolve())
    require(p not in seen, 'cyclic checkpoint chain')
    seen.add(p)
    c = load(path)
    require(c.get('schema') == SCHEMA and c.get('phase') in PHASES, 'unsupported checkpoint')
    verify_source(c['source'])
    prev = None
    if c.get('previous'):
        check_ref(c['previous'])
        prev = verify_checkpoint(c['previous']['path'], seen)
        require(PHASES.index(c['phase']) == PHASES.index(prev['phase']) + 1, 'invalid phase sequence')
        require(c['source'] == prev['source'], 'source changed between phases')
    else:
        require(c['phase'] == 'source-ready', 'missing predecessor')
    if c.get('phase') in ('asr-usable', 'edited', 'review-ready', 'released'):
        require(isinstance(c.get('evidence'), list) and c['evidence'], 'phase evidence missing')
    for ref in c.get('evidence', []):
        check_ref(ref)
    if PHASES.index(c['phase']) >= PHASES.index('body-frozen'):
        require('snapshot' in c, 'frozen phase requires snapshot')
        check_snapshot(c['snapshot'])
        require(load(c['snapshot']['session_path']).get('sessionId') ==
                c['source']['metadata']['sessionId'], 'checkpoint session scope mismatch')
        if prev and prev['phase'] in ('body-frozen', 'review-ready'):
            require(c['snapshot'] == prev['snapshot'], 'snapshot changed after freeze')
    return c


def advance(previous, phase, session=None, ledger=None, evidence=()):
    prev = verify_checkpoint(previous)
    require(PHASES.index(phase) == PHASES.index(prev['phase']) + 1, 'phases cannot skip/reverse')
    c = {'schema': SCHEMA, 'phase': phase, 'source': prev['source'],
         'previous': file_ref(previous), 'evidence': [file_ref(p) for p in evidence],
         'claim': 'bookkeeping-only; not-PASS-or-release-authorization'}
    if phase in ('asr-usable', 'edited', 'review-ready', 'released'):
        require(c['evidence'], f'{phase} requires actual external evidence/limitations record')
    if phase == 'body-frozen':
        require(session and ledger, 'freeze requires session and ledger')
        require(load(session).get('sessionId') == prev['source']['metadata']['sessionId'],
                'freeze sessionId/source scope mismatch')
        c['snapshot'] = snapshot(session, ledger)
    elif 'snapshot' in prev:
        c['snapshot'] = prev['snapshot']
    return c


def verify_history(path, seen=None):
    seen = set() if seen is None else seen
    p = str(Path(path).resolve())
    require(p not in seen, 'cyclic attempt history')
    seen.add(p)
    history = load(path)
    require(history.get('schema') == 'transcription-attempts/v1', 'unsupported attempt history')
    for number, attempt in enumerate(history['attempts'], 1):
        require(attempt['id'] == number and attempt['outcome'] in ('failed', 'passed'), 'invalid attempt sequence')
        check_ref(attempt['findings'])
        findings = load(attempt['findings']['path'])
        require(findings['revision'] == attempt['revision'] and
                findings['session_sha256'] == attempt['snapshot']['session_sha256'], 'stale historical findings')
        # Do not verify old freeze against today's body: revisions legitimately change.
        check_ref(attempt['freeze'])
    for rc in history['rootCauses']:
        check_ref(rc['record'])
        for ref in rc['evidence']:
            check_ref(ref)
    if history.get('previous'):
        check_ref(history['previous'])
        previous = verify_history(history['previous']['path'], seen)
        require(history['attempts'][:-1] == previous['attempts'] and
                history['rootCauses'][:len(previous['rootCauses'])] == previous['rootCauses'] and
                all(history[k] == previous[k] for k in ('taskId', 'sessionId')), 'rewritten attempt history')
    return history


def attempt_history(freeze, revision, history_path=None, root_path=None):
    """Preflight before invoking a formal reviewer; records no review/PASS."""
    require(text(revision), 'exact review revision required')
    history = {'schema': 'transcription-attempts/v1', 'taskId': freeze['source']['metadata']['taskId'],
               'sessionId': freeze['source']['metadata']['sessionId'], 'attempts': [], 'rootCauses': []}
    if history_path:
        history = verify_history(history_path)
        require(history['taskId'] == freeze['source']['metadata']['taskId'] and
                history['sessionId'] == freeze['source']['metadata']['sessionId'], 'history scope mismatch')
        history['previous'] = file_ref(history_path)
    covered = set(i for rc in history['rootCauses'] for i in rc['failureIds'])
    failed = [a['id'] for a in history['attempts'] if a['outcome'] == 'failed' and a['id'] not in covered]
    if len(failed) >= 2:
        if not root_path:
            raise Blocked('two formal failures: root-cause checkpoint required before next attempt')
        rc = load(root_path)
        require(rc.get('revision') == revision and rc.get('failureIds') == failed,
                'root cause must cover all unaddressed failure IDs and current revision')
        require(all(text(rc.get(k)) for k in ('cause', 'action', 'resolution')), 'actionable cause/action/resolution required')
        require(isinstance(rc.get('evidence'), list) and rc['evidence'], 'resolution evidence required')
        refs = [file_ref(Path(root_path).resolve().parent / p) for p in rc['evidence']]
        history['rootCauses'].append({'record': file_ref(root_path), 'failureIds': failed, 'evidence': refs})
    return history


def review_attempt(freeze_path, revision, findings_path, outcome, history_path=None, root_path=None):
    freeze = verify_checkpoint(freeze_path)
    require(freeze['phase'] in ('body-frozen', 'review-ready'), 'attempt requires frozen body')
    require(outcome in ('failed', 'passed'), 'unknown outcome')
    history = attempt_history(freeze, revision, history_path, root_path)
    findings = load(findings_path)
    require(isinstance(findings, dict) and findings.get('revision') == revision,
            'findings must bind exact revision')
    require(findings.get('session_sha256') == freeze['snapshot']['session_sha256'],
            'findings session digest/scope mismatch')
    require(isinstance(findings.get('findings'), list), 'findings array required')
    require(outcome != 'failed' or bool(findings['findings']), 'failed review needs findings')
    history['attempts'].append({'id': len(history['attempts']) + 1, 'revision': revision,
                                'freeze': file_ref(freeze_path), 'snapshot': freeze['snapshot'],
                                'findings': file_ref(findings_path), 'outcome': outcome})
    history['claim'] = 'budget-only; outcome-is-recorded-not-certified; never-waives-release-gates'
    return history


def parser():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest='command', required=True)
    s = sub.add_parser('source', help='Hash local audio, mandatory raw ASR, engine/params/chunks spec')
    s.add_argument('--spec', required=True); s.add_argument('--out', required=True)
    s = sub.add_parser('advance', help='One forward phase only; evidence is not automatic approval')
    s.add_argument('--previous', required=True); s.add_argument('--phase', choices=PHASES[1:], required=True)
    s.add_argument('--session'); s.add_argument('--ledger'); s.add_argument('--evidence', action='append', default=[])
    s.add_argument('--out', required=True)
    s = sub.add_parser('verify', help='Rehash source chain, evidence, canonical session/body/ledger')
    s.add_argument('--checkpoint', required=True)
    s = sub.add_parser('pending', help='Derive scoped JSON or Markdown without editing source')
    s.add_argument('--session', required=True); s.add_argument('--format', choices=('json', 'markdown'), default='json')
    s.add_argument('--freeze', help='Bind derivative to a currently valid freeze')
    s.add_argument('--out', required=True)
    s = sub.add_parser('verify-derivative', help='Reject stale freeze or modified derived output')
    s.add_argument('--receipt', required=True)
    s = sub.add_parser('raw-snapshot', help='Preserve exact rawText rows before edits')
    s.add_argument('--session', required=True); s.add_argument('--out', required=True)
    s = sub.add_parser('check-raw', help='Check exact raw rows, or concatenation after split/merge')
    s.add_argument('--session', required=True); s.add_argument('--track', required=True)
    s.add_argument('--allow-resegment', action='store_true')
    s = sub.add_parser('attempt-ready', help='Budget preflight BEFORE invoking the formal reviewer')
    s.add_argument('--freeze', required=True); s.add_argument('--revision', required=True)
    s.add_argument('--history'); s.add_argument('--root-cause')
    s = sub.add_parser('attempt', help='Record formal result; third attempt needs root-cause resolution')
    for key in ('freeze', 'revision', 'findings', 'out'):
        s.add_argument('--' + key, required=True)
    s.add_argument('--outcome', required=True, choices=('failed', 'passed'))
    s.add_argument('--history'); s.add_argument('--root-cause')
    return p


def main(argv=None):
    args = parser().parse_args(argv)
    value = None
    try:
        if args.command == 'source':
            value = {'schema': SCHEMA, 'phase': 'source-ready', 'source': source_manifest(args.spec)}
        elif args.command == 'advance':
            value = advance(args.previous, args.phase, args.session, args.ledger, args.evidence)
        elif args.command == 'verify':
            c = verify_checkpoint(args.checkpoint)
            print(json.dumps({'verified': True, 'phase': c['phase'], 'claim': 'provenance-only'})); return 0
        elif args.command == 'pending':
            value = pending(load(args.session))
            if args.freeze:
                c = verify_checkpoint(args.freeze)
                require('snapshot' in c, 'derivative requires freeze')
                require(c['snapshot']['session_path'] == str(Path(args.session).resolve()), 'session scope mismatch')
            # Preflight receipt collision before producing anything.
            receipt_path = args.out + '.receipt.json'
            require(not os.path.lexists(receipt_path), 'receipt already exists')
            write_new(args.out, markdown(value) if args.format == 'markdown' else value,
                      text=args.format == 'markdown')
            receipt = {'schema': 'transcription-derivative/v1', 'session': file_ref(args.session),
                       'output': file_ref(args.out), 'session_sha256': value['session_sha256']}
            if args.freeze:
                receipt['freeze'] = file_ref(args.freeze)
            write_new(receipt_path, receipt)
            print(json.dumps({'output': args.out, 'pendingCount': value['pendingCount']})); return 0
        elif args.command == 'verify-derivative':
            r = load(args.receipt)
            require(r.get('schema') == 'transcription-derivative/v1', 'unsupported derivative receipt')
            check_ref(r['session']); check_ref(r['output'])
            require(digest(load(r['session']['path'])) == r['session_sha256'], 'stale derivative session')
            if r.get('freeze'):
                check_ref(r['freeze']); verify_checkpoint(r['freeze']['path'])
            print('{"verified": true, "claim": "derivative-integrity-only"}'); return 0
        elif args.command == 'raw-snapshot':
            value = raw_track(load(args.session))
        elif args.command == 'check-raw':
            verify_raw(load(args.track), load(args.session), args.allow_resegment)
            print('{"verified": true, "claim": "rawText-only-not-audio-coverage"}'); return 0
        elif args.command == 'attempt-ready':
            freeze = verify_checkpoint(args.freeze)
            require(freeze['phase'] in ('body-frozen', 'review-ready'), 'attempt requires frozen body')
            history = attempt_history(freeze, args.revision, args.history, args.root_cause)
            print(json.dumps({'budget_ready': True, 'next_attempt': len(history['attempts']) + 1,
                              'claim': 'budget-only-not-review-PASS'})); return 0
        elif args.command == 'attempt':
            value = review_attempt(args.freeze, args.revision, args.findings, args.outcome,
                                   args.history, args.root_cause)
        write_new(args.out, value)
        print(json.dumps({'output': args.out})); return 0
    except (Blocked, OSError, ValueError, KeyError, TypeError) as e:
        print(f'BLOCKED: {e}', file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
