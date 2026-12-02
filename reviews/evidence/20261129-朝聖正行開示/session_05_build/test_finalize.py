#!/usr/bin/env python3
"""Regression tests for the finalize pass (pending split, audio, digest, page).

Pins the delivery invariants of the release-ready candidate so a later edit cannot
silently re-merge the mechanical punctuation scan into per-sentence reviewNeeded,
drop a substantive flag, or desynchronise the reader page / digest / ledgers.
"""
import copy
import importlib.util
import json
import unittest
from pathlib import Path

B = Path(__file__).resolve().parent
R = B.parents[3]
S = R / 'courses/20261129-朝聖正行開示/sessions/session_05.json'
PAGE = R / 'courses/20261129-朝聖正行開示/publications/lecture_05_quality_review.html'
AUDIO_URL = 'https://gx10-2887.tail378c21.ts.net/audio/20261129-chaosheng-zhengxing/session_05.mp3'
AUDIO_SHA = 'cd0790a3bbb4fb65947963166aee3e0d7e152991bbd79a453684aec5cdd5c1b4'


def load(p):
    return json.loads(Path(p).read_text(encoding='utf-8'))


def module(name):
    spec = importlib.util.spec_from_file_location(name, B / (name + '.py'))
    assert spec and spec.loader
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


class Finalize(unittest.TestCase):
    def setUp(self):
        self.s = load(S)
        self.rows = [x for p in self.s['paragraphs'] for x in p['sentences']]
        self.i = {x['id']: x for x in self.rows}
        self.qr = self.s['qualityReview']
        self.cr = self.qr['consolidatedReview']
        self.pending = [x for x in self.rows if x.get('reviewNeeded')]

    def test_idempotent(self):
        F = module('finalize_session05')
        again, _ = F.transform(self.s)
        self.assertEqual(again, self.s)

    def test_body_times_must_match_the_split_timing_ledger(self):
        """A sentence moved to another *distinct* start must be blocked.

        The earlier gate only rejected two sentences sharing one start, so a body
        moved to any other distinct timecode passed.  finalize now compares every
        ledger sentence's start/end with `ledger.after` (tolerance 1e-6).
        """
        F = module('finalize_session05')
        F.write = lambda path, obj: None      # never touch the committed ledgers here
        ledger = load(B / 'split_timing_ledger.json')
        target = ledger['sentences'][0]['id']
        s = copy.deepcopy(self.s)
        rows = [x for p in s['paragraphs'] for x in p['sentences']]
        row = next(x for x in rows if x['id'] == target)
        row['start'] = round(row['start'] + 0.37, 2)
        self.assertNotEqual(row['start'], self.i[target]['start'])   # still distinct
        with self.assertRaises(SystemExit) as ctx:
            F.transform(s)
        self.assertIn('split_timing_ledger.json disagrees', str(ctx.exception))

    def test_pending_is_substantive_only(self):
        self.assertEqual(len(self.rows), 481)
        self.assertEqual(len(self.pending), self.cr['reviewNeededCount'])
        self.assertEqual(len(self.pending), len(load(B / 'correction_ledger.json')['reviewNeededSentences']))
        for x in self.pending:
            note = (x.get('reviewNote') or '').strip()
            self.assertTrue(note, x['id'])
            self.assertNotIn('U03-', note, x['id'])
            self.assertGreaterEqual(len(note), 10, x['id'])
            if note.startswith('U-'):
                self.assertTrue('原音' in note or '聽核' in note, x['id'])
        for x in self.rows:
            self.assertNotIn('U03-', x.get('reviewNote') or '', x['id'])
        # the seg-0337 negation divergence must stay flagged and disclosed
        self.assertTrue(self.i['seg-0337']['reviewNeeded'])
        self.assertIn('不是', self.i['seg-0337']['reviewNote'])
        self.assertIn('seg-0337', self.qr['readerNotice'])

    def test_mechanical_scan_recorded_as_internal_evidence(self):
        """The mechanical punctuation scan is kept as evidence, not as a second reader count.

        Reader-facing disclosure policy (2026-12-02, 整合方裁決): the reader page counts
        substantive wording doubts only (逐句), so the punctuation-inference layer must not
        appear as a parallel 待核 total. It must still exist as machine-readable evidence
        and the reader notice must state that punctuation is inserted/inferred.
        """
        scan = self.cr['punctuationScan']
        items = load(B / 'punctuation_scan_final.json')['items']
        self.assertEqual(scan['flagged'], len(scan['ids']))
        self.assertEqual(scan['flagged'], len(items))
        self.assertEqual(scan['ids'], [x['id'] for x in items])
        self.assertTrue(set(scan['ids']) <= set(self.i))
        # reader notice: blanket punctuation disclosure, no parallel count, no internal path
        self.assertIn('插入式還原', self.qr['readerNotice'])
        self.assertIn('非來源原樣', self.qr['readerNotice'])
        self.assertNotIn('punctuationScan', self.qr['readerNotice'])
        self.assertNotIn(f"{scan['flagged']} 句", self.qr['readerNotice'])
        self.assertEqual(scan['listFile'], 'reviews/evidence/20261129-朝聖正行開示/session_05_build/punctuation_scan_final.json')

    def test_sentence_boundaries_are_terminal(self):
        for x in self.rows:
            self.assertIn(x['text'][-1], '。？！…', x['id'])
        ids = self.cr['terminalCommaNormalized']
        self.assertEqual(len(ids), len(set(ids)))
        for sid in ids:
            self.assertTrue(self.i[sid]['rawText'].rstrip().endswith('，'), sid)
            self.assertTrue(self.i[sid]['text'].endswith('。'), sid)

    def test_audio_is_published_and_matches_source_hash(self):
        self.assertEqual(self.s['mediaType'], 'audio/mp3')
        self.assertTrue(self.s['audioAvailable'])
        self.assertEqual(self.s['audioUrl'], AUDIO_URL)
        src = self.s['_meta']['audioSource']
        self.assertTrue(src['published'])
        self.assertEqual(src['sha256'], AUDIO_SHA)
        self.assertEqual(src['bytes'], 32154491)

    def test_digest_quotes_and_overview_coverage(self):
        F = module('finalize_session05')
        self.assertEqual(F.compute_digest(self.s), self.s['contentOverview']['sourceDigest'])
        self.assertEqual(self.s['contentOverview']['review']['sourceDigest'],
                         self.s['contentOverview']['sourceDigest'])
        self.assertEqual(load(B / 'summary_generation.json')['currentSourceDigest'],
                         self.s['contentOverview']['sourceDigest'])

        def walk(o):
            if isinstance(o, dict):
                if 'sentenceId' in o and 'quote' in o:
                    self.assertEqual(o['quote'], self.i[o['sentenceId']]['text'], o['sentenceId'])
                for v in o.values():
                    walk(v)
            elif isinstance(o, list):
                for v in o:
                    walk(v)
        walk(self.s['contentOverview'])
        co = self.s['contentOverview']
        self.assertGreaterEqual(len(co['mainPoints']), 3)
        self.assertTrue(any('動機' in p['text'] for p in co['mainPoints']))
        for group in ('mainPoints', 'discussionTopics', 'referenceViews'):
            self.assertTrue(co[group], group)

    def test_reader_page_lists_every_pending_id_in_readable_text(self):
        page = PAGE.read_text(encoding='utf-8')
        self.assertNotIn('課堂原話', page)
        self.assertIn('候選轉寫文字', page)
        self.assertIn('待閱校版', page)
        self.assertNotIn('aria-hidden', page)
        self.assertNotIn('display:none', page)
        self.assertNotIn('hidden', page)
        for x in self.pending:
            self.assertIn(f'data-review-id="{x["id"]}"', page, x['id'])
            self.assertIn(x['text'], page, x['id'])
        self.assertIn(f"{len(self.pending)} 句", page)
        self.assertEqual(self.qr['reviewPage'], PAGE.name)

    def test_no_human_verification_claims(self):
        self.assertFalse(self.qr['humanListened'])
        self.assertFalse(self.qr['humanProofread'])
        self.assertEqual(self.s['publicationState'], 'candidate-review-required')
        self.assertNotIn('humanListened=true', PAGE.read_text(encoding='utf-8'))


if __name__ == '__main__':
    unittest.main()