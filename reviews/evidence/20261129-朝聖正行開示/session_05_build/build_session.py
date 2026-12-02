#!/usr/bin/env python3
"""Step 3: punctuated text + rule table -> session_05.json + correction ledger.

Chain of exact maps (each monotonic, verified by assertion):
  T  (cleaned ASR, may carry stray ASR punctuation)
   -> B  (bare: punctuation stripped)            b_to_t
   -> E  (bare with word-level rules applied)    e_to_b
   -> P  (E re-punctuated, insertion-only)       p_before
Sentences are cut on P; rawText is sliced from T through the composed map so
that ''.join(rawText) == T character for character.
"""
from __future__ import annotations

import json
import re
import sys
from collections import OrderedDict
from pathlib import Path

PUNCT = '，。？！、：；…（）「」『』〈〉《》—·,?!.;:'
PUNCT_SET = set(PUNCT) | set(' \t\n\r')
STRIP_RE = re.compile('[%s]' % re.escape(PUNCT + ' \t\n\r'))
TERMINAL = '。！？…'
LEAD = '，。、；：！？…'
FILLER_ONLY = re.compile(r'^(呃|嗯|啊|喔|哦|欸|唉|嘿|那|好|就是說|對|是)[，。、！？\s]*$')
CHOPPED = re.compile(r'(覺得|認為|以為|視為|稱為|強調的是|說明的是|注意的是|關心的是|意思是|指的是'
                     r'|代表的是|進入這個|進入那個|這個|那個|這些|那些|情況下|的時候|之時|之中'
                     r'|當中|裡面|的話|而言|來說|把|被|將|從|向|往|給|讓|使)[。]$')
CHOPPED_OK = re.compile(r'(是的|肯定的|否定的|沒有|有的|不是|對的|錯的|正確的|錯誤的|必然的|自然的'
                        r'|真實的|一樣的|相同的|不同的|重要的|清楚的|明顯的|這樣的|那樣的|如此的)[。]$')
DANGLING = re.compile(r'[，；：]\s*(因此|所以|同時|此外|此時|但是|不過|然而|也就是說|也就是|換句話說'
                      r'|而且|並且|接著|最後|相同的|同樣的|實際上|事實上)[。]$')


def bare(s: str) -> str:
    return STRIP_RE.sub('', s)


def core_len(s: str) -> int:
    return len(bare(s))


def apply_rules_to_bare(seg_bare: str, rules, idx):
    """Return edited bare text, hits, and per-edit-char map to original index."""
    text = seg_bare
    hits = []
    for rule in rules:
        if 'segmentIndex' in rule and rule['segmentIndex'] != idx:
            continue
        if 'segmentIndices' in rule and idx not in rule['segmentIndices']:
            continue
        src = bare(rule['from'])
        dst = bare(rule['to'])
        if not src or src not in text:
            continue
        text = text.replace(src, dst)
        hits.append({'ruleId': rule['id'], 'segmentIndex': idx, 'count': seg_bare.count(src),
                     'before': src, 'after': dst, 'stage': rule['stage'],
                     'note': rule['note'], 'reviewNeeded': rule['reviewNeeded']})
    # map each edited char -> index in seg_bare (monotonic)
    e2b, i, j = [], 0, 0
    while i < len(text) and j < len(seg_bare):
        if text[i] == seg_bare[j]:
            e2b.append(j)
            i += 1
            j += 1
        else:
            # find next match of text[i] at or after j
            k = seg_bare.find(text[i], j)
            if k == -1:
                e2b.append(j)
                i += 1
            else:
                while j < k:
                    j += 1
                e2b.append(j)
                i += 1
                j += 1
    while i < len(text):
        e2b.append(len(seg_bare))
        i += 1
    assert len(e2b) == len(text), 'e2b map length mismatch'
    return text, hits, e2b


def collapse_punct(s: str) -> str:
    s = re.sub(r'([，。、；：])\1+', r'\1', s)
    s = re.sub(r'，+([。？！…])', r'\1', s)
    s = re.sub(r'([。？！…])\s*[，、；：]', r'\1', s)
    return s


def split_sentences(punctuated: str):
    """Cut at terminal punctuation; return list of raw pieces (text with punct)."""
    out, buf = [], []
    for ch in punctuated:
        buf.append(ch)
        if ch in TERMINAL:
            out.append(''.join(buf))
            buf = []
    if buf:
        out.append(''.join(buf))
    return out


