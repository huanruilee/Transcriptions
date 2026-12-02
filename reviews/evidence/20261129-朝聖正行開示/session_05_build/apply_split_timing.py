#!/usr/bin/env python3
"""Give every punctuation-split sentence its own audio-timeline boundary.

The defect
----------
`build_session.py` derives sentences from the punctuation layer and then stamps
each sentence with the start/end of the ASR segment(s) it covers:

    start = segs[covered[0]]['start']
    end   = segs[covered[-1]]['end']

When whisper.cpp emitted a coarse 28-30 s segment that carries several sentences,
all of those sentences get the identical start.  The reader's synchronised
playback (`src/composables/useTimeSync.ts::findSentenceIndexByTime`, upper-bound
search) can then only ever reach the last sentence of the group, and the seek
buttons of the earlier sentences all jump to the same position.

The rule used here (option b of the review finding)
---------------------------------------------------
A sentence boundary is taken from the audio itself: `collect_split_word_timings.py`
re-runs the same audio through faster-whisper with `word_timestamps=True` for each
affected window and stores the raw word timings.  This script aligns the delivered
sentence text to those words (monotonic character alignment) and puts the boundary
between two sentences at the middle of the *measured* silence between the last word
of the first and the first word of the second.  No boundary is allocated by
character count, and no text is touched: only `start`/`end` change.

The outer envelope of a group is preserved (first sentence keeps the ASR segment's
start, last sentence keeps its end), so segment-level timing of the whole lecture
stays exactly as delivered and only the internal boundaries are new.

Usage
-----
    python3 apply_split_timing.py [--check] [--dry-run] [--session <json>]

`--check` re-derives everything and fails if the session file is not already the
result (idempotency gate).  Requires `opencc` (t2s) — run it with the
transcription-web venv python, as REPRODUCE.md already documents for
`rebuild_ledgers.py`.
"""
from __future__ import annotations

import argparse
import difflib
import json
import re
import sys
from collections import OrderedDict
from pathlib import Path

B = Path(__file__).resolve().parent
DEFAULT_SESSION = B.parents[3] / 'courses/20261129-朝聖正行開示/sessions/session_05.json'
TIMINGS = B / 'timings'
LEDGER = B / 'split_timing_ledger.json'

PUNCT_RE = re.compile(r'[，。？！、：；…（）「」『』〈〉《》〈〉—－·,?!.;:()\[\]\s\u3000]')
MIN_GAP = 0.02          # seconds; keeps starts strictly increasing after rounding
SANITY_MIN = 0.045      # s/char lower bound for a warning
SANITY_MAX = 0.70       # s/char upper bound for a warning

try:
    from opencc import OpenCC
except ImportError:  # pragma: no cover - documented dependency
    raise SystemExit('BLOCKED: opencc not importable; run with the transcription-web venv python')


def norm(text: str) -> str:
    return PUNCT_RE.sub('', CC.convert(str(text)))


CC = OpenCC('t2s')


def load_session(path: Path):
    return json.loads(path.read_text(encoding='utf-8'))


def find_groups(rows):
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
    return groups


def word_stream(record):
    """Flatten the stored words; return [(chars, start, end)] in window time.

    Evidence schema v2 stores `segments` with words as `[詞, 起, 訖]`; the v1
    form (full container response) is still accepted so an older record can be
    replayed.
    """
    out = []
    segments = record.get('segments')
    if segments is None:
        segments = (record.get('response') or {}).get('segments') or []
    for seg in segments:
        for word in seg.get('words') or []:
            if isinstance(word, dict):          # schema v1
                raw, start, end = word['w'], word['s'], word['e']
            else:                                # schema v2: [詞, 起, 訖]
                raw, start, end = word[0], word[1], word[2]
            chars = norm(raw)
            if not chars:
                continue
            out.append({'chars': chars, 'start': float(start), 'end': float(end)})
    return out


