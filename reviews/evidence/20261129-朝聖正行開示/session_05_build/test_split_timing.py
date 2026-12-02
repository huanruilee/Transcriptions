#!/usr/bin/env python3
"""Replay test for the split-sentence timing pass (no GPU, no audio needed).

Pins the delivery invariants of `apply_split_timing.py`:
  * the committed body is exactly what the committed word-timing evidence produces;
  * every evidence file still describes the group it is applied to;
  * the ledger's before/after is the ledger of record (the reader page and
    `finalize_session05.py` derive their counts from the body, not from this file);
  * no boundary is allocated by character count;
  * **no internal boundary falls inside a word that has audio** — including the two
    cases where the delivered text and the word stream disagree at the sentence end
    (`seg-0834-3` 正文「佛」對詞流「果」, `seg-0720` 正文「煩」對詞流「反」), which
    the previous version skipped and then cut inside the word;
  * a boundary that has no measured silence is recorded as `word-edge` with
    `gapAfter == 0`, never as a silence midpoint.

Run with the transcription-web venv python (opencc), same as `rebuild_ledgers.py`:
    /home/henry/projects/transcription-web/venv/bin/python test_split_timing.py
"""
import copy
import importlib.util
import json
import unittest
from pathlib import Path

B = Path(__file__).resolve().parent
R = B.parents[3]
S = R / 'courses/20261129-朝聖正行開示/sessions/session_05.json'


def load(p):
    return json.loads(Path(p).read_text(encoding='utf-8'))


def module(name):
    spec = importlib.util.spec_from_file_location(name, B / (name + '.py'))
    assert spec and spec.loader
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


