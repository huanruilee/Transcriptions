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
sentence text to those words (monotonic character alignment) and derives every
internal boundary from the two words that sit on either side of it:

* the boundary must be after the last **matched** character of the first sentence
  and before the first **matched** character of the second one.  Unmatched
  characters (the delivered text and the word stream disagree, e.g. text 「佛」
  against the word 「果」) are *not* skipped: they are recorded and the boundary is
  never put between a word's start and end;
* if the two anchor words are adjacent and the measured gap between them is at
  least `SILENCE_MIN` (0.20 s), the boundary is the midpoint of that measured
  silence (`boundarySource: silence-midpoint`, `gapBefore == gapAfter == gap/2`);
* otherwise there is no measured silence at the split: either the words touch, or
  unmatched words sit between the anchors.  The boundary then falls on the word
  junction in front of the second sentence's first matched word
  (`boundarySource: word-edge`, `gapBefore == 0`).  It is never placed inside a
  word, and the ledger never calls such a boundary a silence midpoint;
* a sentence whose start is the group's outer envelope (the original ASR segment
  start) is marked `boundarySource: fallback`: that time is inherited, not derived
  from word timings.

The published timecodes have 0.01 s precision while the word timings have 0.001 s
precision.  A boundary is only published if the 0.01 s value is not inside any
word (checked with `WORD_INTRUSION_EPS`, a float-noise tolerance only); if no
neighbouring 0.01 s value works the generator fails closed (`BLOCKED`) instead of
cutting inside a word.

The outer envelope of a group is preserved (first sentence keeps the ASR segment's
start, last sentence keeps its end), so segment-level timing of the whole lecture
stays exactly as delivered and only the internal boundaries are new.  No boundary
is allocated by character count, and no text is touched: only `start`/`end` change.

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
import math
import re
import sys
from collections import OrderedDict
from pathlib import Path

B = Path(__file__).resolve().parent
DEFAULT_SESSION = B.parents[3] / 'courses/20261129-朝聖正行開示/sessions/session_05.json'
TIMINGS = B / 'timings'
LEDGER = B / 'split_timing_ledger.json'
EVIDENCE_FILE = 'timings/words.json'

PUNCT_RE = re.compile(r'[，。？！、：；…（）「」『』〈〉《》〈〉—－·,?!.;:()\[\]\s\u3000]')
SILENCE_MIN = 0.20      # s; a gap at least this long between two adjacent words is silence
WORD_INTRUSION_EPS = 1e-6   # s; float noise only: word times are 0.001 s, published times 0.01 s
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
    """Flatten the stored words; return [{'chars','start','end'}] in window time.

    Evidence schema v3 stores `segments` with words as `[詞, 起, 訖]`; the v1 form
    (full container response) is still accepted so an older record can be replayed.
    The segment text is not stored (it is exactly the concatenation of that
    segment's words); nothing here needs it.
    """
    out = []
    segments = record.get('segments')
    if segments is None:
        segments = (record.get('response') or {}).get('segments') or []
    for seg in segments:
        for word in seg.get('words') or []:
            if isinstance(word, dict):          # schema v1
                raw, start, end = word['w'], word['s'], word['e']
            else:                                # schema v3: [詞, 起, 訖]
                raw, start, end = word[0], word[1], word[2]
            chars = norm(raw)
            if not chars:
                continue
            out.append({'chars': chars, 'start': float(start), 'end': float(end)})
    return out


def word_intrusion(t, words, offset):
    """Largest distance by which `t` lies strictly inside a word's [start, end]."""
    worst = 0.0
    for w in words:
        lo, hi = offset + w['start'], offset + w['end']
        if lo < t < hi:
            worst = max(worst, min(t - lo, hi - t))
    return worst


def publish(t, words, offset, sentence_id):
    """Round to the published 0.01 s step without landing inside a word."""
    best = None
    for cand in sorted({round(t, 2), math.floor(t * 100) / 100, math.ceil(t * 100) / 100},
                       key=lambda x: (abs(x - t), x)):
        intr = word_intrusion(cand, words, offset)
        if intr <= WORD_INTRUSION_EPS:
            return round(cand, 2), intr
        if best is None or intr < best[1]:
            best = (round(cand, 2), intr)
    raise SystemExit('BLOCKED: no 0.01 s boundary near %.4f for %s avoids cutting inside a '
                     'word (closest intrusion %.4f s)' % (t, sentence_id, best[1]))