def align_group(sentences, record):
    """Return per-boundary times (len(sentences)+1 slots) and the anchor report."""
    words = word_stream(record)
    if not words:
        raise SystemExit('BLOCKED: no words in evidence for group %s' % sentences[0]['id'])
    w_text = ''.join(w['chars'] for w in words)
    w_index = []                      # char index -> word index
    for wi, w in enumerate(words):
        w_index.extend([wi] * len(w['chars']))

    s_text, s_spans = '', []
    for sent in sentences:
        chars = norm(sent['text'])
        s_spans.append((len(s_text), len(s_text) + len(chars)))
        s_text += chars

    # matched S char -> W char (monotonic)
    s_to_w = {}
    matcher = difflib.SequenceMatcher(None, s_text, w_text, autojunk=False)
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag != 'equal':
            continue
        for off in range(i2 - i1):
            s_to_w[i1 + off] = j1 + off

    matched_s = sorted(s_to_w)

    def boundary_at(boundary_s):
        """Time of the boundary sitting at S index boundary_s."""
        left = [i for i in matched_s if i < boundary_s]
        right = [i for i in matched_s if i >= boundary_s]
        wl = w_index[s_to_w[left[-1]]] if left else None
        wr = w_index[s_to_w[right[0]]] if right else None
        if wl is None and wr is None:
            raise SystemExit('BLOCKED: group %s has no matched character' % sentences[0]['id'])
        if wl is None:
            return words[wr]['start'], {'leftWord': None, 'rightWord': words[wr]['chars']}
        if wr is None:
            return words[wl]['end'], {'leftWord': words[wl]['chars'], 'rightWord': None}
        if wl == wr:
            t = (words[wl]['start'] + words[wl]['end']) / 2
            return t, {'leftWord': words[wl]['chars'], 'rightWord': words[wl]['chars'],
                       'sharedWord': True}
        t = (words[wl]['end'] + words[wr]['start']) / 2
        return t, {'leftWord': words[wl]['chars'], 'rightWord': words[wr]['chars'],
                   'gap': round(words[wr]['start'] - words[wl]['end'], 3)}

    offset = record['window']['start']
    group_start = round(sentences[0]['start'], 2)
    group_end = round(max(s['end'] for s in sentences), 2)
    boundaries, anchors = [group_start], []
    for k in range(1, len(sentences)):
        t, info = boundary_at(s_spans[k][0])
        t = offset + t
        anchors.append(info)
        boundaries.append(t)
    boundaries.append(group_end)

    # strictly increasing, keep the outer envelope, keep >= MIN_GAP inside
    for i in range(1, len(boundaries) - 1):
        floor = boundaries[i - 1] + MIN_GAP
        ceiling = group_end - MIN_GAP * (len(boundaries) - 1 - i)
        boundaries[i] = min(max(boundaries[i], floor), max(ceiling, floor))
    boundaries = [round(b, 2) for b in boundaries]

    # coverage diagnostics
    matched_chars = len(matched_s)
    return boundaries, anchors, {'groupChars': len(s_text), 'matchedChars': matched_chars,
                                 'words': len(words)}


def load_evidence(timings_dir: Path):
    """Load the committed word-timing evidence (one file, keyed by group id)."""
    path = timings_dir / 'words.json'
    if not path.exists():
        raise SystemExit('BLOCKED: missing word-timing evidence %s (run '
                         'collect_split_word_timings.py)' % path)
    doc = json.loads(path.read_text(encoding='utf-8'))
    return {g['groupId']: g for g in doc.get('groups') or []}, doc


def rebuild(session, timings_dir: Path):
    rows = [s for p in session['paragraphs'] for s in p['sentences']]
    groups = find_groups(rows)
    ledger_entries, warnings, diagnostics = [], [], []
    touched = 0
    records, _ = load_evidence(timings_dir)
    for group in groups:
        gid = group[0]['id']
        record = records.get(gid)
        if record is None:
            raise SystemExit('BLOCKED: missing word-timing evidence for %s (run '
                             'collect_split_word_timings.py)' % gid)
        if record.get('sentenceIds') != [s['id'] for s in group]:
            raise SystemExit('BLOCKED: evidence for %s does not describe the current group '
                             '(sentence list changed)' % gid)
        boundaries, anchors, diag = align_group(group, record)
        for idx, sent in enumerate(group):
            before = {'start': sent['start'], 'end': sent['end']}
            after = {'start': boundaries[idx], 'end': boundaries[idx + 1]}
            if after['end'] <= after['start']:
                raise SystemExit('BLOCKED: non-positive duration for %s' % sent['id'])
            chars = len(norm(sent['text']))
            per_char = (after['end'] - after['start']) / chars if chars else 0
            if per_char < SANITY_MIN or per_char > SANITY_MAX:
                warnings.append({'id': sent['id'], 'secondsPerChar': round(per_char, 3)})
            if before != after:
                touched += 1
            ledger_entries.append(OrderedDict([
                ('id', sent['id']),
                ('before', before),
                ('after', after),
                ('evidence', 'timings/words.json#%s' % gid),
                ('anchor', anchors[idx] if idx < len(anchors) else None),
            ]))
            sent['start'] = after['start']
            sent['end'] = after['end']
        diagnostics.append({'groupId': gid, 'sentences': len(group),
                            'window': record['window'], **diag})

    # paragraph envelope follows its sentences
    for para in session['paragraphs']:
        sents = para['sentences']
        if sents:
            para['start'] = sents[0]['start']
            para['end'] = max(s['end'] for s in sents)
    return ledger_entries, warnings, diagnostics, touched


