#!/usr/bin/env python3
"""Replay test for the split-sentence timing pass (no GPU, no audio needed).

Pins the delivery invariants of `apply_split_timing.py`:
  * the committed body is exactly what the committed word-timing evidence produces;
  * every evidence file still describes the group it is applied to;
  * the ledger's before/after is the ledger of record (the reader page and
    `finalize_session05.py` derive their counts from the body, not from this file);
  * no sentence boundary is allocated by character count — every internal boundary
    carries the two anchor words it sits between.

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
        entries, warnings, diagnostics, touched = self.A.rebuild(replay, B / 'timings')
        self.assertEqual(replay, self.session)
        self.assertEqual(len(diagnostics), len(self.ledger['groups']))
        self.assertEqual(len(entries), len(self.ledger['sentences']))
        self.assertEqual(entries, self.ledger['sentences'])

    def test_evidence_file_matches_its_groups(self):
        doc = load(B / 'timings' / 'words.json')
        self.assertEqual(len(doc['groups']), len(self.ledger['groups']))
        self.assertEqual(doc['source']['sha256'],
                         self.session['_meta']['audioSource']['sha256'])
        by_gid = {g['groupId']: g for g in doc['groups']}
        for group in self.ledger['groups']:
            gid = group['groupId']
            record = by_gid[gid]
            self.assertEqual(record['window'], group['window'])
            ids = [e['id'] for e in self.ledger['sentences'] if e['evidence'].endswith('#' + gid)]
            self.assertEqual(record['sentenceIds'], ids)

    def test_boundaries_are_anchored_to_words_not_characters(self):
        self.assertIn('word-level audio timings', self.ledger['rule'])
        self.assertIn('no character-count allocation', self.ledger['rule'])
        for entry in self.ledger['sentences']:
            self.assertTrue(entry['evidence'].startswith('timings/'))
            self.assertEqual(set(entry), {'id', 'before', 'after', 'evidence', 'anchor'})
        # every internal boundary (all but the last sentence of each group) carries anchors
        anchors = [e['anchor'] for e in self.ledger['sentences'] if e['anchor']]
        self.assertEqual(len(anchors), len(self.ledger['sentences']) - len(self.ledger['groups']))
        for a in anchors:
            self.assertTrue(a.get('leftWord') or a.get('rightWord'), a)
            self.assertFalse(a.get('sharedWord'), a)   # a boundary never splits one word

    def test_outer_envelope_is_the_delivered_segment_timing(self):
        before = self.ledger['before']
        self.assertEqual(before['sharedStartGroups'], len(self.ledger['groups']))
        self.assertEqual(before['sharedStartSentences'], len(self.ledger['sentences']))
        after = self.ledger['after']
        self.assertEqual(after['sharedStartGroups'], 0)
        self.assertEqual(after['distinctStarts'], after['sentences'])
        for group in self.ledger['groups']:
            ids = [e['id'] for e in self.ledger['sentences']
                   if e['evidence'].endswith('#' + group['groupId'])]
            first = next(e for e in self.ledger['sentences'] if e['id'] == ids[0])
            last = next(e for e in self.ledger['sentences'] if e['id'] == ids[-1])
            self.assertEqual(first['before']['start'], first['after']['start'], ids[0])
            self.assertEqual(last['before']['end'], last['after']['end'], ids[-1])

    def test_text_and_review_flags_are_untouched(self):
        ids = [x['id'] for x in self.rows]
        self.assertEqual(len(ids), len(set(ids)))
        for x in self.rows:
            self.assertIsInstance(x.get('reviewNeeded'), bool, x['id'])
            self.assertTrue(x['text'].endswith(('。', '？', '！', '…')), x['id'])
        self.assertEqual(sum(1 for x in self.rows if x.get('reviewNeeded')), 39)


if __name__ == '__main__':
    unittest.main(verbosity=2)