def align_group(sentences, record):
    """Return per-boundary times (len(sentences)+1 slots) and the ledger reports."""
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
    offset = record['window']['start']

    def boundary_at(boundary_s, lead_chars=''):
        """Boundary in front of S index `boundary_s`, with its evidence report.

        `lead_chars` are the delivered characters at the start of the next sentence
        that the word stream did not match.  When they are a bracketed placeholder
        (a redacted 「〔稱呼待核〕」 whose audio carries the real name), the words
        skipped between the two anchors are that sentence's opening audio, so the
        boundary goes in front of them instead of after them.
        """
        left = [i for i in matched_s if i < boundary_s]
        right = [i for i in matched_s if i >= boundary_s]
        wl = w_index[s_to_w[left[-1]]] if left else None
        wr = w_index[s_to_w[right[0]]] if right else None
        report: dict = {'anchor': {'leftWord': words[wl]['chars'] if wl is not None else None,
                             'rightWord': words[wr]['chars'] if wr is not None else None}}
        if wl is None or wr is None:
            # no matched word on one side: nothing to measure, keep the envelope
            t = words[wr]['start'] if wr is not None else words[wl]['end']
            report.update(boundarySource='fallback', gapBefore=None, gapAfter=None)
            return t, report
        if wl == wr:
            # the two sentences' boundary characters sit inside the same word: it
            # cannot be split, so fall back to that word's start (a word edge)
            report.update(boundarySource='fallback', gapBefore=None,
                          gapAfter=round(words[wr]['start'] - words[wl]['start'], 3),
                          sharedWord=True)
            return words[wl]['start'], report
        # the boundary sits between the last word before it and the first matched
        # word of the next sentence.  Unmatched words in between stay with the
        # previous sentence: they are its trailing audio, not a measured silence —
        # unless the next sentence opens with a redacted placeholder, in which case
        # those words are that sentence's opening audio (see `lead_chars`).
        prev = wr - 1
        skipped = list(range(wl + 1, wr))
        if lead_chars and skipped:
            first = skipped[0]
            report.update(boundarySource='leading-prefix',
                          leadingUnmatchedChars=list(lead_chars),
                          gapBefore=round(words[first]['start'] - words[wl]['end'], 3),
                          gapAfter=0.0)
            return words[first]['start'], report
        gap = words[wr]['start'] - words[prev]['end']
        if gap >= SILENCE_MIN:
            report.update(boundarySource='silence-midpoint',
                          gapBefore=round(gap / 2, 3), gapAfter=round(gap / 2, 3))
            return words[prev]['end'] + gap / 2, report
        # no measured silence: cut at the word junction in front of the next
        # sentence's first matched word
        report.update(boundarySource='word-edge', gapBefore=round(gap, 3), gapAfter=0.0)
        return words[wr]['start'], report

    boundaries, reports, max_intrusion = [round(sentences[0]['start'], 2)], [], 0.0
    for k in range(1, len(sentences)):
        boundary_s = s_spans[k][0]
        right_all = [i for i in matched_s if i >= boundary_s]
        lead_chars = s_text[boundary_s:right_all[0]] if right_all else ''
        # only a bracketed placeholder marks words that belong to the next sentence;
        # a bare unmatched character is an ASR mismatch, not a moved boundary
        if not (lead_chars.startswith('〔') and lead_chars.endswith('〕')):
            lead_chars = ''
        t, report = boundary_at(boundary_s, lead_chars)
        # characters of the previous sentence that the word stream did not match
        left = [i for i in matched_s if i < boundary_s]
        unmatched = s_text[(left[-1] + 1 if left else 0):boundary_s]
        if unmatched:
            report['unmatchedChars'] = list(unmatched)
        right = [i for i in matched_s if i >= boundary_s]
        if left and right and report.get('anchor') and not report.get('sharedWord'):
            wl = w_index[s_to_w[left[-1]]]
            wr = w_index[s_to_w[right[0]]]
            skipped = words[wl + 1:wr]
            if skipped:
                report['unmatchedWords'] = [[w['chars'], round(offset + w['start'], 3),
                                             round(offset + w['end'], 3)] for w in skipped]
        t, intr = publish(offset + t, words, offset, sentences[k]['id'])
        if intr > max_intrusion:
            max_intrusion = intr
        boundaries.append(t)
        reports.append(report)
    boundaries.append(round(max(s['end'] for s in sentences), 2))

    # fail closed instead of silently nudging a boundary into a word
    for i in range(1, len(boundaries)):
        if boundaries[i] <= boundaries[i - 1]:
            raise SystemExit('BLOCKED: boundary %d of group %s is not strictly increasing '
                             '(%.2f -> %.2f)' % (i, sentences[0]['id'],
                                                 boundaries[i - 1], boundaries[i]))

    # the outer envelope is the delivered ASR segment timing: report how often it
    # falls inside a word's audio (inherited ASR imprecision, not moved by this pass)
    envelope = [word_intrusion(boundaries[0], words, offset),
                word_intrusion(boundaries[-1], words, offset)]
    matched_chars = len(matched_s)
    return boundaries, reports, max_intrusion, {'groupChars': len(s_text),
                                                'matchedChars': matched_chars,
                                                'words': len(words),
                                                'envelopeInsideWord': sum(
                                                    1 for d in envelope
                                                    if d > WORD_INTRUSION_EPS)}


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
    touched, worst_intrusion, envelope_inside = 0, 0.0, 0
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
        boundaries, reports, intrusion, diag = align_group(group, record)
        worst_intrusion = max(worst_intrusion, intrusion)
        envelope_inside += diag['envelopeInsideWord']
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
            entry = OrderedDict([
                ('id', sent['id']),
                ('before', before),
                ('after', after),
                ('evidence', '#' + gid),
                ('boundarySource', 'fallback' if idx == 0 else reports[idx - 1]['boundarySource']),
                ('gapBefore', None if idx == 0 else reports[idx - 1].get('gapBefore')),
                ('gapAfter', None if idx == 0 else reports[idx - 1].get('gapAfter')),
                ('anchor', None if idx == 0 else reports[idx - 1]['anchor']),
            ])
            if idx:
                for key in ('unmatchedChars', 'unmatchedWords', 'sharedWord',
                            'leadingUnmatchedChars'):
                    if key in reports[idx - 1]:
                        entry[key] = reports[idx - 1][key]
            ledger_entries.append(entry)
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
    return ledger_entries, warnings, diagnostics, touched, worst_intrusion, envelope_inside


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
    entries, warnings, diagnostics, touched, worst, envelope_inside = rebuild(
        session, Path(args.timings))
    after = timeline_report(session)

    if after['sharedStartGroups'] or after['nonMonotonicStarts'] or after['nonPositiveDurations']:
        print(json.dumps({'after': after, 'warnings': warnings}, ensure_ascii=False, indent=1))
        raise SystemExit('BLOCKED: timeline still inconsistent')

    sources = OrderedDict()
    for e in entries:
        sources[e['boundarySource']] = sources.get(e['boundarySource'], 0) + 1

    ledger = OrderedDict([
        ('schema', 'chaosheng-split-timing-ledger/v2'),
        ('session', 'session_05'),
        ('rule', 'split-sentence boundaries from word-level audio timings: after the last '
                 'matched character of the previous sentence and before the first matched '
                 'character of the next; silence-midpoint only inside a measured silence '
                 '>= %.2f s, otherwise the word junction in front of the next matched word; '
                 'a next sentence that opens with a redacted placeholder keeps the words '
                 'skipped in front of its first matched word (leading-prefix); '
                 'outer ASR-segment envelope preserved; no text change; no character-count '
                 'allocation' % SILENCE_MIN),
        ('evidence', 'session_05_build/timings/ (faster-whisper large-v3-turbo, '
                     'word_timestamps=True, same published audio); per-sentence evidence '
                     'is timings/words.json#<groupId>'),
        ('boundarySources', OrderedDict([
            ('silence-midpoint', sources.get('silence-midpoint', 0)),
            ('word-edge', sources.get('word-edge', 0)),
            ('leading-prefix', sources.get('leading-prefix', 0)),
            ('fallback', sources.get('fallback', 0)),
            ('fallbackNote', 'fallback = 該句 start 為組外緣（沿用原 ASR 段起點），'
                             '非詞級時間戳導出'),
        ])),
        ('boundaryChecks', OrderedDict([
            ('wordIntrusionToleranceSec', WORD_INTRUSION_EPS),
            ('maxInternalWordIntrusionSec', round(worst, 4)),
            ('envelopeBoundaries', 2 * len(diagnostics)),
            ('envelopeBoundariesInsideWords', envelope_inside),
            ('envelopeNote', '組外緣沿用原 ASR 段起點／終點，非詞級導出；落於詞的發音區間者'
                             '屬 ASR 段級時間戳既有不精確度，本卡未改，已於公開頁揭露'),
        ])),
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
                      'groups': len(diagnostics), 'boundarySources': sources,
                      'boundaryChecks': ledger['boundaryChecks'],
                      'warnings': warnings[:10],
                      'warningCount': len(warnings), 'dryRun': args.dry_run},
                     ensure_ascii=False, indent=1))
    return 0


if __name__ == '__main__':
    sys.exit(main())