#!/usr/bin/env python3
"""Step 2: compare the GX10 ASR pass against the Mac whisper.cpp draft of the same audio.

Two independent decodings of one recording: where they agree the text is safe, where they
differ one of them is wrong. This lists the differing sentence pairs so the rule table can be
built from evidence instead of guesswork. Nothing is edited here.

Output: crosscheck_mac.json  [{gx10Id, gx10, mac, macFile}]
"""
from __future__ import annotations

import difflib
import json
import re
import sys
from pathlib import Path

B = Path(__file__).resolve().parent
DRAFT = Path('/home/henry/work/chaosheng-disclosure/out/2026.12.02 印度朝聖法師開示（正覺大塔實修指導）.md')
ROWS = B / 'sentences_draft.json'
OUT = B / 'crosscheck_mac.json'

PUNCT = '，。？！、：；…（）「」『』〈〉《》—·,?!.;:'
STRIP = re.compile('[%s \t\n\r]' % re.escape(PUNCT))


def bare(s: str) -> str:
    return STRIP.sub('', s)


def split_sentences(text: str) -> list[str]:
    out, buf = [], ''
    for ch in text:
        buf += ch
        if ch in '。！？…':
            if bare(buf):
                out.append(buf.strip())
            buf = ''
    if bare(buf):
        out.append(buf.strip())
    return out


def main() -> None:
    rows = json.loads(ROWS.read_text(encoding='utf-8'))
    body = DRAFT.read_text(encoding='utf-8').split('---', 2)[2]
    paras = [p.strip() for p in body.split('\n') if p.strip() and not p.startswith('#')]
    mac_sents = []
    for p in paras:
        mac_sents.extend(split_sentences(p))

    g = [bare(r['text']) for r in rows]
    m = [bare(s) for s in mac_sents]
    sm = difflib.SequenceMatcher(None, g, m, autojunk=False)
    pairs = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == 'equal':
            continue
        # pair up one-to-one where possible, keep the rest as one-sided
        gi, mj = list(range(i1, i2)), list(range(j1, j2))
        for k in range(max(len(gi), len(mj))):
            pairs.append({
                'gx10Id': rows[gi[k]]['id'] if k < len(gi) else None,
                'gx10': rows[gi[k]]['text'] if k < len(gi) else None,
                'mac': mac_sents[mj[k]] if k < len(mj) else None,
                'tag': tag,
            })
    OUT.write_text(json.dumps(pairs, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(json.dumps({'gx10Sentences': len(g), 'macSentences': len(m), 'differing': len(pairs),
                      'onlyGx10': sum(1 for p in pairs if p['mac'] is None),
                      'onlyMac': sum(1 for p in pairs if p['gx10'] is None)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
