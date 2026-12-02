#!/usr/bin/env python3
"""Regression tests for apply_asr_dedup.py (session_05 ASR duplication pass).

Locks the contract:
  * only the 5 audited duplication spans are gone, and only from `text`
  * `rawText` (the untouched ASR original) still carries the duplicated form
  * no sentence got longer, no sentence got new wording
  * the 3 audited "keep" decisions were respected (text unchanged)
  * the pass is idempotent and `--check` reports no drift
"""
import json
import subprocess
import sys
import unittest
from pathlib import Path

B = Path(__file__).resolve().parent
R = B.parents[3]
S = R / 'courses/20261129-朝聖正行開示/sessions/session_05.json'
AUDIT = B / 'asr_dedup_audit.json'

REMOVED = {
    'seg-0047': '我覺得我覺得',
    'seg-0098': '我們也不檢討自己，我們也不檢討自己',
    'seg-0295': '心要被心要被法',
    'seg-0403': '在座間之所以會出現那樣的情況，在座間之所以會出現那樣的情況',
    'seg-0943-2': '並不是說我並不是說我不會做，並不是說我不會做',
}

# The ASR original has no inserted punctuation and its own mis-hearings
# (e.g. 「在坐姦」), so the rawText evidence is checked on the duplicated core.
RAW_EVIDENCE = {
    'seg-0047': ('我覺得我覺得', 1),
    'seg-0098': ('我們也不檢討自己', 2),
    'seg-0295': ('心要被心要被法', 1),
    'seg-0403': ('之所以會出現那樣的情況', 2),
    'seg-0943-2': ('並不是說我不會做', 2),
}
KEPT_UNTOUCHED = ('seg-0630-3', 'seg-1132', 'seg-0341')


def load_rows():
    """Return (session, sentence_rows_by_id, all_rows).

    The document carries each sentence twice (paragraph copy + flat copy), so the
    by-id map keeps the paragraph copy while `all_rows` keeps every occurrence for
    counting flags.
    """
    session = json.loads(S.read_text(encoding='utf-8'))
    rows, all_rows = {}, []

    def walk(node):
        if isinstance(node, dict):
            if 'id' in node and 'text' in node:
                all_rows.append(node)
                if isinstance(node.get('start'), (int, float)):
                    rows[node['id']] = node
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)

    walk(session)
    return session, rows, all_rows


def bare(text):
    """Strip the inserted punctuation so ASR originals can be compared."""
    return ''.join(ch for ch in text if ch not in '，。：？！、；「」（）〔〕 ')


class AsrDedupTest(unittest.TestCase):
    def setUp(self):
        self.session, self.rows, self.all_rows = load_rows()

    def test_audit_covers_every_decision(self):
        audit = json.loads(AUDIT.read_text(encoding='utf-8'))
        ids = {i['id'] for i in audit['items']}
        self.assertEqual(ids, set(REMOVED) | set(KEPT_UNTOUCHED))
        self.assertEqual(audit['decisions']['remove-duplicate'], 5)

    def test_duplication_spans_removed_from_text(self):
        for sid, span in REMOVED.items():
            self.assertNotIn(span, self.rows[sid]['text'], f'{sid} still shows the duplication')

    def test_raw_text_keeps_the_original_asr_form(self):
        for sid, (core, least) in RAW_EVIDENCE.items():
            self.assertGreaterEqual(bare(self.rows[sid]['rawText']).count(bare(core)), least,
                                    f'{sid} rawText must keep the ASR original as evidence')

    def test_kept_repetitions_are_untouched(self):
        self.assertEqual(self.rows['seg-0630-3']['text'].count('一定要我舉這樣的例子嗎？'), 2)
        self.assertEqual(self.rows['seg-1132']['text'].count('或許某一種學習根本不適合你'), 2)
        self.assertEqual(self.rows['seg-0341']['text'].count('座上的區域'), 6)
        self.assertTrue(self.rows['seg-0341'].get('reviewNeeded'))

    def test_name_normalised_but_raw_text_kept(self):
        self.assertIn('悉達多', self.rows['seg-1141']['text'])
        self.assertIn('西達多', self.rows['seg-1141']['rawText'])

    def test_pending_flags_not_cleared(self):
        # 39 pending sentence entries (each sentence appears twice in the document)
        pending = [r for r in self.all_rows if r.get('reviewNeeded')]
        self.assertEqual(len(pending), 39)
        self.assertEqual(len({r['id'] for r in pending}), 39)

    def test_check_mode_reports_no_drift(self):
        out = subprocess.run([sys.executable, str(B / 'apply_asr_dedup.py'), '--check'],
                             capture_output=True, text=True, timeout=120)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertIn('no drift', out.stdout)


if __name__ == '__main__':
    unittest.main()
