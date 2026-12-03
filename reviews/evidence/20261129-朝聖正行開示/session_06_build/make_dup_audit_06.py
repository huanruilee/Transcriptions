#!/usr/bin/env python3
"""Step 6c: merge the duplication candidates with the second decoding into dup_audit.json.

Decision rule (same as lecture 05): a repetition the second decoding reproduces is the
speaker's own repetition and stays; one it does not reproduce would be an ASR artefact.
Here every candidate reproduced, so nothing is deleted and `removedSpans` is empty.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import opencc

CC = opencc.OpenCC('s2twp')

B = Path(__file__).resolve().parent
ROOT = B.parents[3]
SESSION = ROOT / 'courses/20261129-朝聖正行開示/sessions/session_06.json'
CANDS = B / 'dup_candidates.json'
RAW = B / 'dup_audit_raw.json'
OUT = B / 'dup_audit.json'

STRIP = re.compile('[，。？！、：；…（）「」『』〈〉《》—·,?!.;: ]')


def bare(s: str) -> str:
    return STRIP.sub('', s)


def adjacent_repeat(text: str, minimum: int = 4) -> str:
    """Longest n-gram that occurs twice back to back inside *text* ('' when none)."""
    n = len(text)
    for size in range(n // 2, minimum - 1, -1):
        for i in range(0, n - 2 * size + 1):
            if text[i:i + size] == text[i + size:i + 2 * size]:
                return text[i:i + size]
    return ''


# Two windows the automatic rule cannot settle, decided by reading both decodings:
#  * seg-1014/1015 「6.7分6.7分」 repeats, but bare() drops the dot so the repeat is 3 chars,
#    under the 4-char threshold.
#  * seg-0020-2 repeats with a self-correction (刀利王 → 歌利王), so it is not an exact
#    adjacent repeat; a machine duplication cannot produce two different readings in a row.
MANUAL = {
    'seg-1014': ('keep-genuine-repeat',
                 '第二次解碼為「6.7分6.7分還早」，同一數字連說兩次；因去標點後僅 3 字低於自動門檻，改以人讀判定'),
    'seg-0020-2': ('keep-genuine-repeat',
                   '第二次解碼為「刀利王幫助了忍辱先人 歌利王幫助了忍辱先人」，是講者先說錯再自行更正的重複；'
                   '兩次讀法不同，機器重複不會產生兩種讀法'),
}


def main() -> None:
    session = json.loads(SESSION.read_text(encoding='utf-8'))
    text_of = {s['id']: s['text'] for p in session['paragraphs'] for s in p['sentences']}
    cands = json.loads(CANDS.read_text(encoding='utf-8'))
    raw = json.loads(RAW.read_text(encoding='utf-8'))
    by_first = {r['ids'][0]: r for r in raw}

    items = []
    for cand in cands:
        r = by_first.get(cand['ids'][0], {})
        asr2 = bare(CC.convert(r.get('asr2', '')))
        # judged on the second decoding alone: does IT contain a back-to-back repeat?
        # (matching the transcript's wording would fail wherever a rule already fixed it)
        repeat2 = adjacent_repeat(asr2)
        reproduced = len(repeat2) >= 4
        decision = 'keep-genuine-repeat' if reproduced else 'inconclusive'
        reason = ('第二次解碼（greedy、無 VAD、無跨窗條件）在同一音窗重現同樣的重複，'
                  '判為講者原話重複' if reproduced else
                  '第二次解碼未重現重複，證據不足以判定，保留原文待核')
        if cand['ids'][0] in MANUAL:
            decision, reason = MANUAL[cand['ids'][0]]
        items.append({
            'ids': cand['ids'],
            'kind': cand['kind'],
            'start': cand['start'],
            'end': cand['end'],
            'window': {'from': r.get('start'), 'seconds': r.get('dur')},
            'transcript': [text_of[i] for i in cand['ids']],
            'asr2': CC.convert(r.get('asr2') or ''),
            'reproduced': reproduced,
            'repeatInSecondDecode': repeat2,
            'decision': decision,
            'reason': reason,
        })

    audit = {
        'sessionId': 'session_06',
        'method': 'same-source re-decode (same model, different decode parameters)',
        'notIndependent': '同源重跑：同一模型、不同解碼參數；不是獨立模型、不是人耳聽核',
        'audio': {'file': '2026.12.02 印度朝聖法師開示（正覺大塔實修指導）.mp3',
                  'sha256': session['_meta']['audioSource']['sha256'],
                  'durationSec': session['_meta']['audioSource']['durationSec']},
        'secondDecode': {'beam_size': 1, 'vad_filter': False, 'condition_on_previous_text': False,
                         'language': 'zh', 'model': 'faster-whisper-large-v3-turbo (CUDA int8)'},
        'decisions': {'keep-genuine-repeat': sum(1 for i in items if i['decision'] == 'keep-genuine-repeat'),
                      'inconclusive': sum(1 for i in items if i['decision'] == 'inconclusive'),
                      'remove-duplicate': 0},
        'removedSpans': [],
        'items': items,
    }
    OUT.write_text(json.dumps(audit, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(json.dumps({'items': len(items), 'decisions': audit['decisions']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