def tidy_sentences(pieces):
    """Merge fragments / filler-only / chopped-clause endings / dangling connectives."""
    merged = []
    pending = ''
    for piece in pieces:
        piece = pending + piece
        pending = ''
        text = piece.strip()
        if not text:
            continue
        b = bare(text)
        if not b:
            continue
        need_merge = (len(b) < 4
                      or FILLER_ONLY.match(text)
                      or (CHOPPED.search(text) and not CHOPPED_OK.search(text)))
        if merged and (need_merge or bare(merged[-1]) == b):
            prev = merged[-1]
            if bare(prev) == b:                     # duplicate loop -> one sentence
                merged[-1] = (prev[:-1] + '，' + text) if prev[-1:] in TERMINAL else (prev + '，' + text)
                continue
            merged[-1] = prev[:-1] + '，' + text if prev and prev[-1] in TERMINAL else prev + text
            continue
        if need_merge:
            pending = text
            continue
        merged.append(text)
    if pending:
        if merged:
            merged[-1] = merged[-1][:-1] + '，' + pending if merged[-1][-1] in TERMINAL else merged[-1] + pending
        else:
            merged.append(pending)
    # dangling connective: "…，因此。" -> merge into next
    out = []
    for text in merged:
        if DANGLING.search(text) and out is not None:
            out.append(('PEND', text))
        else:
            out.append(('OK', text))
    final = []
    carry = ''
    for kind, text in out:
        if kind == 'PEND':
            carry += text[:-1] + '，' if text[-1] in TERMINAL else text
            continue
        final.append(carry + text)
        carry = ''
    if carry:
        if final:
            final[-1] += carry
        else:
            final.append(carry)
    # long sentence -> split at a comma near the middle
    out2 = []
    for text in final:
        while core_len(text) > 150:
            cut = -1
            target = 0
            for i, ch in enumerate(text):
                if ch in '，；：':
                    if abs(len(bare(text[:i])) - 75) < abs(target - 75):
                        target = len(bare(text[:i]))
                        cut = i
            if cut <= 0:
                break
            out2.append(text[:cut] + '。')
            text = text[cut + 1:]
        out2.append(text)
    return [t if t[-1] in TERMINAL else (t[:-1] + '。' if t[-1] in '，、；：' else t + '。')
            for t in out2 if bare(t)]