class SplitTiming(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.A = module('apply_split_timing')
        cls.session = load(S)
        cls.rows = [x for p in cls.session['paragraphs'] for x in p['sentences']]
        cls.groups = cls.A.find_groups(cls.rows)
        cls.ledger = load(B / 'split_timing_ledger.json')
        cls.words = {g['groupId']: g for g in load(B / 'timings' / 'words.json')['groups']}
        cls.by_id = {x['id']: x for x in cls.rows}

    def group_words(self, gid):
        """Absolute-time word list of one evidence group: window.start + word time."""
        record = self.words[gid]
        offset = record['window']['start']
        out = []
        for seg in record['segments']:
            for word in seg['words']:
                chars = self.A.norm(word[0])
                if chars:
                    out.append({'chars': chars, 'start': offset + float(word[1]),
                                'end': offset + float(word[2])})
        return out

    def inside_word(self, t, words):
        """Words that contain `t` beyond the float-noise tolerance of the published step."""
        eps = self.A.WORD_INTRUSION_EPS
        return [w for w in words
                if w['start'] < t < w['end'] and min(t - w['start'], w['end'] - t) > eps]

    def entries_of(self, gid):
        return [e for e in self.ledger['sentences'] if e['evidence'] == '#' + gid]

    def test_no_sentence_pair_shares_a_start(self):
        starts = [round(x['start'], 2) for x in self.rows]
        self.assertEqual(len(starts), len(set(starts)))
        self.assertEqual(self.groups, [])
        for i in range(1, len(self.rows)):
            self.assertGreaterEqual(self.rows[i]['start'], self.rows[i - 1]['start'])
        for x in self.rows:
            self.assertGreater(x['end'], x['start'], x['id'])

    def test_replay_from_evidence_reproduces_the_body(self):
        # Rebuild the pre-fix state from the ledger's own `before` values, then replay
        # the pass from the committed word-timing evidence and require the delivered body.
        replay = copy.deepcopy(self.session)
        by_id = {x['id']: x for p in replay['paragraphs'] for x in p['sentences']}
        for entry in self.ledger['sentences']:
            by_id[entry['id']]['start'] = entry['before']['start']
            by_id[entry['id']]['end'] = entry['before']['end']
        before_groups = self.A.find_groups([x for p in replay['paragraphs'] for x in p['sentences']])
        self.assertEqual(len(before_groups), len(self.ledger['groups']))
        entries, warnings, diagnostics, touched, intrusion, envelope = self.A.rebuild(
            replay, B / 'timings')
        self.assertEqual(replay, self.session)
        self.assertEqual(len(diagnostics), len(self.ledger['groups']))
        self.assertEqual(entries, self.ledger['sentences'])
        self.assertLessEqual(intrusion, self.A.WORD_INTRUSION_EPS)

    def test_evidence_file_matches_its_groups(self):
        doc = load(B / 'timings' / 'words.json')
        self.assertEqual(len(doc['groups']), len(self.ledger['groups']))
        self.assertEqual(doc['source']['sha256'],
                         self.session['_meta']['audioSource']['sha256'])
        for group in self.ledger['groups']:
            gid = group['groupId']
            record = self.words[gid]
            self.assertEqual(record['window'], group['window'])
            self.assertEqual(record['sentenceIds'], [e['id'] for e in self.entries_of(gid)])
            for seg in record['segments']:
                # the stored segment text is the concatenation of its words
                self.assertEqual(''.join(w[0] for w in seg['words']).replace(' ', ''),
                                 seg['text'].replace(' ', ''))

    def test_no_internal_boundary_falls_inside_a_word(self):
        """Every derived boundary is a word edge or sits in a measured silence."""
        checked = 0
        for group in self.ledger['groups']:
            gid = group['groupId']
            words = self.group_words(gid)
            for entry in self.entries_of(gid):
                if entry['boundarySource'] == 'fallback':
                    continue          # group envelope: inherited ASR segment time
                checked += 1
                t = entry['after']['start']
                hit = self.inside_word(t, words)
                self.assertFalse(hit, '%s start %.3f inside word %r %.3f-%.3f'
                                 % (entry['id'], t, hit[0]['chars'], hit[0]['start'],
                                    hit[0]['end']) if hit else entry['id'])
        self.assertEqual(checked, len(self.ledger['sentences']) - len(self.ledger['groups']))
        self.assertEqual(checked, 62)

    def test_unmatched_sentence_tail_is_not_skipped(self):
        """The two delivered counterexamples: text and word stream disagree at the end.

        seg-0834-3 ends 「…成佛？」 but the word stream has 「成果」; seg-0720 ends
        「…怎麼能不煩？」 but the word stream has 「…不反／除」.  The old pass anchored on
        the last *matched* character and put the boundary in the middle of the
        intervening word (0.11 s and 0.08 s deep).  The boundary must instead be the
        junction in front of the next sentence's first matched word.
        """
        cases = [
            ('seg-0834-4', 3640.64, '佛', '果'),
            ('seg-0720-2', 3009.84, '烦', '反'),
        ]
        for sid, expected, unmatched_char, skipped_word in cases:
            entry = self.by_id[sid]
            self.assertEqual(round(entry['start'], 2), expected, sid)
            ledger_entry = next(e for e in self.ledger['sentences'] if e['id'] == sid)
            self.assertEqual(ledger_entry['boundarySource'], 'word-edge', sid)
            self.assertEqual(ledger_entry['gapAfter'], 0.0, sid)
            self.assertIn(unmatched_char, ledger_entry['unmatchedChars'], sid)
            words = self.group_words(ledger_entry['evidence'][1:])
            skipped = [w for w in words if w['chars'] == skipped_word]
            self.assertTrue(skipped, sid)
            # the skipped word ends exactly at the boundary: the boundary is a word
            # edge, not a point inside the word
            self.assertAlmostEqual(skipped[0]['end'], entry['start'], delta=0.011, msg=sid)
            self.assertGreater(entry['start'], skipped[0]['start'], sid)

    def test_redacted_leading_name_stays_with_its_sentence(self):
        """Codex P2: a sentence that opens with 「〔稱呼待核〕」 must start at the name.

        `timings/words.json` carries 「小」「光」 at 4839.80–4840.44 for the audio behind
        the redacted 「〔稱呼待核〕」 of seg-1103-3.  Leaving those words with the previous
        sentence put this sentence's start on 「會」 (4840.44), so selecting it in the
        reader skipped the name's audio and highlighted the previous sentence instead.
        """
        entry = next(e for e in self.ledger['sentences'] if e['id'] == 'seg-1103-3')
        self.assertEqual(entry['boundarySource'], 'leading-prefix')
        self.assertEqual(round(entry['after']['start'], 2), 4839.80)
        self.assertEqual(entry['leadingUnmatchedChars'], list('〔称呼待核〕'))
        self.assertEqual([w[0] for w in entry['unmatchedWords']], ['小', '光'])
        prev = next(e for e in self.ledger['sentences'] if e['id'] == 'seg-1103-2')
        self.assertEqual(prev['after']['end'], entry['after']['start'])
        words = self.group_words(entry['evidence'][1:])
        self.assertFalse(self.inside_word(entry['after']['start'], words))

    def test_ledger_carries_verifiable_boundary_evidence(self):
        enum = {'silence-midpoint', 'word-edge', 'leading-prefix', 'fallback'}
        sources = {'silence-midpoint': 0, 'word-edge': 0, 'leading-prefix': 0,
                   'fallback': 0}
        for entry in self.ledger['sentences']:
            self.assertEqual(set(entry) - {'unmatchedChars', 'unmatchedWords', 'sharedWord',
                                           'leadingUnmatchedChars'},
                             {'id', 'before', 'after', 'evidence', 'boundarySource',
                              'gapBefore', 'gapAfter', 'anchor'})
            self.assertIn(entry['boundarySource'], enum)
            sources[entry['boundarySource']] += 1
            if entry['boundarySource'] == 'fallback':
                self.assertIsNone(entry['gapBefore'], entry['id'])
                continue
            self.assertIsNotNone(entry['gapBefore'], entry['id'])
            self.assertIsNotNone(entry['gapAfter'], entry['id'])
            self.assertGreaterEqual(entry['gapBefore'], 0.0, entry['id'])
            self.assertGreaterEqual(entry['gapAfter'], 0.0, entry['id'])
            self.assertIn('leftWord', entry['anchor'])
            self.assertIn('rightWord', entry['anchor'])
            if entry['boundarySource'] == 'silence-midpoint':
                self.assertGreaterEqual(entry['gapBefore'] + entry['gapAfter'],
                                        self.A.SILENCE_MIN - 1e-9, entry['id'])
                self.assertAlmostEqual(entry['gapBefore'], entry['gapAfter'], delta=0.002,
                                       msg=entry['id'])
            elif entry['boundarySource'] == 'leading-prefix':
                # the words skipped in front of the next sentence's first matched
                # word are that sentence's opening audio; there may be a measured
                # silence before them, so only the "cut at a word start" part holds
                self.assertEqual(entry['gapAfter'], 0.0, entry['id'])
                self.assertIn('leadingUnmatchedChars', entry, entry['id'])
            else:
                self.assertEqual(entry['gapAfter'], 0.0, entry['id'])
                self.assertLess(entry['gapBefore'], self.A.SILENCE_MIN, entry['id'])
        self.assertEqual(sources, {k: self.ledger['boundarySources'][k] for k in enum})
        self.assertEqual(sources['fallback'], len(self.ledger['groups']))

    def test_silence_midpoints_sit_in_the_measured_gap(self):
        for entry in self.ledger['sentences']:
            if entry['boundarySource'] != 'silence-midpoint':
                continue
            words = self.group_words(entry['evidence'][1:])
            t = entry['after']['start']
            before = max(w['end'] for w in words if w['end'] <= t)
            after = min(w['start'] for w in words if w['start'] >= t)
            self.assertAlmostEqual(t - before, entry['gapBefore'], delta=0.011, msg=entry['id'])
            self.assertAlmostEqual(after - t, entry['gapAfter'], delta=0.011, msg=entry['id'])
            self.assertGreaterEqual(after - before, self.A.SILENCE_MIN - 1e-9, entry['id'])

    def test_envelope_is_the_delivered_segment_timing(self):
        before = self.ledger['before']
        self.assertEqual(before['sharedStartGroups'], len(self.ledger['groups']))
        self.assertEqual(before['sharedStartSentences'], len(self.ledger['sentences']))
        after = self.ledger['after']
        self.assertEqual(after['sharedStartGroups'], 0)
        self.assertEqual(after['distinctStarts'], after['sentences'])
        for group in self.ledger['groups']:
            entries = self.entries_of(group['groupId'])
            self.assertEqual(entries[0]['before']['start'], entries[0]['after']['start'])
            self.assertEqual(entries[-1]['before']['end'], entries[-1]['after']['end'])
            self.assertEqual(entries[0]['boundarySource'], 'fallback')

    def test_envelope_word_overlap_is_counted_and_disclosed(self):
        """The inherited ASR envelope is not word-derived; its overlap is counted.

        The pass must never claim the envelope is a word-level boundary: the ledger
        reports how many of the 2*38 envelope boundaries fall inside a word's audio,
        and the public notice states the same number.
        """
        checks = self.ledger['boundaryChecks']
        self.assertEqual(checks['envelopeBoundaries'], 2 * len(self.ledger['groups']))
        inside = 0
        for group in self.ledger['groups']:
            gid = group['groupId']
            words = self.group_words(gid)
            entries = self.entries_of(gid)
            for t in (entries[0]['after']['start'], entries[-1]['after']['end']):
                if self.inside_word(t, words):
                    inside += 1
        self.assertEqual(checks['envelopeBoundariesInsideWords'], inside)
        notice = self.session['qualityReview']['readerNotice']
        self.assertIn(f'{checks["envelopeBoundaries"]} 個外緣邊界中'
                      f'{checks["envelopeBoundariesInsideWords"]} 個', notice)
        self.assertIn('未宣稱全部位於靜默中點', notice)

    def test_text_and_review_flags_are_untouched(self):
        ids = [x['id'] for x in self.rows]
        self.assertEqual(len(ids), len(set(ids)))
        for x in self.rows:
            self.assertIsInstance(x.get('reviewNeeded'), bool, x['id'])
            self.assertTrue(x['text'].endswith(('。', '？', '！', '…')), x['id'])
        self.assertEqual(sum(1 for x in self.rows if x.get('reviewNeeded')), 39)
        self.assertEqual(self.session['publicationState'], 'candidate-review-required')


if __name__ == '__main__':
    unittest.main(verbosity=2)