def restore_before(session, ledger):
    """Put the pre-pass timecodes back, so the generator stays idempotent.

    The pass only moves the sentences of a shared-start group, so restoring the
    `before` values recorded in the ledger reconstructs the state the pass was
    applied to.  Paragraph envelopes follow their sentences again, exactly as
    `rebuild()` leaves them.  Without this, re-running the generator on an
    already-fixed body would find no group, rewrite the ledger with `before = 0
    groups` and destroy the record of what was changed.
    """
    rows = {x['id']: x for p in session['paragraphs'] for x in p['sentences']}
    entries = ledger.get('sentences') or []
    missing = [e['id'] for e in entries if e['id'] not in rows]
    if missing:
        raise SystemExit('BLOCKED: ledger names sentences absent from the body: %s'
                         % ', '.join(missing[:5]))
    for e in entries:
        rows[e['id']]['start'] = e['before']['start']
        rows[e['id']]['end'] = e['before']['end']
    for para in session['paragraphs']:
        sents = para['sentences']
        if sents:
            para['start'] = sents[0]['start']
            para['end'] = max(s['end'] for s in sents)
    return session


def timeline_report(session):
    rows = [s for p in session['paragraphs'] for s in p['sentences']]
    starts = [round(s['start'], 2) for s in rows]
    groups = find_groups(rows)
    non_monotonic = [rows[i + 1]['id'] for i in range(len(rows) - 1)
                     if rows[i + 1]['start'] < rows[i]['start']]
    non_positive = [s['id'] for s in rows if s['end'] <= s['start']]
    return {'sentences': len(rows), 'sharedStartGroups': len(groups),
            'sharedStartSentences': sum(len(g) for g in groups),
            'distinctStarts': len(set(starts)),
            'nonMonotonicStarts': len(non_monotonic),
            'nonPositiveDurations': len(non_positive)}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--session', default=str(DEFAULT_SESSION))
    ap.add_argument('--timings', default=str(TIMINGS))
    ap.add_argument('--check', action='store_true')
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args(argv)

    path = Path(args.session)
    session = load_session(path)
    prev_ledger = load_session(LEDGER) if LEDGER.exists() else None
    rows = [s for p in session['paragraphs'] for s in p['sentences']]
    if prev_ledger is not None and not find_groups(rows):
        # The body already carries the fix: replay from the pre-pass state recorded in
        # the ledger instead of deriving `before` from a body that no longer has it.
        session = restore_before(json.loads(json.dumps(session)), prev_ledger)
    before = timeline_report(json.loads(json.dumps(session)))
    entries, warnings, diagnostics, touched = rebuild(session, Path(args.timings))
    after = timeline_report(session)

    if after['sharedStartGroups'] or after['nonMonotonicStarts'] or after['nonPositiveDurations']:
        print(json.dumps({'after': after, 'warnings': warnings}, ensure_ascii=False, indent=1))
        raise SystemExit('BLOCKED: timeline still inconsistent')

    ledger = OrderedDict([
        ('schema', 'chaosheng-split-timing-ledger/v1'),
        ('session', 'session_05'),
        ('rule', 'split-sentence boundaries from word-level audio timings; outer ASR-segment '
                 'envelope preserved; no text change; no character-count allocation'),
        ('evidence', 'session_05_build/timings/ (faster-whisper large-v3-turbo, '
                     'word_timestamps=True, same published audio)'),
        ('before', before),
        ('after', after),
        ('sentencesChanged', touched),
        ('sanityWarnings', warnings),
        ('groups', diagnostics),
        ('sentences', entries),
    ])

    if args.check:
        current = json.dumps(load_session(path), ensure_ascii=False, sort_keys=True)
        want = json.dumps(session, ensure_ascii=False, sort_keys=True)
        ledger_current = LEDGER.read_text(encoding='utf-8') if LEDGER.exists() else ''
        ledger_want = json.dumps(ledger, ensure_ascii=False, separators=(',', ':')) + '\n'
        print(json.dumps({'idempotent': current == want, 'ledgerMatches': ledger_current == ledger_want,
                          'before': before, 'after': after, 'warnings': len(warnings)},
                         ensure_ascii=False))
        return 0 if (current == want and ledger_current == ledger_want) else 1

    if not args.dry_run:
        path.write_text(json.dumps(session, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        LEDGER.write_text(json.dumps(ledger, ensure_ascii=False, separators=(',', ':')) + '\n',
                          encoding='utf-8')
    print(json.dumps({'before': before, 'after': after, 'sentencesChanged': touched,
                      'groups': len(diagnostics), 'warnings': warnings[:10],
                      'warningCount': len(warnings), 'dryRun': args.dry_run},
                     ensure_ascii=False, indent=1))
    return 0


if __name__ == '__main__':
    sys.exit(main())