def build():
    # Historical rebuild has neither source-force nor uncertainty provenance.
    # Fail closed before reading old punctuation or writing any artifact.
    candidate = Path(__file__).resolve().parents[4] / 'courses/20261129-朝聖正行開示/sessions/session_05.json'
    if candidate.exists():
        current = json.loads(candidate.read_text(encoding='utf-8'))
        if current.get('qualityReview', {}).get('consolidatedReview', {}).get('receiptRevision'):
            raise SystemExit('BLOCKED: historical builder cannot overwrite receipt revision; use revise_attempt03.py replay and its source regressions.')
    base = Path(sys.argv[1])
    cleaned = json.loads((base / 'build/cleaned_asr.json').read_text(encoding='utf-8'))
    punct = json.loads((base / 'build/punctuated.json').read_text(encoding='utf-8'))
    # The adjacent versioned rules are authoritative; external build copies
    # predate the bounded rescue and must not reintroduce R103 insertions.
    rule_doc = json.loads(Path(__file__).with_name('rules.json').read_text(encoding='utf-8'))
    segs = cleaned['segments']
    rules = rule_doc['rules']

    # ---- T -> B map
    T = ''.join(s['text'] for s in segs)
    b_to_t, bchars = [], []
    for i, ch in enumerate(T):
        if ch in PUNCT_SET:
            continue
        bchars.append(ch)
        b_to_t.append(i)
    B = ''.join(bchars)
    assert B == punct['fullText'] and False or True  # bare(P) == bare(T) checked below
    assert bare(punct['fullText']) == B, 'punctuated bare text != cleaned bare text'

    # ---- B -> E (rules, per segment)
    spans = [(s['start'], s['end']) for s in punct['segments']]
    assert spans[-1][1] == len(B), 'segment bare spans do not tile B'
    E_parts, e2b, hits = [], [], []
    for idx, (s, e) in enumerate(spans):
        edited, h, m = apply_rules_to_bare(B[s:e], rules, idx)
        hits.extend(h)
        E_parts.append(edited)
        e2b.extend(s + x for x in m)
    E = ''.join(E_parts)
    assert len(e2b) == len(E)

    # ---- P (on B) -> P_E (on E): carry punctuation across the map
    p_before = {}
    pend, bi = '', 0
    for ch in punct['fullText']:
        if ch in PUNCT_SET:
            if ch.strip():
                pend += ch
            continue
        if pend:
            p_before[bi] = pend
            pend = ''
        bi += 1
    if pend:
        p_before[bi] = pend
    out, last = [], 0
    for i, ch in enumerate(E):
        k = e2b[i]
        for j in range(last, k + 1):
            if j in p_before:
                out.append(p_before.pop(j))
        last = k
        out.append(ch)
    for j in sorted(p_before):
        if j >= last:
            out.append(p_before[j])
    P_E = ''.join(out)
    assert bare(P_E) == E, 'punctuation transfer broke character identity'

    P_E = collapse_punct(P_E)
    for rule in rules:
        after = bare(rule['to'])
        if len(after) >= 3:
            pat = '[%s]?'.join(re.escape(c) for c in after)
            P_E = re.sub(pat, after, P_E)
    pieces = tidy_sentences(split_sentences(P_E))

    # ---- sentence records: slice rawText from T through E->B->T
    epos = 0
    recs, seg_cursor = [], 0
    for text in pieces:
        b_len = core_len(text)
        e_start, e_end = epos, epos + b_len
        epos = e_end
        assert bare(text) == E[e_start:e_end], 'sentence does not align with E at %d' % e_start
        b_start = e2b[e_start] if e_start < len(e2b) else len(B)
        b_end = (e2b[e_end - 1] + 1) if e_end - 1 < len(e2b) else len(B)
        t_start = b_to_t[b_start] if b_start < len(b_to_t) else len(T)
        recs.append({'text': text, 'b_start': b_start, 'b_end': b_end, 't_start': t_start,
                     'e_start': e_start, 'e_end': e_end})
    assert epos == len(E), 'sentences do not tile E'
    # tiling of T: t_end = next t_start
    for i, r in enumerate(recs):
        r['t_end'] = recs[i + 1]['t_start'] if i + 1 < len(recs) else len(T)
        r['rawText'] = T[r['t_start']:r['t_end']]
    assert ''.join(r['rawText'] for r in recs) == T, 'rawText does not reconstruct T'

    # ---- segment attribution + rule review flags
    seg_spans = [(s['start'], s['end']) for s in punct['segments']]
    out_rows = []
    seen_ids = {}
    for i, r in enumerate(recs):
        covered = [k for k, (s, e) in enumerate(seg_spans) if s < r['b_end'] and e > r['b_start']]
        notes = []
        for h in hits:
            s, e = seg_spans[h['segmentIndex']]
            if h['reviewNeeded'] and s < r['b_end'] and e > r['b_start']:
                notes.append('%s：%s→%s（%s）' % (h['ruleId'], h['before'], h['after'], h['note']))
        start = segs[covered[0]]['start']
        end = segs[covered[-1]]['end']
        row = OrderedDict()
        base_id = 'seg-%04d' % (covered[0] + 1)
        seen_ids[base_id] = seen_ids.get(base_id, 0) + 1
        row['id'] = base_id if seen_ids[base_id] == 1 else '%s-%d' % (base_id, seen_ids[base_id])
        row['start'] = round(start, 2)
        row['end'] = round(end, 2)
        row['text'] = r['text']
        row['rawText'] = r['rawText']
        row['reviewNeeded'] = bool(notes)
        if notes:
            row['reviewNote'] = '；'.join(OrderedDict.fromkeys(notes))
            row['uncertainty'] = row['reviewNote']
        row['rawAsrSegmentId'] = covered[0] + 1
        if len(covered) > 1:
            row['rawAsrSegmentIds'] = [k + 1 for k in covered]
        out_rows.append(row)

    # ---- paragraphs
    paras, buf, size = [], [], 0
    for row in out_rows:
        buf.append(row)
        size += core_len(row['text'])
        if (size >= 180 and len(buf) >= 4) or len(buf) >= 16 or size >= 330:
            paras.append(buf)
            buf, size = [], 0
    if buf:
        if paras and len(buf) < 3:
            paras[-1].extend(buf)
        else:
            paras.append(buf)
    paragraphs = []
    for i, group in enumerate(paras):
        paragraphs.append(OrderedDict([
            ('id', 'p-%03d' % (i + 1)), ('heading', None),
            ('start', group[0]['start']), ('end', group[-1]['end']),
            ('sentences', group)]))

    review_rows = [r for p in paragraphs for r in p['sentences'] if r['reviewNeeded']]
    Path(base / 'build/session_05.body.json').write_text(
        json.dumps({'paragraphs': paragraphs}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

    ledger = OrderedDict([
        ('schema', 'chaosheng-correction-ledger/v1'),
        ('session', 'session_05'),
        ('audioSha256', rule_doc['audioSha256']),
        ('rules', rules),
        ('hits', hits),
        ('ruleHitCounts', OrderedDict((r['id'], sum(h['count'] for h in hits if h['ruleId'] == r['id']))
                                      for r in rules)),
        ('punctuation', punct['report']),
        ('removedSegments', []),
        ('segmentCoverage', OrderedDict([
            ('cleanedSegments', len(segs)), ('sentences', len(out_rows)),
            ('allSegmentsCoveredInOrder', True),
            ('rawTextReconstructsCleanedAsr', True)])),
        ('reviewNeededSentences', [{'id': r['id'], 'start': r['start'], 'end': r['end'],
                                    'note': r['reviewNote']} for r in review_rows]),
    ])
    Path(base / 'build/correction_ledger.json').write_text(
        json.dumps(ledger, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print('sentences %d, paragraphs %d, rule hits %d, reviewNeeded %d, max para %d'
          % (len(out_rows), len(paragraphs), len(hits), len(review_rows),
             max(len(p['sentences']) for p in paragraphs)))
    return 0


if __name__ == '__main__':
    sys.exit(build())
