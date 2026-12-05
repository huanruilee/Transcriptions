"""Offline end-to-end tests for the synthetic smoke, never a provider call."""
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[2] / 'scripts/transcription-review-batch-smoke.py'
SMOKE = runpy.run_path(str(SCRIPT))


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


class BatchSmokeTest(unittest.TestCase):
    def test_oversize_real_git_transport_and_exact_contract(self):
        for mismatch in (False, True):
            with self.subTest(mismatch=mismatch), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp) / 'case'
                calls = []

                def inspect(prompt, cwd):
                    header, _, _ = prompt.partition(b'<ORIGINAL ')
                    metadata = json.loads(header[header.index(b'{\n'):])
                    originals = dict(re.findall(rb'<ORIGINAL ([^\n]+)>\n(.*?)</ORIGINAL \1>\n', prompt, re.S))
                    bundle = root / 'bundle'
                    manifest_bytes = (bundle / 'manifest.json').read_bytes()
                    manifest = json.loads(manifest_bytes)
                    bindings = metadata['envelope']
                    self.assertGreater(manifest['diff_bytes'], 256000)
                    self.assertEqual(len(manifest['shards']), 2)
                    self.assertEqual(bindings['bundle_sha256'], sha(manifest_bytes))
                    self.assertEqual(bindings['context_sha256'], sha((root / 'context.txt').read_bytes()))
                    self.assertEqual(bindings['plan_sha256'], sha((root / 'records/plan.json').read_bytes()))
                    self.assertEqual(metadata['context'].encode(), (root / 'context.txt').read_bytes())
                    raw_shards = [(bundle / s['file']).read_bytes() for s in manifest['shards']]
                    staged = b''.join(raw_shards)
                    self.assertEqual(sha(staged), bindings['diff_sha256'])
                    if cwd.name.startswith('batch-'):
                        index = bindings['batch_index'] - 1
                        self.assertEqual(originals, {cwd.name.encode(): raw_shards[index]})
                        self.assertEqual(bindings['shard_sha256'], sha(raw_shards[index]))
                    else:
                        expected = {}
                        for location in metadata['required_originals']:
                            start = location['offset']
                            raw = staged[start:start + location['bytes']]
                            self.assertEqual(location['sha256'], sha(raw))
                            self.assertRegex(raw, rb'^\+JOIN SYNTH-PART-42 seal=')
                            if cwd.name != 'final-missing-original' or location['batch'] == 'batch-000001':
                                expected[location['batch'].encode()] = raw
                            else:
                                self.assertNotIn(raw.rstrip(b'\n'), prompt)
                        self.assertEqual(originals, expected)
                        for i, receipt in enumerate(metadata['batch_receipts'], 1):
                            raw = (root / f'records/batch-{i:06d}.json').read_bytes()
                            self.assertEqual(json.loads(raw), receipt)
                            self.assertEqual(sha(raw), bindings['batch_receipt_sha256s'][i - 1])
                    calls.append(cwd.name)
                    return SMOKE['fake_runner'](prompt, cwd)

                out = io.StringIO()
                with contextlib.redirect_stdout(out):
                    SMOKE['exercise'](root, inspect, small=False, mismatch=mismatch)
                events = {e['step']: e for e in map(json.loads, out.getvalue().splitlines())}
                final = 'final-mismatch' if mismatch else 'final-match'
                self.assertEqual(calls, ['batch-000001', 'batch-000002', final] +
                                 (['final-missing-original'] if mismatch else []))
                self.assertEqual(events[final]['result']['verdict'], 'CHANGES_REQUESTED' if mismatch else 'PASS')
                self.assertEqual(events[final + '-verify']['exit'], 2 if mismatch else 0)
                if mismatch:
                    self.assertEqual(events['final-missing-original']['result']['verdict'], 'BLOCKED')
                    self.assertEqual(events['final-missing-original-verify']['exit'], 2)

    def test_false_approval_with_missing_original_leaves_no_final_record(self):
        with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
            root = Path(tmp) / 'case'

            def bad_runner(prompt, cwd):
                value, trace = SMOKE['fake_runner'](prompt, cwd)
                if cwd.name == 'final-missing-original':
                    value['result'] = SMOKE['result_for']('PASS')
                return value, trace

            with self.assertRaisesRegex(ValueError, 'unexpected synthetic verdict'):
                SMOKE['exercise'](root, bad_runner, small=True, mismatch=True)
            self.assertFalse((root / 'records/final.json').exists())

    def test_manifest_changed_after_preflight_cannot_reach_runner(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / 'case'

            def mutate_after_verify(**event):
                if event['step'] == 'preflight-verify':
                    path = root / 'bundle/manifest.json'
                    path.write_bytes(path.read_bytes().replace(b'shard-000001.diff', b'unexpected.diff'))

            exercise = SMOKE['exercise']
            with patch.dict(exercise.__globals__, emit=mutate_after_verify):
                with self.assertRaisesRegex(ValueError, 'manifest changed after preflight'):
                    exercise(root, lambda *_: self.fail('runner received unverified metadata'),
                             small=True, mismatch=False)

    def test_cli_has_no_external_input_and_requires_private_scratch(self):
        command = [sys.executable, SCRIPT]
        invalid = subprocess.run(command + ['--codex-smoke', '--repo', '/does-not-matter'],
                                 capture_output=True, text=True, timeout=10)
        self.assertEqual(invalid.returncode, 2)
        self.assertIn('unrecognized arguments', invalid.stderr)
        with tempfile.TemporaryDirectory() as tmp:
            unsafe = Path(tmp) / 'unsafe'
            unsafe.mkdir()
            unsafe.chmod(0o777)
            blocked = subprocess.run(command, env=dict(os.environ, TMPDIR=str(unsafe)),
                                     capture_output=True, text=True, timeout=10)
            self.assertEqual(blocked.returncode, 2)
            self.assertIn('TMPDIR must be user-owned', blocked.stderr)
            self.assertEqual(list(unsafe.iterdir()), [])


if __name__ == '__main__':
    unittest.main()
