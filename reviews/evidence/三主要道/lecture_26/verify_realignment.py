#!/usr/bin/env python3
"""Read-only verification of session_26's sentence timing / rawText alignment.

Re-derives the alignment from raw_asr.json and asserts that the committed
session file matches it exactly:

  * anchors: each sentence's first raw character is located with
    difflib.SequenceMatcher between the simplified (t2s) sentence text and the
    raw ASR character stream (punctuation stripped);
  * rawText: raw_full[anchor_j:anchor_j+1] — an exact partition of the raw text;
  * start/end: linear interpolation inside the owning raw segment, then
    + timeAlignment.offsetSec.

Paths are resolved from this file's own location, so running it inside a
detached worktree checks that worktree's files (not the developer checkout).

Requires OpenCC (python -c "import opencc"). Exit 0 = file matches the
deterministic derivation, 1 = drift detected.
"""
import difflib
import json
import re
import sys
from pathlib import Path

import opencc

HERE = Path(__file__).resolve()
ROOT = HERE.parents[4]  # <repo>/reviews/evidence/三主要道/lecture_26 -> <repo>
RAW = str(HERE.parent / 'raw_asr.json')
SESS = str(ROOT / 'courses' / '三主要道' / 'sessions' / 'session_26.json')
TOLERANCE = 0.011  # seconds; interpolation is rounded to 2 decimals


def norm(text):
    return re.sub(r'[^\u4e00-\u9fffA-Za-z0-9]', '', text)


def main():
    raw = json.load(open(RAW))
    sess = json.load(open(SESS))
    offset = sess['_meta']['timeAlignment']['offsetSec']
    segs = raw['segments']
    sentences = [s for p in sess['paragraphs'] for s in p['sentences']]

    parts, spans, pos = [], [], 0
    for seg in segs:
        parts.append(seg['text'])
        spans.append((pos, pos + len(seg['text'])))
        pos += len(seg['text'])
    raw_full = ''.join(parts)

    raw_chars, raw_pos = [], []
    for i, seg in enumerate(segs):
        base = spans[i][0]
        for off, ch in enumerate(seg['text']):
            if norm(ch):
                raw_chars.append(ch)
                raw_pos.append(base + off)

    cc = opencc.OpenCC('t2s')
    sent_chars, sent_of = [], []
    for j, s in enumerate(sentences):
        for ch in norm(cc.convert(s['text'])):
            sent_chars.append(ch)
            sent_of.append(j)

    first = {}
    sm = difflib.SequenceMatcher(None, raw_chars, sent_chars, autojunk=False)
    for b in sm.get_matching_blocks():
        for j in range(b.b, b.b + b.size):
            first.setdefault(sent_of[j], b.a + (j - b.b))

    anchors, prev = [], 0
    for j in range(len(sentences)):
        p = raw_pos[first[j]] if j in first else None
        if p is None or p < prev:
            p = prev
        anchors.append(p)
        prev = p

    def time_at(position):
        if position >= spans[-1][1]:
            return segs[-1]['end'] + offset
        i = next(i for i, (a, b) in enumerate(spans) if a <= position < b)
        a, b = spans[i]
        frac = 0.0 if b == a else (position - a) / (b - a)
        return segs[i]['start'] + frac * (segs[i]['end'] - segs[i]['start']) + offset

    failures = []
    for j, s in enumerate(sentences):
        a = anchors[j]
        b = anchors[j + 1] if j + 1 < len(anchors) else len(raw_full)
        want_raw = raw_full[a:b]
        if s['rawText'] != want_raw:
            failures.append(f"{s['id']}: rawText mismatch")
        if abs(s['start'] - round(time_at(a), 2)) > TOLERANCE:
            failures.append(f"{s['id']}: start {s['start']} != {round(time_at(a), 2)}")
        if abs(s['end'] - round(time_at(b), 2)) > TOLERANCE:
            failures.append(f"{s['id']}: end {s['end']} != {round(time_at(b), 2)}")

    checks = {
        'sentences': len(sentences),
        'rawSegmentCount': len(segs),
        'rawCharCount': len(raw_full),
        'rawTextCharSum': sum(len(s['rawText']) for s in sentences),
        'rawTextPartitionExact': sum(len(s['rawText']) for s in sentences) == len(raw_full),
        'rawTextEqualsRawAsrConcat': ''.join(s['rawText'] for s in sentences) == raw_full,
        'startMonotone': all(sentences[i]['start'] <= sentences[i + 1]['start'] for i in range(len(sentences) - 1)),
        'noOverlap': all(sentences[i]['end'] <= sentences[i + 1]['start'] + TOLERANCE for i in range(len(sentences) - 1)),
        'paragraphBounds': all(p['start'] == p['sentences'][0]['start'] and p['end'] == p['sentences'][-1]['end'] for p in sess['paragraphs']),
    }
    print(json.dumps({'checks': checks, 'mismatches': failures[:10], 'mismatchCount': len(failures)}, ensure_ascii=False, indent=1))
    ok = not failures and all(v for k, v in checks.items() if isinstance(v, bool))
    print('VERIFIED' if ok else 'DRIFT')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
