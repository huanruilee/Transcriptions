#!/usr/bin/env python3
"""Step 2: cleaned ASR -> punctuated text (local model, insertion-only) -> sentences.

Punctuation restoration runs on the LOCAL ollama endpoint (127.0.0.1:18798,
qwen3vl-4b). It is insertion-only and every chunk is verified: stripping
punctuation from the model output must reproduce the input character for
character. Chunks that fail verification twice fall back to a deterministic
marker-based punctuator and are recorded in the report.

Output: build/punctuated.json  {fullText, windows[], report{}}
"""
from __future__ import annotations

import json
import re
import sys
import time
import urllib.request
from pathlib import Path

PUNCT = '，。？！、：；…（）「」『』〈〉《》—·,?!.;:'
PUNCT_SET = set(PUNCT) | set(' \t\n\r')
STRIP_RE = re.compile('[%s]' % re.escape(PUNCT + ' \t\n\r'))
ENDPOINT = 'http://127.0.0.1:18798/v1/chat/completions'
MODEL = 'qwen3vl-4b'
FEWSHOT = """範例1
輸入：各位早安今天我們要講的是四聖諦為什麼以苦為主軸
輸出：各位早安，今天我們要講的是四聖諦為什麼以苦為主軸？

範例2
輸入：他問我為什麼對某一班比較好對我們班沒有這麼好我回答說但各位可能都忘了背後的因緣
輸出：他問我：為什麼對某一班比較好，對我們班沒有這麼好？我回答說：但各位可能都忘了背後的因緣。

範例3
輸入：在座間的時候我們覺得這個法跟自己無關是怎麼造成的
輸出：在座間的時候，我們覺得這個法跟自己無關，是怎麼造成的？

"""
PROMPT = (FEWSHOT + '任務：只插入全形標點，不得增刪替換任何字。直接輸出「輸出：」後的文字。\n'
          '輸入：%s\n輸出：')

MARKERS = ('但是', '可是', '不過', '所以', '因為', '然後', '如果', '其實', '而且', '因此',
           '接著', '最後', '比方說', '比如說', '例如', '第一個', '第二個', '第三個',
           '就是說', '也就是', '另外', '同時', '結果', '至於', '關於', '雖然', '既然',
           '否則', '不然', '於是', '然而', '此外', '總之', '簡單來說', '換句話說',
           '那', '好', '再來', '還有', '對')
Q_TAIL = ('嗎', '呢', '吧')


def strip_punct(s: str) -> str:
    return STRIP_RE.sub('', s)


def marker_fallback(text: str) -> str:
    """Deterministic insertion-only punctuator: comma before discourse markers,
    full stop before a marker that starts a new clause after >=12 chars."""
    out = []
    i = 0
    n = len(text)
    while i < n:
        hit = None
        for m in MARKERS:
            if text.startswith(m, i) and i > 0:
                hit = m
                break
        if hit and i > 6:
            if len(''.join(out)) - len(''.join(out).rstrip('，。')) > 0 or out[-1] in '，。':
                pass
            out.append('，')
        out.append(text[i])
        i += 1
    s = ''.join(out).lstrip('，')
    s = re.sub('，{2,}', '，', s)
    return s


def call_model(text: str) -> str | None:
    body = json.dumps({'model': MODEL,
                       'messages': [{'role': 'user', 'content': PROMPT % text}],
                       'stream': False,
                       'options': {'temperature': 0, 'num_predict': 2048}}).encode()
    req = urllib.request.Request(ENDPOINT, data=body, headers={'Content-Type': 'application/json'})
    try:
        raw = json.loads(urllib.request.urlopen(req, timeout=300).read())
    except Exception as exc:                                   # noqa: BLE001
        print('[warn] model call failed: %s' % exc, flush=True)
        return None
    out = raw['choices'][0]['message']['content'].strip()
    out = re.sub(r'^輸出[：:]\s*', '', out)
    out = out.strip().strip('"')
    return out


def punctuate_chunk(text: str) -> tuple[str, str]:
    for attempt in (1, 2):
        out = call_model(text)
        if out is not None and strip_punct(out) == text:
            return out, 'model'
        if out is not None:
            print('[warn] chunk mismatch attempt %d (len %d vs %d)'
                  % (attempt, len(strip_punct(out)), len(text)), flush=True)
    return marker_fallback(text), 'marker-fallback'


def main():
    cleaned_path, out_path = sys.argv[1], sys.argv[2]
    cleaned = json.loads(Path(cleaned_path).read_text(encoding='utf-8'))
    segs = cleaned['segments']
    # bare text = cleaned ASR with punctuation removed; segment bare spans recorded
    parts, spans, pos = [], [], 0
    for seg in segs:
        bare = strip_punct(seg['text'])
        spans.append([pos, pos + len(bare)])
        parts.append(bare)
        pos += len(bare)
    full = ''.join(parts)

    # chunk at segment boundaries, ~600 bare chars per call
    chunks, cur, cur_len, start = [], [], 0, 0
    for idx, (s, e) in enumerate(spans):
        cur.append((s, e))
        cur_len += e - s
        if cur_len >= 600:
            chunks.append((cur[0][0], cur[-1][1]))
            cur, cur_len = [], 0
    if cur:
        chunks.append((cur[0][0], cur[-1][1]))

    windows, pieces, ok_model, ok_fallback = [], [], 0, 0
    t0 = time.time()
    for i, (s, e) in enumerate(chunks):
        piece, how = punctuate_chunk(full[s:e])
        pieces.append(piece)
        if how == 'model':
            ok_model += 1
        else:
            ok_fallback += 1
        windows.append({'index': i, 'start': s, 'end': e, 'chars': e - s, 'method': how})
        print('[%d/%d] %d chars via %s (%.0fs)' % (i + 1, len(chunks), e - s, how,
                                                   time.time() - t0), flush=True)
    full_text = ''.join(pieces)
    assert strip_punct(full_text) == full, 'punctuation restoration changed characters'
    doc = {'schema': 'punctuated/v1',
           'source': cleaned_path,
           'engine': {'method': 'local ollama %s (%s)' % (MODEL, ENDPOINT),
                      'policy': 'insertion-only; every chunk verified strip(out)==in'},
           'bareChars': len(full),
           'fullText': full_text,
           'segments': [{'index': i, 'start': s, 'end': e} for i, (s, e) in enumerate(spans)],
           'windows': windows,
           'report': {'chunks': len(chunks), 'modelVerified': ok_model,
                      'markerFallback': ok_fallback, 'seconds': round(time.time() - t0, 1)}}
    Path(out_path).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print('punctuated: %d bare chars, %d chunks, model=%d fallback=%d'
          % (len(full), len(chunks), ok_model, ok_fallback))
    return 0


if __name__ == '__main__':
    sys.exit(main())
