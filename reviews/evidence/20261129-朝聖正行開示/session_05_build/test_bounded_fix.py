#!/usr/bin/env python3
"""Session-05 bounded rescue regressions; no ASR or source writes."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
SESSION = ROOT / 'courses/20261129-朝聖正行開示/sessions/session_05.json'


def module(name):
    spec = importlib.util.spec_from_file_location(name, HERE / (name + '.py'))
    assert spec is not None and spec.loader is not None
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


class BoundedFixTests(unittest.TestCase):
    def test_rule_allowlist_and_backward_single_scope(self):
        builder = module('build_session')
        rules = json.loads((HERE / 'rules.json').read_text())['rules']
        for idx in [1115, 1117, 1119, 100]:
            text, hits, _ = builder.apply_rules_to_bare('應該是牧羊女', rules, idx)
            self.assertEqual(text, '應該是牧牛女' if idx in [1115, 1117] else '應該是牧羊女')
            self.assertEqual(any(h['ruleId'] == 'R103' for h in hits), idx in [1115, 1117])
        rule = dict(id='test', segmentIndex=5, stage='test', note='', reviewNeeded=False,
                    **{'from': '甲', 'to': '乙'})
        self.assertEqual(builder.apply_rules_to_bare('甲', [rule], 5)[0], '乙')
        self.assertEqual(builder.apply_rules_to_bare('甲', [rule], 6)[0], '甲')

    def test_render_discloses_real_divergences_and_rebuilds_bytes(self):
        s = json.loads(SESSION.read_text())
        with tempfile.TemporaryDirectory(dir=os.environ['TMPDIR']) as temp:
            out = Path(temp) / 'review.html'
            module('render_lecture05_review').main(SESSION, out)
            self.assertEqual(out.read_bytes(), (ROOT / 'courses/20261129-朝聖正行開示/publications/lecture_05_quality_review.html').read_bytes())
            page = out.read_text()
            for d in s['qualityReview']['consolidatedReview']['sourceDivergences']:
                self.assertIn(d['sourceSha256'], page)
                self.assertIn(d['sentenceId'], page)
            self.assertIn('data-review-id="seg-1102"', page)
            self.assertNotIn('→有問題應該是牧牛女', page)

    def test_privacy_and_one_based_resplit_mapping(self):
        s = json.loads(SESSION.read_text())
        rows = {x['id']: x for p in s['paragraphs'] for x in p['sentences']}
        clean = json.loads((ROOT / s['_meta']['cleanedAsrEvidence']['path']).read_text())['segments']
        for sid, ids in [('seg-1108', [1108, 1109]), ('seg-1109', [1110]), ('seg-1110', [1111, 1112])]:
            self.assertEqual(rows[sid]['rawAsrSegmentIds'], ids)
            self.assertEqual(rows[sid]['rawText'], ''.join(clean[i - 1]['text'] for i in ids))
        self.assertEqual(clean[570]['text'], '。')  # raw id571, punctuation only
        for sid in ['seg-0758', 'seg-1102', 'seg-1103-3']:
            self.assertIn('〔稱呼待核〕', rows[sid]['text'])
            self.assertNotIn('小光', rows[sid]['text'])
            self.assertTrue(rows[sid]['reviewNeeded'])
            self.assertIn('角色未知', rows[sid]['reviewNote'])
            self.assertNotIn('Henry', rows[sid]['reviewNote'])
        page = (ROOT / 'courses/20261129-朝聖正行開示/publications/lecture_05_quality_review.html').read_text()
        self.assertNotIn('小光', page)

    def test_historical_writer_fails_before_any_write(self):
        original = SESSION.read_bytes()
        result = subprocess.run(['python3', str(HERE / 'fix_session_05.py')], capture_output=True)
        self.assertEqual(result.returncode, 1)
        self.assertIn(b'historical round-2 writer cannot overwrite', result.stderr)
        self.assertEqual(SESSION.read_bytes(), original)


if __name__ == '__main__':
    unittest.main()
