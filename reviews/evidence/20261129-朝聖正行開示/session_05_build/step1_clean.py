#!/usr/bin/env python3
"""Step 1: raw ASR -> cleaned ASR (repetition runs, chunk overlap, s2twp, punctuation).

Never modifies the raw file. Writes:
  cleaned_asr.json      segments with traditional text + normalised punctuation
  cleaning_report.json  every disposition (dropped segments, conversions)
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from opencc import OpenCC

CC = OpenCC('s2twp')

# OpenCC s2twp conversions that are wrong for this speaker's usage.
REVERSE = [
    ('隻', '只'),   # 隻 as classifier mis-conversion when the source was 只 (only)
    ('瞭', '了'),   # 瞭然 vs 了解 mis-conversion
]

PUNCT_MAP = {
    ',': '，', '?': '？', '!': '！', ':': '：', ';': '；',
    '(': '（', ')': '）', '、': '、',
}


def norm(text: str) -> str:
    return re.sub(r'[，,。、？?！!：:；;「」『』\s]', '', text)


def s2tw(text: str) -> tuple[str, list]:
    out = CC.convert(text)
    fixes = []
    for bad, good in REVERSE:
        if bad in out and bad not in text:
            out = out.replace(bad, good)
            fixes.append({'from': bad, 'to': good})
    return out, fixes


def punct(text: str) -> str:
    for a, b in PUNCT_MAP.items():
        text = text.replace(a, b)
    return re.sub(r'\s+', '', text)


def main() -> int:
    raw_path, out_path, report_path = sys.argv[1], sys.argv[2], sys.argv[3]
    d = json.load(open(raw_path, encoding='utf-8'))
    segs = d['segments']

    kept, dropped = [], []
    # (B) chunk overlap: a later chunk wins for any segment starting at/after the
    # next chunk's start. Segment order is already chronological.
    for i, s in enumerate(segs):
        nxt = segs[i + 1] if i + 1 < len(segs) else None
        if nxt is not None and nxt['chunk'] > s['chunk'] and s['start'] >= nxt['start']:
            dropped.append({'index': i, 'start': s['start'], 'end': s['end'], 'text': s['text'],
                            'reason': 'chunk-overlap: next chunk starts earlier',
                            'nextChunk': nxt['chunk']})
            continue
        kept.append((i, s))

    # (A) repetition runs: >=3 consecutive identical segments. These are NOT dropped:
    # in this live Q&A they are the speaker genuinely repeating a question while the
    # audience stays silent (e.g. 4024.7-4030.7s 「蛤？」x4). Dropping them would lose
    # real speech, so they are kept and merged into a single sentence at build time
    # (which also keeps the reading-quality repeated-loop gate honest).
    runs, j = [], 0
    while j < len(kept):
        k = j + 1
        while k < len(kept) and norm(kept[k][1]['text']) == norm(kept[j][1]['text']) \
                and norm(kept[j][1]['text']):
            k += 1
        if k - j >= 3:
            runs.append({'firstIndex': kept[j][0], 'count': k - j,
                         'start': kept[j][1]['start'], 'end': kept[k - 1][1]['end'],
                         'text': kept[j][1]['text']})
        j = k
    keep_idx = set(range(len(kept)))

    out_segments, conversions, clamped = [], [], []
    prev_end = 0.0
    for j, (i, s) in enumerate(kept):
        if j not in keep_idx:
            continue
        tw, fixes = s2tw(s['text'])
        clean = punct(tw)
        start, end = float(s['start']), float(s['end'])
        if start < prev_end - 0.01:
            clamped.append({'index': i, 'from': start, 'to': prev_end})
            start = prev_end
        if end < start:
            end = start
        prev_end = end
        out_segments.append({'index': i, 'chunk': s['chunk'], 'start': round(start, 2),
                             'end': round(end, 2), 'raw': s['text'], 'text': clean})
        if fixes:
            conversions.append({'index': i, 'fixes': fixes})

    report = {
        'schema': 'chaosheng-cleaning-report/v1',
        'source': d['source'],
        'sourceDurationSec': d['duration'],
        'engine': d['engine'],
        'rawSegments': len(segs),
        'cleanedSegments': len(out_segments),
        'droppedCount': len(dropped),
        'dropped': dropped,
        'opencc': 's2twp (opencc-python-reimplemented 0.1.7)',
        'openccReversals': REVERSE,
        'openccReversalHits': conversions,
        'clampedStarts': clamped,
        'repetitionRunsKept': runs,
        'note': 'cleaned text = raw whisper text -> s2twp -> full-width punctuation. '
                'No word-level substitution happens here; term correction is a separate '
                'rule table applied at build time and recorded in the correction ledger.',
    }
    Path(out_path).write_text(json.dumps(
        {'schema': 'chaosheng-cleaned-asr/v1', 'source': d['source'],
         'duration': d['duration'], 'engine': d['engine'],
         'segments': out_segments}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    Path(report_path).write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n',
                                 encoding='utf-8')
    print('raw %d -> cleaned %d (dropped %d)' % (len(segs), len(out_segments), len(dropped)))
    for x in dropped:
        print('  dropped %d %.1f-%.1f %r %s' % (x['index'], x['start'], x['end'],
                                                x['text'][:30], x['reason']))
    return 0


if __name__ == '__main__':
    sys.exit(main())
