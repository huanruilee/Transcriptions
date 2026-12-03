#!/usr/bin/env python3
"""Step 6a: find ASR duplication candidates in session_06 (report only, no edits).

Two shapes are looked for:
  * the same sentence repeated back to back (the classic whisper loop)
  * a repeated n-gram inside one sentence (>= 6 chars, non-overlapping)

Each candidate is written out with its audio window so a second decoding can adjudicate it.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

B = Path(__file__).resolve().parent
ROOT = B.parents[3]
SESSION = ROOT / 'courses/20261129-朝聖正行開示/sessions/session_06.json'
OUT = B / 'dup_candidates.json'

STRIP = re.compile('[，。？！、：；…（）「」『』〈〉《》—·,?!.;: ]')


def bare(s: str) -> str:
    return STRIP.sub('', s)


def main() -> None:
    session = json.loads(SESSION.read_text(encoding='utf-8'))
    rows = [s for p in session['paragraphs'] for s in p['sentences']]
    cands = []

    for prev, cur in zip(rows, rows[1:]):
        a, b = bare(prev['text']), bare(cur['text'])
        if len(a) >= 4 and a == b:
            cands.append({'kind': 'consecutive-sentences', 'ids': [prev['id'], cur['id']],
                          'start': min(prev['start'], cur['start']),
                          'end': max(prev['end'], cur['end']),
                          'text': prev['text'], 'repeat': cur['text']})

    for row in rows:
        t = bare(row['text'])
        n = len(t)
        best = None
        for size in range(n // 2, 5, -1):
            for i in range(0, n - 2 * size + 1):
                if t[i:i + size] == t[i + size:i + 2 * size]:
                    best = (size, i)
                    break
            if best:
                break
        if best:
            size, i = best
            cands.append({'kind': 'in-sentence-repeat', 'ids': [row['id']],
                          'start': row['start'], 'end': row['end'],
                          'unit': t[i:i + size], 'size': size, 'text': row['text']})

    OUT.write_text(json.dumps(cands, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(json.dumps({'candidates': len(cands),
                      'consecutive': sum(1 for c in cands if c['kind'] == 'consecutive-sentences'),
                      'inSentence': sum(1 for c in cands if c['kind'] == 'in-sentence-repeat')},
                     ensure_ascii=False))
    for c in cands[:20]:
        print(' ', c['kind'], c['ids'], '|', (c.get('unit') or c.get('repeat'))[:30])


if __name__ == '__main__':
    main()
