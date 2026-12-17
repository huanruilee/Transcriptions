"""Authorized corrections must survive build without touching source or other doubts."""
import importlib.util
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BUILD = ROOT / 'reviews/evidence/20261129-朝聖正行開示/session_07_build'

class Proofread(unittest.TestCase):
    def test_anchored_corrections_and_review(self):
        spec = importlib.util.spec_from_file_location('proofread', BUILD / 'proofread_20261216.py')
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        rows = [dict(id='seg-0011', text='淺苦由大減減。', rawText='淺苦由大減減', reviewNeeded=True, reviewNote='此錯字'),
                dict(id='seg-0069', text='怪宿生。不是，怪自己。', rawText='怪宿生不是怪自己', reviewNeeded=True, reviewNote='否定範圍待核'),
                dict(id='seg-0004', text='壞苦。', rawText='壞壽', reviewNeeded=True, reviewNote='未定'),
                dict(id='seg-0042', text='溶洞。', rawText='溶洞', reviewNeeded=False)]
        before = json.loads(json.dumps(rows))
        changes, missing = mod.apply_corrections(rows, strict=False)
        self.assertEqual(rows[0]['text'], '前苦由大漸減。')
        self.assertFalse(rows[0]['reviewNeeded'])
        self.assertNotIn('reviewNote', rows[0])
        self.assertTrue(rows[1]['reviewNeeded'])
        self.assertEqual(rows[1]['reviewNote'], before[1]['reviewNote'])
        self.assertEqual(rows[2], before[2])
        self.assertFalse(rows[3]['reviewNeeded'])
        self.assertEqual([x['rawText'] for x in rows], [x['rawText'] for x in before])

    def test_runner_uses_own_worktree(self):
        runner = (BUILD / 'run_gates.sh').read_text()
        self.assertNotIn('chaosheng-07-repair-20261215/wt', runner)

if __name__ == '__main__':
    unittest.main()
