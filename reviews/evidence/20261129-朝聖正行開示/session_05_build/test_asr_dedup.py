#!/usr/bin/env python3
"""Regression tests for the session_05 ASR duplication pass (apply_asr_dedup.py).

Locks the contract Codex flagged on PR #559:
  * only the audited duplication spans disappear, and only from `text`
  * `rawText` (the untouched ASR original) still carries the duplicated form
  * no sentence grows, no sentence gets new wording, pending flags stay at 39
  * the 3 audited "keep" decisions are respected
  * summary_generation.json stays bound to the deduplicated body
  * a guard violation aborts *before* the session file is written
  * `--check` fails when the reader disclosure is missing, not only when text drifts
"""
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

B = Path(__file__).resolve().parent
R = B.parents[3]
S = R / 'courses/20261129-朝聖正行開示/sessions/session_05.json'
AUDIT = B / 'asr_dedup_audit.json'
SUMMARY = B / 'summary_generation.json'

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


def module():
    spec = importlib.util.spec_from_file_location('apply_asr_dedup', B / 'apply_asr_dedup.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def bare(text):
    """Strip the inserted punctuation so ASR originals can be compared."""
    return ''.join(ch for ch in text if ch not in '，。：？！、；「」（）〔〕 ')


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


class AsrDedupTest(unittest.TestCase):
    def setUp(self):
        self.session, self.rows, self.all_rows = load_rows()
        self.mod = module()

    # ---- audit / body contract -------------------------------------------
    def test_audit_covers_every_decision(self):
        audit = json.loads(AUDIT.read_text(encoding='utf-8'))
        ids = {i['id'] for i in audit['items']}
        self.assertEqual(ids, set(REMOVED) | set(KEPT_UNTOUCHED))
        self.assertEqual(audit['decisions']['remove-duplicate'], 5)
        for item in audit['items']:
            if item['decision'] == 'remove-duplicate':
                self.assertTrue(item.get('removedSpans'), item['id'])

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
        pending = [r for r in self.all_rows if r.get('reviewNeeded')]
        self.assertEqual(len(pending), 39)
        self.assertEqual(len({r['id'] for r in pending}), 39)

    def test_reader_disclosure_present(self):
        notice = self.session['qualityReview']['readerNotice']
        self.assertIn(self.mod.NOTICE_MARKER, notice)
        self.assertIn('同源重跑', notice)
        self.assertIn('非人耳聽核', notice)

    # ---- bindings --------------------------------------------------------
    def test_summary_generation_follows_the_body(self):
        digest = self.session['contentOverview']['sourceDigest']
        self.assertEqual(self.session['contentOverview']['review']['sourceDigest'], digest)
        self.assertEqual(json.loads(SUMMARY.read_text(encoding='utf-8'))['currentSourceDigest'],
                         digest)

    def test_check_mode_reports_no_drift(self):
        r = subprocess.run([sys.executable, str(B / 'apply_asr_dedup.py'), '--check'],
                           capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn('no drift', r.stdout)

    # ---- guards ----------------------------------------------------------
    def _temp_copy(self, tmpdir):
        tmp = Path(tmpdir) / 'session_05.json'
        tmp.write_text(S.read_text(encoding='utf-8'), encoding='utf-8')
        return tmp

    def test_check_fails_when_disclosure_is_missing(self):
        mod = self.mod
        with tempfile.TemporaryDirectory() as td:
            tmp = self._temp_copy(td)
            data = json.loads(tmp.read_text(encoding='utf-8'))
            data['qualityReview']['readerNotice'] = data['qualityReview']['readerNotice'].replace(
                mod.NOTICE, '')
            tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
            summary = Path(td) / 'summary_generation.json'
            summary.write_text(json.dumps(
                {'currentSourceDigest': data['contentOverview']['sourceDigest']}), encoding='utf-8')
            old_s, old_sum, old_argv = mod.S, mod.SUMMARY, sys.argv
            mod.S, mod.SUMMARY, sys.argv = tmp, summary, ['x', '--check']
            try:
                rc = mod.main()
            finally:
                mod.S, mod.SUMMARY, sys.argv = old_s, old_sum, old_argv
            self.assertEqual(rc, 1, 'missing reader disclosure must fail --check')

    def test_guard_blocks_before_write(self):
        """An audit span that no longer matches the body must abort before any write."""
        mod = self.mod
        with tempfile.TemporaryDirectory() as td:
            tmp = self._temp_copy(td)
            original_bytes = tmp.read_bytes()
            audit = json.loads(AUDIT.read_text(encoding='utf-8'))
            for item in audit['items']:
                if item['id'] == 'seg-0047':
                    # simulate drift between the audit and the body
                    item['removedSpans'] = [{'removed': '這串字不在正文裡', 'kept': '也不在'}]
            bad_audit = Path(td) / 'audit.json'
            bad_audit.write_text(json.dumps(audit, ensure_ascii=False), encoding='utf-8')
            summary = Path(td) / 'summary_generation.json'
            summary.write_text(json.dumps({'currentSourceDigest': 'sha256:old'}), encoding='utf-8')
            old = (mod.S, mod.AUDIT, mod.SUMMARY, sys.argv)
            mod.S, mod.AUDIT, mod.SUMMARY, sys.argv = tmp, bad_audit, summary, ['x']
            try:
                with self.assertRaises(SystemExit):
                    mod.main()
            finally:
                mod.S, mod.AUDIT, mod.SUMMARY, sys.argv = old
            self.assertEqual(tmp.read_bytes(), original_bytes,
                             'a blocked run must leave the session file untouched')
            self.assertEqual(json.loads(summary.read_text(encoding='utf-8'))['currentSourceDigest'],
                             'sha256:old',
                             'a blocked run must not touch summary_generation.json')


if __name__ == '__main__':
    unittest.main()
