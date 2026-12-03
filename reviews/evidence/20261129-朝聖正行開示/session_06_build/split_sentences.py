#!/usr/bin/env python3
"""Step 1: ASR words -> sentence rows with timings (session_06 朝聖正行 第六講).

The whisper-gpu-service pass cuts audio into ~30 s windows, so a window often ends
mid-sentence on a comma. Sentences are therefore cut on the *global* stream: the whole
transcript is flattened to one character string carrying per-character timings, then
split at terminal punctuation.

Output: sentences_draft.json [{id, start, end, text, rawText, rawAsrSegmentId}]
  * id = seg-NNNN for the first sentence starting in ASR segment NNNN, then -2, -3 ...
  * `text` carries punctuation; `rawText` is the same characters with punctuation stripped
  * traditional Chinese (opencc s2twp), half-width punctuation folded to full-width
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import opencc

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else '/home/henry/.gx10/xiaoguanjia/tmp/s06/s06_asr.json')
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else Path(__file__).resolve().parent / 'sentences_draft.json')

cc = opencc.OpenCC('s2twp')

TERMINAL = '。！？…'
MAX_LEN = 100   # chars per row before a long span is cut at a comma
TARGET_LEN = 80
MIN_LEN = 40
TRAILERS = '」』）】'
PUNCT = '，。？！、：；…（）「」『』〈〉《》—·,?!.;:'
STRIP = re.compile('[%s \t\n\r]' % re.escape(PUNCT))
HALF2FULL = {',': '，', '?': '？', '!': '！', ';': '；', ':': '：', '(': '（', ')': '）'}


def bare(s: str) -> str:
    return STRIP.sub('', s)


def fold_punct(s: str) -> str:
    out = ''.join(HALF2FULL.get(ch, ch) for ch in s)
    return re.sub(r'\.(?=\s|$)', '。', out)


def main() -> None:
    data = json.loads(SRC.read_text(encoding='utf-8'))
    chars, starts, ends, segids = [], [], [], []
    for idx, seg in enumerate(data['segments'], start=1):
        words = seg.get('words') or []
        if not words:
            continue
        for w in words:
            token = fold_punct(w['w'])
            n = len(token)
            if n == 0:
                continue
            span = max(w['e'] - w['s'], 0.0)
            for k, ch in enumerate(token):
                chars.append(ch)
                starts.append(w['s'] + span * k / n)
                ends.append(w['s'] + span * (k + 1) / n)
                segids.append(idx)

    text = ''.join(chars)
    # cut points: after a terminal mark (plus any closing trailer)
    cuts, i = [], 0
    while i < len(text):
        if text[i] in TERMINAL:
            j = i + 1
            while j < len(text) and text[j] in TRAILERS:
                j += 1
            cuts.append(j)
            i = j
            continue
        i += 1
    if not cuts or cuts[-1] != len(text):
        cuts.append(len(text))

    # whisper drops terminal punctuation in fast Q&A stretches: a span longer than
    # MAX_LEN is cut at the comma nearest the target so no row becomes unreadable.
    spans = []
    for prev, cut in zip([0] + cuts[:-1], cuts):
        seg_text = text[prev:cut]
        lead = len(seg_text) - len(seg_text.lstrip())
        a, b = prev + lead, cut
        while b - a > MAX_LEN:
            window = [i for i in range(a + MIN_LEN, min(a + MAX_LEN, b)) if text[i] in '，；：']
            cut_at = (window[-1] + 1) if window else (a + TARGET_LEN)
            spans.append((a, cut_at))
            a = cut_at
        spans.append((a, b))

    rows, per_seg = [], {}
    for a, b in spans:
        raw = text[a:b].strip()
        if not raw:
            continue
        seg = segids[a]
        per_seg[seg] = per_seg.get(seg, 0) + 1
        sid = f'seg-{seg:04d}' if per_seg[seg] == 1 else f'seg-{seg:04d}-{per_seg[seg]}'
        converted = cc.convert(raw)
        rows.append({'id': sid, 'start': round(starts[a], 2), 'end': round(ends[b - 1], 2),
                     'text': converted, 'rawText': bare(converted), 'rawAsrSegmentId': seg})
        prev = cut

    # every row must close on terminal punctuation: a row that ends on a comma is
    # either an artificial long-span cut or the recording's last, cut-off sentence.
    for row in rows:
        t = row['text'].rstrip()
        if not t.endswith(tuple(TERMINAL)):
            t = t[:-1] + '。' if t and t[-1] in '，；：、' else t + '。'
            row['text'] = t
            row['rawText'] = bare(t)

    OUT.write_text(json.dumps(rows, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    no_end = [r for r in rows if not r['text'].rstrip().endswith(tuple(TERMINAL))]
    lens = [len(r['text']) for r in rows]
    print(json.dumps({'rows': len(rows), 'noEndPunct': len(no_end),
                      'chars': sum(lens), 'minLen': min(lens), 'maxLen': max(lens),
                      'first': rows[0]['text'][:40], 'last': rows[-1]['text'][-30:]},
                     ensure_ascii=False))


if __name__ == '__main__':
    main()
